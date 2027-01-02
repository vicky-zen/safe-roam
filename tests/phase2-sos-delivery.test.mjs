import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';

process.env.SAFEROAM_LOG_SILENT = 'true';
process.env.NODE_ENV = 'test';

import {
  DEFAULT_ALERT_MAX_RETRY_AGE_MS,
  HttpAlertFallbackPublisher,
  InMemoryOutbox,
  KAFKA_TOPICS,
  OutboxRelayWorker,
} from '../packages/contracts/dist/index.js';
import { createAlertingApp } from '../services/alerting-service/dist/app.js';
import { createApiGatewayApp } from '../services/api-gateway/dist/app.js';
import { createIdentityApp } from '../services/identity-service/dist/app.js';
import { InMemoryIdentityRepository } from '../services/identity-service/dist/infrastructure/repositories.js';
import { createJourneyApp } from '../services/journey-service/dist/app.js';

async function jsonFetch(url, init = {}) {
  const res = await fetch(url, init);
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: res.status, headers: res.headers, body };
}

function createFakeProviders({ emailConfigured = true, emailFail = false, smsConfigured = false } = {}) {
  const sentEmails = [];
  const sentSms = [];
  return {
    sentEmails,
    sentSms,
    providers: {
      email: {
        channel: 'email',
        providerName: 'fake_email',
        isConfigured: () => emailConfigured,
        send: async (req) => {
          if (emailFail) throw new Error('Simulated email provider failure');
          sentEmails.push({ to: req.destination, subject: req.subject });
          return {
            provider: 'fake_email',
            providerMessageId: `msg_${crypto.randomUUID()}`,
            status: 'sent',
          };
        },
      },
      sms: {
        channel: 'sms',
        providerName: 'fake_sms',
        isConfigured: () => smsConfigured,
        send: async (req) => {
          sentSms.push({ to: req.destination });
          return {
            provider: 'fake_sms',
            providerMessageId: `sms_${crypto.randomUUID()}`,
            status: 'sent',
          };
        },
      },
    },
  };
}

