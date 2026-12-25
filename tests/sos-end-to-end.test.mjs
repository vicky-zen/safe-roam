import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';

import {
  InMemoryEventBroker,
  KAFKA_TOPICS,
  SlidingWindowRateLimiter,
  signSessionToken,
} from '../packages/contracts/dist/index.js';
import { createAlertingApp } from '../services/alerting-service/dist/app.js';
import { InMemoryAlertRepository } from '../services/alerting-service/dist/infrastructure/repositories.js';
import { createApiGatewayApp } from '../services/api-gateway/dist/app.js';
import { createJourneyApp } from '../services/journey-service/dist/app.js';

const SIGNING_SECRET = 'e2e-sos-jwt-signing-secret-32-chars!!';
const INTERNAL_SECRET = 'e2e-sos-internal-service-secret-32c!!';
const ENCRYPTION_KEY = crypto.randomBytes(32);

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

async function waitFor(predicate, { timeoutMs = 4_000, intervalMs = 25, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for ${label}.`);
}

async function createSosStack(options = {}) {
  const broker = new InMemoryEventBroker();
  const journeyPublisher = broker.createPublisher();
  const alertingPublisher = broker.createPublisher();
  let alertingConsumerHandle = null;

  const journey = createJourneyApp({
    port: 0,
    internalAuthSecret: INTERNAL_SECRET,
    encryptionKey: ENCRYPTION_KEY,
    publisher: journeyPublisher,
    outboxPollIntervalMs: options.outboxPollIntervalMs ?? 30,
    outboxBaseBackoffMs: options.outboxBaseBackoffMs ?? 20,
    outboxMaxBackoffMs: options.outboxMaxBackoffMs ?? 100,
    outboxMaxAttempts: options.outboxMaxAttempts ?? 10,
  });

  const alerting = createAlertingApp({
    port: 0,
    internalAuthSecret: INTERNAL_SECRET,
    repository: options.alertRepository,
    publisher: alertingPublisher,
    consumerFactory: (consumerOptions, handler) => {
      alertingConsumerHandle = broker.createConsumer(consumerOptions, handler);
      return alertingConsumerHandle;
    },
    outboxPollIntervalMs: options.outboxPollIntervalMs ?? 30,
    outboxBaseBackoffMs: options.outboxBaseBackoffMs ?? 20,
    outboxMaxBackoffMs: options.outboxMaxBackoffMs ?? 100,
    consumerMaxRetries: options.consumerMaxRetries ?? 2,
    consumerRetryBaseDelayMs: options.consumerRetryBaseDelayMs ?? 10,
    consumerRetryMaxDelayMs: options.consumerRetryMaxDelayMs ?? 30,
    autoStartWorkers: false,
  });

  await alerting.startWorkers();

  const [journeyPort, alertingPort] = await Promise.all([journey.listen(0), alerting.listen(0)]);
  const gateway = createApiGatewayApp({
    port: 0,
    signingSecret: SIGNING_SECRET,
    internalAuthSecret: INTERNAL_SECRET,
    rateLimiter: options.rateLimiter,
    upstreams: {
      journey: `http://127.0.0.1:${journeyPort}`,
      alerting: `http://127.0.0.1:${alertingPort}`,
    },
  });
  const gatewayPort = await gateway.listen(0);
  const gwBase = `http://127.0.0.1:${gatewayPort}/api/v1`;

  const csrfRes = await jsonFetch(`${gwBase}/auth/csrf`);
  assert.equal(csrfRes.status, 200);
  const csrfToken = csrfRes.body.data.csrfToken;

  const authHeaders = (userId, extra = {}) => {
    const token = signSessionToken(
      {
        sub: userId,
        email: `${userId}@example.com`,
        name: 'SOS Test User',
        role: 'user',
        isAdmin: false,
        isDuress: false,
        jti: crypto.randomUUID(),
      },
      SIGNING_SECRET,
      900
    );
    return {
      'content-type': 'application/json',
      'x-csrf-token': csrfToken,
      cookie: `sr_csrf=${csrfToken}; sr_access=${encodeURIComponent(token)}`,
      ...extra,
    };
  };

  const startSession = async (userId) => {
    const res = await jsonFetch(`${gwBase}/sessions/start`, {
      method: 'POST',
      headers: authHeaders(userId),
      body: JSON.stringify({
        originLat: 12.9716,
        originLng: 77.5946,
        destAddress: 'Indiranagar Metro',
        expectedDurationS: 1800,
      }),
    });
    assert.equal(res.status, 201, `session start failed: ${JSON.stringify(res.body)}`);
    return res.body.data.sessionId;
  };

  const stop = async () => {
    await Promise.all([gateway.stop(), journey.stop(), alerting.stop()]);
  };

  return {
    broker,
    journey,
    alerting,
    gateway,
    gwBase,
    journeyBase: `http://127.0.0.1:${journeyPort}`,
    alertingBase: `http://127.0.0.1:${alertingPort}`,
    authHeaders,
    startSession,
    getConsumerHandle: () => alertingConsumerHandle,
    stop,
  };
}

