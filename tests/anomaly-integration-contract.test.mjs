import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createApiGatewayApp } from '../services/api-gateway/dist/app.js';
import { createJourneyApp } from '../services/journey-service/dist/app.js';
import { createAlertingApp } from '../services/alerting-service/dist/app.js';
import { KAFKA_TOPICS } from '../packages/contracts/dist/index.js';

const INTERNAL_TOKEN = 'anomaly-contract-internal-token-min-32-chars';
const JWT_SECRET = 'anomaly-contract-jwt-signing-secret-min-32-chars';
const ENC_KEY = crypto.randomBytes(32);

async function listen(app) {
  await app.listen(0);
  const { port } = app.server.address();
  return `http://127.0.0.1:${port}`;
}

async function jsonFetch(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      'content-type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

test('SR-08 contract: duplicate entrypoint and legacy Node table projections are removed, stub scoring is labeled', () => {
  const root = process.cwd();
  assert.equal(
    fs.existsSync(path.join(root, 'services/anomaly-service/src/main/java/com/saferoam/anomaly/AnomalyEngineApplication.java')),
    false
  );
  assert.equal(
    fs.existsSync(path.join(root, 'services/anomaly-service/src/main/java/com/saferoam/anomaly/entity/readonly')),
    false
  );
  assert.equal(
    fs.existsSync(path.join(root, 'services/anomaly-service/src/main/java/com/saferoam/anomaly/repository/readonly')),
    false
  );
  assert.equal(
    fs.existsSync(path.join(root, 'services/anomaly-service/src/main/resources/db/migration/V8__create_kafka_read_models.sql')),
    true
  );

  const stubSrc = fs.readFileSync(
    path.join(root, 'services/anomaly-service/src/main/java/com/saferoam/anomaly/scoring/StubMlScoringClient.java'),
    'utf8'
  );
  assert.match(stubSrc, /STUB SCORING ACTIVE/);
  assert.match(stubSrc, /ScoringResult\.stub\(/);

  const scoringResultSrc = fs.readFileSync(
    path.join(root, 'services/anomaly-service/src/main/java/com/saferoam/anomaly/scoring/ScoringResult.java'),
    'utf8'
  );
  assert.match(scoringResultSrc, /boolean isStub/);
  assert.match(scoringResultSrc, /new ScoringResult\(probability, anomalyType, 0\.0, true, MODE_STUB/);

  const composeSrc = fs.readFileSync(path.join(root, 'compose.yaml'), 'utf8');
  assert.match(composeSrc, /JOURNEY_SERVICE_URL:\s*http:\/\/journey-service:4002/);
  assert.match(composeSrc, /ALERTING_SERVICE_URL:\s*http:\/\/alerting-service:4003/);
  assert.doesNotMatch(composeSrc, /NODE_API_URL:\s*http:\/\/api-gateway:4000/);
  assert.match(composeSrc, /127\.0\.0\.1:8081:8081/);

  const k8sValues = fs.readFileSync(path.join(root, 'deploy/k8s/services/anomaly-service/values.yaml'), 'utf8');
  assert.match(k8sValues, /JOURNEY_SERVICE_URL:/);
  assert.match(k8sValues, /ALERTING_SERVICE_URL:/);
  assert.match(k8sValues, /INTERNAL_SERVICE_TOKEN/);
});

test('SR-08 routing/auth: internal routes stay blocked on api-gateway and accept only x-saferoam-internal-token internally', async (t) => {
  const journey = createJourneyApp({
    internalAuthSecret: INTERNAL_TOKEN,
    encryptionKey: ENC_KEY,
    autoStartRelay: false,
    autoStartScheduler: false,
  });
  const alerting = createAlertingApp({
    internalAuthSecret: INTERNAL_TOKEN,
    encryptionKey: ENC_KEY,
    autoStartRelay: false,
    autoStartEscalationScheduler: false,
  });
  const journeyBase = await listen(journey);
  const alertingBase = await listen(alerting);
  let gateway = null;
  t.after(async () => {
    await gateway?.stop();
    await journey.stop();
    await alerting.stop();
  });

  gateway = createApiGatewayApp({
    internalAuthSecret: INTERNAL_TOKEN,
    signingSecret: JWT_SECRET,
    upstreams: {
      journey: journeyBase,
      alerting: alertingBase,
    },
  });
  const gwBase = await listen(gateway);

  // Public gateway must never expose internal routes
  const gwBlocked = await jsonFetch(`${gwBase}/api/v1/internal/sessions/active`);
  assert.equal(gwBlocked.status, 403);
  const gwBlockedAlert = await jsonFetch(`${gwBase}/api/v1/internal/alerts/trigger`, { method: 'POST', body: '{}' });
  assert.equal(gwBlockedAlert.status, 403);

  // Legacy HMAC headers alone must NOT authorize Node internal endpoints
  const legacyHmacOnly = await jsonFetch(`${journeyBase}/internal/v1/sessions/active`, {
    headers: {
      'x-internal-timestamp': String(Math.floor(Date.now() / 1000)),
      'x-internal-signature': 'deadbeef'.repeat(8),
    },
  });
  assert.equal(legacyHmacOnly.status, 403);

  // Start and snooze a session so we verify isSnoozed matches SessionContext
  const userId = crypto.randomUUID();
  const started = await journey.useCases.startSession(userId, {
    originLat: 12.9716,
    originLng: 77.5946,
    destAddress: 'Station',
    expectedDurationS: 1800,
    clientPlatform: 'android',
  });
  await journey.useCases.snoozeSession(userId, started.sessionId, 15);

  const activeRes = await jsonFetch(`${journeyBase}/internal/v1/sessions/active`, {
    headers: { 'x-saferoam-internal-token': INTERNAL_TOKEN },
  });
  assert.equal(activeRes.status, 200);
  assert.equal(activeRes.body.data.length, 1);
  assert.equal(activeRes.body.data[0].sessionId, started.sessionId);
  assert.equal(activeRes.body.data[0].isSnoozed, true);

  // Alerting internal trigger matches NodeApiClient.triggerAnomaly payload & token
  const missingToken = await jsonFetch(`${alertingBase}/internal/v1/alerts/trigger`, {
    method: 'POST',
    body: JSON.stringify({
      userId,
      sessionId: started.sessionId,
      alertType: 'ping_silence',
      severity: 'medium',
    }),
  });
  assert.equal(missingToken.status, 403);

  const triggerRes = await jsonFetch(`${alertingBase}/internal/v1/alerts/trigger`, {
    method: 'POST',
    headers: { 'x-saferoam-internal-token': INTERNAL_TOKEN },
    body: JSON.stringify({
      idempotencyKey: `${started.sessionId}:ping_silence:10`,
      userId,
      sessionId: started.sessionId,
      alertType: 'ping_silence',
      severity: 'medium',
      lastLat: 12.9716,
      lastLng: 77.5946,
    }),
  });
  assert.equal(triggerRes.status, 201);
  assert.ok(triggerRes.body.data.alertId);
});

test('SR-08 E2E event bridge: journey location.signals envelope -> Java anomaly.created envelope -> alerting-service alert', async () => {
  const journey = createJourneyApp({
    internalAuthSecret: INTERNAL_TOKEN,
    encryptionKey: ENC_KEY,
    autoStartRelay: false,
    autoStartScheduler: false,
  });
  const alerting = createAlertingApp({
    internalAuthSecret: INTERNAL_TOKEN,
    encryptionKey: ENC_KEY,
    autoStartRelay: false,
    autoStartEscalationScheduler: false,
  });

  const userId = crypto.randomUUID();
  const started = await journey.useCases.startSession(userId, {
    originLat: 12.9716,
    originLng: 77.5946,
    destAddress: 'Office',
    expectedDurationS: 1800,
    clientPlatform: 'android',
  });
  await journey.useCases.recordPing(userId, started.sessionId, 'ping-key-1', {
    lat: 12.9801,
    lng: 77.6002,
    accuracy: 10,
    speed: 45,
    heading: 90,
  });

  const pending = await journey.outbox.listPending(20, { includeScheduled: true });
  const signalEvt = pending.find((r) => r.topic === KAFKA_TOPICS.LOCATION_SIGNALS);
  assert.ok(signalEvt, 'journey-service must enqueue a location.signals EventEnvelope');
  assert.equal(signalEvt.payload.eventType, 'location.ping');
  assert.equal(signalEvt.payload.schemaVersion, '1.0');
  assert.equal(signalEvt.payload.payload.sessionId, started.sessionId);
  assert.equal(signalEvt.payload.payload.userId, userId);
  assert.equal(typeof signalEvt.payload.payload.lat, 'number');
  assert.equal(typeof signalEvt.payload.payload.lng, 'number');
  assert.equal(typeof signalEvt.payload.payload.isSnoozed, 'boolean');
  assert.equal(typeof signalEvt.payload.payload.isAtKnownStop, 'boolean');

  // Exact envelope produced by Java AnomalyProcessor.buildAnomalyCreatedEnvelope(...)
  const anomalyId = crypto.randomUUID();
  const javaAnomalyEnvelope = {
    eventId: crypto.randomUUID(),
    eventType: 'anomaly.created',
    schemaVersion: '1.0',
    sourceService: 'anomaly-service',
    occurredAt: new Date().toISOString(),
    idempotencyKey: `anomaly:${anomalyId}`,
    partitionKey: started.sessionId,
    payload: {
      anomalyId,
      sessionId: started.sessionId,
      userId,
      alertType: 'off_route',
      severity: 'high',
      severityScore: 75,
      lastLat: signalEvt.payload.payload.lat,
      lastLng: signalEvt.payload.payload.lng,
    },
  };

  const result = await alerting.useCases.handleAnomalyCreatedEvent(javaAnomalyEnvelope);
  assert.equal(result.alertId, anomalyId);
  assert.equal(result.deduplicated, false);

  const dup = await alerting.useCases.handleAnomalyCreatedEvent(javaAnomalyEnvelope);
  assert.equal(dup.alertId, anomalyId);
  assert.equal(dup.deduplicated, true);
});