async function createNoKafkaHarness(t, opts = {}) {
  let clockMs = Date.now();
  const signingSecret = 'phase2-sos-jwt-secret-32-bytes!!';
  const internalAuthSecret = 'phase2-sos-internal-secret-32b!!';
  const identityRepo = new InMemoryIdentityRepository();
  const fake = createFakeProviders(opts.providers);

  const identity = createIdentityApp({
    port: 0,
    signingSecret,
    internalAuthSecret,
    repository: identityRepo,
    now: () => clockMs,
    kafkaBrokers: [],
    autoStartRelay: false,
    onSendVerificationCode: async () => ({ status: 'sent', provider: 'fake' }),
    onSendTransactionalEmail: async () => ({ status: 'sent', provider: 'fake' }),
  });
  const idPort = await identity.listen(0);
  const identityUrl = `http://127.0.0.1:${idPort}`;

  const alerting = createAlertingApp({
    port: 0,
    internalAuthSecret,
    identityServiceUrl: identityUrl,
    kafkaBrokers: [],
    now: () => clockMs,
    autoStartWorkers: false,
    autoStartEscalationScheduler: false,
    providers: fake.providers,
  });
  const alertPort = await alerting.listen(0);
  const alertingUrl = `http://127.0.0.1:${alertPort}`;

  // Second identity app wired with ALERTING_SERVICE_URL for duress HTTP fallback
  const identityWithFallback = createIdentityApp({
    port: 0,
    signingSecret,
    internalAuthSecret,
    repository: identityRepo,
    alertingServiceUrl: opts.duressAlertingUrl ?? alertingUrl,
    now: () => clockMs,
    kafkaBrokers: [],
    autoStartRelay: false,
    onSendVerificationCode: async () => ({ status: 'sent', provider: 'fake' }),
    onSendTransactionalEmail: async () => ({ status: 'sent', provider: 'fake' }),
  });
  const idFallbackPort = await identityWithFallback.listen(0);
  const idFallbackUrl = `http://127.0.0.1:${idFallbackPort}`;

  const kafkaEvents = [];
  const fakeKafkaPublisher = opts.withKafka
    ? {
        publish: async (topic, envelope) => {
          kafkaEvents.push({ topic, envelope });
        },
      }
    : undefined;

  const journey = createJourneyApp({
    port: 0,
    internalAuthSecret,
    identityServiceUrl: identityUrl,
    alertingServiceUrl: alertingUrl,
    kafkaBrokers: [],
    publisher: fakeKafkaPublisher,
    now: () => clockMs,
    autoStartRelay: false,
    autoStartScheduler: false,
  });
  const journeyPort = await journey.listen(0);

  const gateway = createApiGatewayApp({
    port: 0,
    signingSecret,
    internalAuthSecret,
    now: () => clockMs,
    upstreams: {
      identity: idFallbackUrl,
      journey: `http://127.0.0.1:${journeyPort}`,
      alerting: alertingUrl,
    },
  });
  const gwPort = await gateway.listen(0);
  const baseUrl = `http://127.0.0.1:${gwPort}/api/v1`;

  t.after(async () => {
    await gateway.stop();
    await journey.stop();
    await alerting.stop();
    await identityWithFallback.stop();
    await identity.stop();
  });

  const androidHeaders = (token = null) => ({
    'content-type': 'application/json',
    'x-saferoam-client': 'android',
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  });

  const setupUser = async ({ email = 'sos-user@example.com', withContact = true, duressPassword } = {}) => {
    const reg = await jsonFetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: androidHeaders(),
      body: JSON.stringify({
        name: 'SOS User',
        email,
        phone: '+919876543210',
        password: 'StrongPassword123',
        duressPassword,
        termsAccepted: true,
        privacyAccepted: true,
      }),
    });
    assert.equal(reg.status, 201);
    const login = await jsonFetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: androidHeaders(),
      body: JSON.stringify({ email, password: 'StrongPassword123' }),
    });
    assert.equal(login.status, 200);
    const accessToken = login.body.data.accessToken;
    const userId = login.body.data.user.id;
    let contactId = null;
    if (withContact) {
      const contact = await jsonFetch(`${baseUrl}/contacts`, {
        method: 'POST',
        headers: androidHeaders(accessToken),
        body: JSON.stringify({
          contactName: 'Trusted Contact',
          contactEmail: 'trusted@example.com',
          priorityLevel: 1,
        }),
      });
      assert.equal(contact.status, 201);
      contactId = contact.body.data.id;
    }
    return { userId, accessToken, contactId };
  };

  const listAlertsInternal = async (userId) => {
    const res = await jsonFetch(`${alertingUrl}/internal/v1/users/${encodeURIComponent(userId)}/alerts`, {
      headers: { 'x-saferoam-internal-token': internalAuthSecret },
    });
    assert.equal(res.status, 200);
    return res.body.data;
  };

  return {
    baseUrl,
    alertingUrl,
    internalAuthSecret,
    journey,
    identityWithFallback,
    alerting,
    fake,
    kafkaEvents,
    androidHeaders,
    setupUser,
    listAlertsInternal,
    advanceMs: (ms) => {
      clockMs += ms;
    },
    getNowMs: () => clockMs,
  };
}