test('E2E SOS: manual SOS via gateway creates exactly one real alert and resists HTTP + broker duplicates', async (t) => {
  const stack = await createSosStack();
  t.after(() => stack.stop());

  const userId = crypto.randomUUID();
  const sessionId = await stack.startSession(userId);
  const sosKey = `manual-sos-key-${crypto.randomUUID()}`;

  const sosRes = await jsonFetch(`${stack.gwBase}/sessions/${sessionId}/sos`, {
    method: 'POST',
    headers: stack.authHeaders(userId, { 'x-idempotency-key': sosKey }),
  });
  assert.equal(sosRes.status, 201);
  assert.equal(sosRes.body.data.deliveryStatus, 'dispatched');
  assert.equal(sosRes.body.data.deduplicated, false);
  const { alertId } = sosRes.body.data;
  assert.ok(alertId);

  // Wait for consumer to materialize the alert in alerting-service
  await waitFor(
    async () => {
      const list = await jsonFetch(`${stack.gwBase}/alerts`, { headers: stack.authHeaders(userId) });
      return list.status === 200 && list.body.data.length === 1;
    },
    { label: 'alert creation in alerting-service' }
  );

  const alertRes = await jsonFetch(`${stack.gwBase}/alerts/${alertId}`, {
    headers: stack.authHeaders(userId),
  });
  assert.equal(alertRes.status, 200);
  assert.equal(alertRes.body.data.id, alertId);
  assert.equal(alertRes.body.data.alertType, 'manual_sos');
  assert.equal(alertRes.body.data.severity, 'critical');
  assert.equal(alertRes.body.data.sessionId, sessionId);
  assert.equal(alertRes.body.data.lastLat, '12.9716');
  assert.equal(alertRes.body.data.lastLng, '77.5946');

  // Verify alerting-service also publishes alert.escalated via its outbox relay
  await waitFor(
    () => stack.broker.getTopicRecords(KAFKA_TOPICS.ALERT_ESCALATED).length >= 1,
    { label: 'alert.escalated event on Kafka' }
  );

  // Duplicate HTTP retry with the same X-Idempotency-Key must deduplicate cleanly
  const dupHttpRes = await jsonFetch(`${stack.gwBase}/sessions/${sessionId}/sos`, {
    method: 'POST',
    headers: stack.authHeaders(userId, { 'x-idempotency-key': sosKey }),
  });
  assert.equal(dupHttpRes.status, 200);
  assert.equal(dupHttpRes.body.data.deduplicated, true);
  assert.equal(dupHttpRes.body.data.alertId, alertId);

  // Simulate at-least-once broker duplicate redelivery of the anomaly.created record
  const anomalyRecords = stack.broker.getTopicRecords(KAFKA_TOPICS.ANOMALY_CREATED);
  assert.equal(anomalyRecords.length, 1);
  stack.broker.redeliverOffset(KAFKA_TOPICS.ANOMALY_CREATED, 0);
  await stack.broker.notifyConsumers();

  const finalList = await jsonFetch(`${stack.gwBase}/alerts`, { headers: stack.authHeaders(userId) });
  assert.equal(finalList.status, 200);
  assert.equal(finalList.body.data.length, 1, 'duplicate HTTP + broker delivery must still yield exactly one alert');
  assert.equal(finalList.body.data[0].id, alertId);
});