test('Phase 2: without Kafka, manual SOS creates exactly one alert in alerting-service via HTTP fallback', async (t) => {
  const h = await createNoKafkaHarness(t);
  const { userId, accessToken } = await h.setupUser();

  const start = await jsonFetch(`${h.baseUrl}/sessions/start`, {
    method: 'POST',
    headers: h.androidHeaders(accessToken),
    body: JSON.stringify({
      destination: 'Home',
      expectedDurationS: 1800,
      originLat: 13.0827,
      originLng: 80.2707,
    }),
  });
  assert.equal(start.status, 201);
  const sessionId = start.body.data.sessionId ?? start.body.data.id;

  const sos = await jsonFetch(`${h.baseUrl}/sessions/${sessionId}/sos`, {
    method: 'POST',
    headers: { ...h.androidHeaders(accessToken), 'x-idempotency-key': 'p2-sos-1' },
    body: JSON.stringify({ message: 'Need help now' }),
  });
  assert.equal(sos.status, 201);

  const alerts = await h.listAlertsInternal(userId);
  assert.equal(alerts.length, 1);
  assert.equal(h.fake.sentEmails.length, 1);
});

test('Phase 2: without Kafka, missed check-in creates exactly one alert in alerting-service via HTTP fallback', async (t) => {
  const h = await createNoKafkaHarness(t);
  const { userId, accessToken, contactId } = await h.setupUser({ email: 'checkin@example.com' });

  const checkin = await jsonFetch(`${h.baseUrl}/checkins`, {
    method: 'POST',
    headers: h.androidHeaders(accessToken),
    body: JSON.stringify({
      deadline: new Date(h.getNowMs() + 60_000).toISOString(),
      contactIds: [contactId],
      message: 'Reached safely',
    }),
  });
  assert.equal(checkin.status, 201);

  h.advanceMs(120_000);
  await h.journey.checkinScheduler.tick();

  const alerts = await h.listAlertsInternal(userId);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].alertType, 'missed_checkin');
});

test('Phase 2: without Kafka, covert duress login creates exactly one covert alert asynchronously without blocking login', async (t) => {
  const h = await createNoKafkaHarness(t);
  const { userId } = await h.setupUser({
    email: 'duress-p2@example.com',
    duressPassword: 'DuressPassword999',
  });

  const duressLogin = await jsonFetch(`${h.baseUrl}/auth/login`, {
    method: 'POST',
    headers: h.androidHeaders(),
    body: JSON.stringify({ email: 'duress-p2@example.com', password: 'DuressPassword999' }),
  });
  assert.equal(duressLogin.status, 200);

  // Wait briefly for fire-and-forget outbox flush to complete
  await h.identityWithFallback.outboxRelay.flushOnce();

  const alerts = await h.listAlertsInternal(userId);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].isCovert, true);
});

test('Phase 2: when both Kafka and HTTP fallback deliver the same SOS (even if consumer is down), exactly one alert and one email are created', async (t) => {
  const h = await createNoKafkaHarness(t, { withKafka: true });
  const { userId, accessToken } = await h.setupUser({ email: 'dual-path@example.com' });

  const start = await jsonFetch(`${h.baseUrl}/sessions/start`, {
    method: 'POST',
    headers: h.androidHeaders(accessToken),
    body: JSON.stringify({
      destination: 'Station',
      expectedDurationS: 1800,
      originLat: 13.0827,
      originLng: 80.2707,
    }),
  });
  assert.equal(start.status, 201);
  const sessionId = start.body.data.sessionId ?? start.body.data.id;

  const sos = await jsonFetch(`${h.baseUrl}/sessions/${sessionId}/sos`, {
    method: 'POST',
    headers: { ...h.androidHeaders(accessToken), 'x-idempotency-key': 'p2-dual-1' },
    body: JSON.stringify({ message: 'Dual path SOS' }),
  });
  assert.equal(sos.status, 201);
  const sosKafkaEvents = h.kafkaEvents.filter((e) => e.envelope.eventType === 'anomaly.created');
  assert.equal(sosKafkaEvents.length, 1, 'Kafka should also receive the SOS event');

  // Now simulate the Kafka consumer catching up later with the exact same envelope
  await h.alerting.useCases.handleAnomalyCreatedEvent(sosKafkaEvents[0].envelope);

  const alerts = await h.listAlertsInternal(userId);
  assert.equal(alerts.length, 1, 'Dual Kafka + HTTP delivery must create exactly one alert');
  assert.equal(h.fake.sentEmails.length, 1, 'Must send exactly one email to the contact');
});

test('Phase 2: crash between saving alert and sending it resumes unfinished contacts without resending accepted ones', async (t) => {
  const h = await createNoKafkaHarness(t);
  const { userId, accessToken } = await h.setupUser({ email: 'crash-resume@example.com' });

  // Add a second trusted contact
  const c2 = await jsonFetch(`${h.baseUrl}/contacts`, {
    method: 'POST',
    headers: h.androidHeaders(accessToken),
    body: JSON.stringify({
      contactName: 'Second Contact',
      contactEmail: 'second@example.com',
      priorityLevel: 2,
    }),
  });
  assert.equal(c2.status, 201);

  // Save alert with NO delivery records yet (simulating crash right after DB insert before send)
  const alertId = crypto.randomUUID();
  const idempotencyKey = `crash-resume:${alertId}`;
  await h.alerting.useCases.triggerAlert({
    alertId,
    idempotencyKey,
    userId,
    alertType: 'manual_sos',
    severity: 'critical',
  });
  assert.equal(h.fake.sentEmails.length, 2);

  // Simulate duplicate retry when one contact is already sent and another was stuck queued
  const deliveries = await h.alerting.deliveryRepository.listByAlertId(alertId);
  assert.equal(deliveries.length, 2);
  const second = deliveries[1];
  await h.alerting.deliveryRepository.update({
    ...second,
    status: 'queued',
    attempts: 0,
    sentAt: null,
    nextAttemptAt: new Date(h.getNowMs() - 1_000).toISOString(),
  });
  h.fake.sentEmails.length = 0;

  // Resuming via duplicate triggerAlert sends ONLY the unfinished contact
  const resumed = await h.alerting.useCases.triggerAlert({
    alertId,
    idempotencyKey,
    userId,
    alertType: 'manual_sos',
    severity: 'critical',
  });
  assert.equal(resumed.deduplicated, true);
  assert.equal(h.fake.sentEmails.length, 1, 'Must resume ONLY the unfinished contact and never resend accepted one');
});

test('Phase 2: alerting outage >2 minutes keeps retrying alert outbox events (does not dead-letter at 10), logs/exposes overdue metric, and delivers on recovery', async (t) => {
  let clockMs = Date.now();
  const outbox = new InMemoryOutbox({ now: () => clockMs });
  const warnings = [];
  let alertingUp = false;
  const delivered = [];

  const worker = new OutboxRelayWorker(
    outbox,
    {
      publish: async (_topic, envelope) => {
        if (!alertingUp) throw new Error('alerting-service unreachable');
        delivered.push(envelope);
      },
    },
    {
      serviceName: 'journey-service',
      now: () => clockMs,
      maxAttempts: 10,
      baseBackoffMs: 1_000,
      maxBackoffMs: 10_000,
      alertMaxRetryAgeMs: DEFAULT_ALERT_MAX_RETRY_AGE_MS,
      alertOverdueWarnMs: 60_000,
      logger: {
        info: () => {},
        warn: (msg, fields) => warnings.push({ msg, fields }),
        error: () => {},
      },
    }
  );

  outbox.enqueue(
    'journey-service',
    KAFKA_TOPICS.ANOMALY_CREATED,
    'anomaly.created',
    'session',
    'sess-outage-1',
    { anomalyId: crypto.randomUUID(), userId: 'u1', alertType: 'manual_sos' },
    'sos:outage:1'
  );

  // Fail 12 times across >2 minutes (150s) — MUST NOT dead-letter at attempt 10!
  for (let i = 0; i < 12; i += 1) {
    await worker.flushOnce();
    clockMs += 15_000;
  }

  assert.equal(outbox.pendingCount(), 1, 'Alert event must remain pending after 12 failures / 3 minutes');
  assert.equal(outbox.failedCount(), 0, 'Alert event must NOT be dead-lettered after 10 attempts');
  assert.ok(warnings.some((w) => w.msg.includes('overdue')), 'Must warn when alert event is unsent >60s');
  const metrics = worker.getMetricLines('journey-service').join('\n');
  assert.match(metrics, /saferoam_outbox_overdue_alerts\{service="journey-service"\} 1/);

  // Alerting recovers: next flush delivers the alert!
  alertingUp = true;
  await worker.flushOnce();
  assert.equal(delivered.length, 1);
  assert.equal(outbox.pendingCount(), 0);
});