test('E2E SOS: broker outage surfaces honest queued_for_retry status and outbox relay delivers exactly one alert on recovery', async (t) => {
  const stack = await createSosStack({
    outboxPollIntervalMs: 25,
    outboxBaseBackoffMs: 25,
    outboxMaxBackoffMs: 75,
  });
  t.after(() => stack.stop());

  const userId = crypto.randomUUID();
  const sessionId = await stack.startSession(userId);

  // Take broker offline BEFORE SOS is triggered
  stack.broker.setAvailable(false);

  const sosRes = await jsonFetch(`${stack.gwBase}/sessions/${sessionId}/sos`, {
    method: 'POST',
    headers: stack.authHeaders(userId),
  });
  assert.equal(sosRes.status, 201);
  assert.equal(
    sosRes.body.data.deliveryStatus,
    'queued_for_retry',
    'must never report dispatched while broker is unavailable'
  );
  assert.match(sosRes.body.data.deliveryError ?? '', /broker unavailable/i);
  const { alertId } = sosRes.body.data;

  // Confirm SOS event is durably held in journey-service pending outbox and no alert exists yet
  const pendingRes = await jsonFetch(`${stack.journeyBase}/internal/v1/outbox/pending`, {
    headers: { 'x-saferoam-internal-token': INTERNAL_SECRET },
  });
  assert.equal(pendingRes.status, 200);
  assert.equal(
    pendingRes.body.data.some((rec) => rec.eventType === 'anomaly.created'),
    true
  );

  const alertsDuringOutage = await jsonFetch(`${stack.gwBase}/alerts`, {
    headers: stack.authHeaders(userId),
  });
  assert.equal(alertsDuringOutage.status, 200);
  assert.equal(alertsDuringOutage.body.data.length, 0);

  // Restore broker and verify automatic outbox relay recovery creates exactly one alert
  stack.broker.setAvailable(true);

  await waitFor(
    async () => {
      const list = await jsonFetch(`${stack.gwBase}/alerts`, { headers: stack.authHeaders(userId) });
      return list.status === 200 && list.body.data.length === 1;
    },
    { label: 'outbox relay recovery after broker outage' }
  );

  const recoveredAlerts = await jsonFetch(`${stack.gwBase}/alerts`, {
    headers: stack.authHeaders(userId),
  });
  assert.equal(recoveredAlerts.body.data.length, 1);
  assert.equal(recoveredAlerts.body.data[0].id, alertId);
  assert.equal(await stack.journey.outbox.pendingCount(), 0);
});

test('E2E SOS: alerting-service downtime and transient storage outages recover cleanly with exactly one alert', async (t) => {
  const baseRepo = new InMemoryAlertRepository();
  let storageDown = false;
  const flakyRepo = {
    findByIdempotencyKey: (key) => {
      if (storageDown) return Promise.reject(new Error('PostgreSQL connection terminated unexpectedly'));
      return baseRepo.findByIdempotencyKey(key);
    },
    findById: (id) => baseRepo.findById(id),
    findByResponseTokenHash: (hash) => baseRepo.findByResponseTokenHash(hash),
    listByUser: (userId) => baseRepo.listByUser(userId),
    create: (alert) => baseRepo.create(alert),
    createIdempotent: (alert) => {
      if (storageDown) return Promise.reject(new Error('PostgreSQL connection terminated unexpectedly'));
      return baseRepo.createIdempotent(alert);
    },
    update: (alert) => baseRepo.update(alert),
    acknowledgeIfMutable: (alertId, nextStatus, nowIso) =>
      baseRepo.acknowledgeIfMutable(alertId, nextStatus, nowIso),
    resolveAlertState: (alertId, nowIso) => baseRepo.resolveAlertState(alertId, nowIso),
    deleteByIdForUser: (userId, alertId) => baseRepo.deleteByIdForUser(userId, alertId),
    claimDueEscalations: (nowIso, limit) => baseRepo.claimDueEscalations(nowIso, limit),
  };

  const stack = await createSosStack({
    alertRepository: flakyRepo,
    consumerMaxRetries: 1,
    consumerRetryBaseDelayMs: 5,
    consumerRetryMaxDelayMs: 10,
  });
  t.after(() => stack.stop());

  // Scenario A: alerting-service workers are stopped (service down) when SOS fires
  await stack.alerting.stopWorkers();
  const userA = crypto.randomUUID();
  const sessionA = await stack.startSession(userA);

  const sosA = await jsonFetch(`${stack.gwBase}/sessions/${sessionA}/sos`, {
    method: 'POST',
    headers: stack.authHeaders(userA),
  });
  assert.equal(sosA.status, 201);
  assert.equal(sosA.body.data.deliveryStatus, 'dispatched');

  const beforeRestart = await jsonFetch(`${stack.gwBase}/alerts`, {
    headers: stack.authHeaders(userA),
  });
  assert.equal(beforeRestart.body.data.length, 0);

  // Restart alerting-service workers -> uncommitted event is consumed and creates exactly one alert
  await stack.alerting.startWorkers();
  await waitFor(
    async () => {
      const list = await jsonFetch(`${stack.gwBase}/alerts`, { headers: stack.authHeaders(userA) });
      return list.status === 200 && list.body.data.length === 1;
    },
    { label: 'alert creation after alerting-service restart' }
  );
  const afterRestart = await jsonFetch(`${stack.gwBase}/alerts`, {
    headers: stack.authHeaders(userA),
  });
  assert.equal(afterRestart.body.data.length, 1);
  assert.equal(afterRestart.body.data[0].id, sosA.body.data.alertId);

  // Scenario B: alerting-service DB fails transiently -> offset stays uncommitted (not dead-lettered)
  storageDown = true;
  const userB = crypto.randomUUID();
  const sessionB = await stack.startSession(userB);
  const sosB = await jsonFetch(`${stack.gwBase}/sessions/${sessionB}/sos`, {
    method: 'POST',
    headers: stack.authHeaders(userB),
  });
  assert.equal(sosB.status, 201);

  assert.equal(stack.alerting.consumer.getStats().transientErrorsTotal >= 1, true);
  assert.equal(
    stack.broker.getDeadLetters(KAFKA_TOPICS.ANOMALY_CREATED).length,
    0,
    'transient storage outage must NOT dead-letter a valid SOS'
  );

  // Restore DB and resume draining uncommitted offset -> creates exactly one alert
  storageDown = false;
  await stack.getConsumerHandle().drainOnce();

  const afterDbRecover = await jsonFetch(`${stack.gwBase}/alerts`, {
    headers: stack.authHeaders(userB),
  });
  assert.equal(afterDbRecover.status, 200);
  assert.equal(afterDbRecover.body.data.length, 1);
  assert.equal(afterDbRecover.body.data[0].id, sosB.body.data.alertId);
});