test('Phase 2: two outbox relay instances sharing one outbox never send the same row twice', async () => {
  const clockMs = Date.now();
  const outbox = new InMemoryOutbox({ now: () => clockMs });
  let sendCount = 0;

  const makeWorker = () =>
    new OutboxRelayWorker(
      outbox,
      {
        publish: async () => {
          sendCount += 1;
          await new Promise((r) => setTimeout(r, 20));
        },
      },
      { serviceName: 'journey-service', now: () => clockMs }
    );

  outbox.enqueue(
    'journey-service',
    KAFKA_TOPICS.ANOMALY_CREATED,
    'anomaly.created',
    'session',
    'sess-race-1',
    { anomalyId: crypto.randomUUID(), userId: 'u1', alertType: 'manual_sos' },
    'sos:race:1'
  );

  const w1 = makeWorker();
  const w2 = makeWorker();
  await Promise.all([w1.flushOnce(), w2.flushOnce()]);
  assert.equal(sendCount, 1, 'Two relay instances must send the same outbox row exactly once');
});

test('Phase 2: no trusted contacts and unconfigured provider report honestly without claiming notified', async (t) => {
  const h = await createNoKafkaHarness(t, {
    providers: { emailConfigured: false, smsConfigured: false },
  });
  const { userId, accessToken } = await h.setupUser({ email: 'no-contacts@example.com', withContact: false });

  const start = await jsonFetch(`${h.baseUrl}/sessions/start`, {
    method: 'POST',
    headers: h.androidHeaders(accessToken),
    body: JSON.stringify({ destination: 'Park', expectedDurationS: 1800, originLat: 13.08, originLng: 80.27 }),
  });
  assert.equal(start.status, 201);
  const sessionId = start.body.data.sessionId ?? start.body.data.id;

  const sos = await jsonFetch(`${h.baseUrl}/sessions/${sessionId}/sos`, {
    method: 'POST',
    headers: { ...h.androidHeaders(accessToken), 'x-idempotency-key': 'p2-no-contacts-1' },
    body: JSON.stringify({ message: 'No contacts SOS' }),
  });
  assert.equal(sos.status, 201);

  const alerts = await h.listAlertsInternal(userId);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].deliverySummary.overallStatus, 'not_dispatched');
  assert.equal(h.fake.sentEmails.length, 0);
});

test('Phase 2: production journey-service refuses to start when neither Kafka nor ALERTING_SERVICE_URL is configured', () => {
  const prevEnv = process.env.NODE_ENV;
  const prevKafka = process.env.KAFKA_BROKERS;
  const prevAlertUrl = process.env.ALERTING_SERVICE_URL;
  process.env.NODE_ENV = 'production';
  delete process.env.KAFKA_BROKERS;
  delete process.env.ALERTING_SERVICE_URL;
  try {
    assert.throws(
      () =>
        createJourneyApp({
          port: 0,
          kafkaBrokers: [],
          alertingServiceUrl: '',
          encryptionKey: crypto.randomBytes(32),
          internalAuthSecret: 'prod-check-internal-secret-32b!!',
        }),
      /Missing alert delivery transport in production/
    );
  } finally {
    process.env.NODE_ENV = prevEnv;
    if (prevKafka !== undefined) process.env.KAFKA_BROKERS = prevKafka;
    if (prevAlertUrl !== undefined) process.env.ALERTING_SERVICE_URL = prevAlertUrl;
  }
});