test('E2E SOS: poison messages route to dead-letter topic and /internal/v1/dlq without blocking a valid SOS', async (t) => {
  const stack = await createSosStack();
  t.after(() => stack.stop());

  // Inject malformed JSON and an invalid anomaly.created payload directly onto the topic
  stack.broker.appendRaw(KAFKA_TOPICS.ANOMALY_CREATED, 'corrupt-1', '{not-valid-json');
  stack.broker.appendRaw(
    KAFKA_TOPICS.ANOMALY_CREATED,
    'corrupt-2',
    JSON.stringify({
      eventId: crypto.randomUUID(),
      eventType: 'anomaly.created',
      schemaVersion: '1.0',
      sourceService: 'anomaly-service',
      occurredAt: new Date().toISOString(),
      idempotencyKey: 'poison-missing-user',
      partitionKey: 'corrupt-2',
      payload: { alertType: 'manual_sos' }, // missing required userId
    })
  );
  await stack.broker.notifyConsumers();

  // Valid manual SOS immediately behind the poison records must still succeed
  const userId = crypto.randomUUID();
  const sessionId = await stack.startSession(userId);
  const sosRes = await jsonFetch(`${stack.gwBase}/sessions/${sessionId}/sos`, {
    method: 'POST',
    headers: stack.authHeaders(userId),
  });
  assert.equal(sosRes.status, 201);

  await waitFor(
    async () => {
      const list = await jsonFetch(`${stack.gwBase}/alerts`, { headers: stack.authHeaders(userId) });
      return list.status === 200 && list.body.data.length === 1;
    },
    { label: 'valid SOS after poison events' }
  );

  const dlqRecords = stack.broker.getDeadLetters(KAFKA_TOPICS.ANOMALY_CREATED);
  assert.equal(dlqRecords.length, 2);
  assert.equal(dlqRecords[0].deadLetterTopic, 'anomaly.created.dlq');
  assert.equal(dlqRecords[1].idempotencyKey, 'poison-missing-user');

  const dlqApi = await jsonFetch(`${stack.alertingBase}/internal/v1/dlq`, {
    headers: { 'x-saferoam-internal-token': INTERNAL_SECRET },
  });
  assert.equal(dlqApi.status, 200);
  assert.equal(dlqApi.body.data.length, 2);
});

test('E2E SOS: API gateway IP rate limiter never blocks manual SOS when quota is exhausted', async (t) => {
  const stack = await createSosStack({
    rateLimiter: new SlidingWindowRateLimiter(3, 60_000),
  });
  t.after(() => stack.stop());

  const userId = crypto.randomUUID();
  const sessionId = await stack.startSession(userId);

  // Exhaust remaining IP quota on normal routes (CSRF + startSession already used 2 of 3)
  const okRead = await jsonFetch(`${stack.gwBase}/alerts`, { headers: stack.authHeaders(userId) });
  assert.equal(okRead.status, 200);

  const throttledRead = await jsonFetch(`${stack.gwBase}/alerts`, { headers: stack.authHeaders(userId) });
  assert.equal(throttledRead.status, 429);

  // Manual SOS from the exact same IP must STILL bypass the general rate limiter and create the alert
  const sosRes = await jsonFetch(`${stack.gwBase}/sessions/${sessionId}/sos`, {
    method: 'POST',
    headers: stack.authHeaders(userId),
  });
  assert.equal(sosRes.status, 201);
  assert.equal(sosRes.body.data.deliveryStatus, 'dispatched');

  await waitFor(
    async () => (await stack.alerting.useCases.listUserAlerts(userId)).length === 1,
    { label: 'SOS alert creation under rate limit exhaustion' }
  );

  const alerts = await stack.alerting.useCases.listUserAlerts(userId);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].id, sosRes.body.data.alertId);
});
