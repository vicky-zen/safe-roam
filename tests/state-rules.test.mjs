import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  ConflictError,
  InMemoryEventBroker,
  InMemoryOutbox,
  KAFKA_TOPICS,
  signSessionToken,
} from '../packages/contracts/dist/index.js';
import { createApiGatewayApp } from '../services/api-gateway/dist/app.js';
import { createIdentityApp } from '../services/identity-service/dist/app.js';
import { createJourneyApp } from '../services/journey-service/dist/app.js';
import { CoordinateCipher } from '../services/journey-service/dist/domain/models.js';
import { JourneyApplicationService } from '../services/journey-service/dist/application/journey.service.js';
import { JOURNEY_MIGRATIONS } from '../services/journey-service/dist/infrastructure/migrations.js';
import {
  InMemoryJourneyRepository,
  PostgresJourneyRepository,
} from '../services/journey-service/dist/infrastructure/repositories.js';
import { createAlertingApp } from '../services/alerting-service/dist/app.js';
import { ALERTING_MIGRATIONS } from '../services/alerting-service/dist/infrastructure/migrations.js';
import { PostgresAlertRepository } from '../services/alerting-service/dist/infrastructure/repositories.js';

const SIGNING_SECRET = 'test-state-rules-jwt-signing-secret-32chars!';
const INTERNAL_SECRET = 'test-state-rules-internal-service-secret-32!';
const ENCRYPTION_KEY = crypto.randomBytes(32);
const MFA_KEY = crypto.randomBytes(32);

async function jsonFetch(url, options = {}) {
  const res = await fetch(url, options);
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { raw: text };
  }
  return { status: res.status, headers: res.headers, body };
}

function createFakeProvider(channel, providerName) {
  const sent = [];
  return {
    channel,
    providerName,
    sent,
    isConfigured: () => true,
    async send(req) {
      const msgId = `${providerName}_${sent.length + 1}_${crypto.randomBytes(3).toString('hex')}`;
      sent.push({ ...req, providerMessageId: msgId });
      return {
        provider: providerName,
        providerMessageId: msgId,
        status: channel === 'push' ? 'delivered' : 'sent',
      };
    },
  };
}

function createControlledClock(initialIso = '2026-12-14T18:00:00.000Z') {
  let currentMs = Date.parse(initialIso);
  return {
    now: () => currentMs,
    iso: () => new Date(currentMs).toISOString(),
    advanceMs: (ms) => {
      currentMs += ms;
      return currentMs;
    },
    advanceSeconds: (sec) => {
      currentMs += sec * 1000;
      return currentMs;
    },
  };
}

async function createStateRulesStack(opts = {}) {
  const clock = opts.clock ?? createControlledClock();
  const broker = new InMemoryEventBroker();

  const smsProvider = createFakeProvider('sms', 'fake_twilio');
  const emailProvider = createFakeProvider('email', 'fake_sendgrid');
  const pushProvider = createFakeProvider('push', 'fake_fcm');

  const identity = createIdentityApp({
    port: 0,
    signingSecret: SIGNING_SECRET,
    internalAuthSecret: INTERNAL_SECRET,
    mfaEncryptionKey: MFA_KEY,
    now: clock.now,
    publisher: broker.createPublisher(),
    autoStartRelay: false,
    outboxBaseBackoffMs: 5,
    outboxMaxBackoffMs: 20,
  });
  const idPort = await identity.listen(0);

  const journey = createJourneyApp({
    port: 0,
    internalAuthSecret: INTERNAL_SECRET,
    encryptionKey: ENCRYPTION_KEY,
    identityServiceUrl: `http://127.0.0.1:${idPort}`,
    now: clock.now,
    publisher: broker.createPublisher(),
    autoStartRelay: false,
    autoStartScheduler: false,
  });
  const jrPort = await journey.listen(0);

  const alerting = createAlertingApp({
    port: 0,
    internalAuthSecret: INTERNAL_SECRET,
    identityServiceUrl: `http://127.0.0.1:${idPort}`,
    publicAppUrl: 'https://saferoam.test',
    providers: { sms: smsProvider, email: emailProvider, push: pushProvider },
    now: clock.now,
    responseTokenTtlSeconds: opts.responseTokenTtlSeconds ?? 60,
    publisher: broker.createPublisher(),
    consumerFactory: (consumerOpts, handler) => broker.createConsumer(consumerOpts, handler),
    autoStartWorkers: false,
    autoStartEscalationScheduler: false,
    deliveryMaxAttempts: 2,
    deliveryRetryBaseDelayMs: 5,
    deliveryRetryMaxDelayMs: 20,
  });
  const alPort = await alerting.listen(0);
  await alerting.consumer.start();

  const gateway = createApiGatewayApp({
    port: 0,
    signingSecret: SIGNING_SECRET,
    internalAuthSecret: INTERNAL_SECRET,
    now: clock.now,
    upstreams: {
      identity: `http://127.0.0.1:${idPort}`,
      journey: `http://127.0.0.1:${jrPort}`,
      alerting: `http://127.0.0.1:${alPort}`,
    },
  });
  const gwPort = await gateway.listen(0);

  const gwBase = `http://127.0.0.1:${gwPort}/api/v1`;
  const csrfRes = await jsonFetch(`${gwBase}/auth/csrf`);
  const csrfToken = csrfRes.body.data.csrfToken;

  const makeAuthHeaders = (userId, extra = {}) => {
    const token = signSessionToken(
      {
        sub: userId,
        email: `${userId}@example.com`,
        name: 'Test User',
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
      cookie: `sr_csrf=${csrfToken}; sr_access=${encodeURIComponent(token)}`,
      'x-csrf-token': csrfToken,
      ...extra,
    };
  };

  const csrfOnlyHeaders = {
    'content-type': 'application/json',
    cookie: `sr_csrf=${csrfToken}`,
    'x-csrf-token': csrfToken,
  };

  const stop = async () => {
    identity.stopWorkers();
    journey.stopWorkers();
    await alerting.stopWorkers();
    await Promise.all([gateway.stop(), alerting.stop(), journey.stop(), identity.stop()]);
  };

  return {
    clock,
    broker,
    identity,
    journey,
    alerting,
    gateway,
    gwBase,
    alBase: `http://127.0.0.1:${alPort}`,
    csrfToken,
    csrfOnlyHeaders,
    makeAuthHeaders,
    providers: { sms: smsProvider, email: emailProvider, push: pushProvider },
    stop,
  };
}

// ---------------------------------------------------------------------------
// 1. Single active journey per user (DB constraint + duplicate cleanup + concurrency)
// ---------------------------------------------------------------------------
test('State Rule 1: allows only one active journey per user under concurrent requests and enforces PostgreSQL unique constraint', async (t) => {
  // Verify immutable migration 004 cleans up duplicates and creates the partial unique index
  const migration004 = JOURNEY_MIGRATIONS.find((m) => m.version === '004_enforce_single_active_journey');
  assert.ok(migration004, 'migration 004_enforce_single_active_journey must exist');
  assert.match(migration004.upSql, /travel_session_dedup_audit/i);
  assert.match(migration004.upSql, /ROW_NUMBER\(\)\s+OVER/i);
  assert.match(migration004.upSql, /SET\s+status\s*=\s*'completed'/i);
  assert.match(
    migration004.upSql,
    /CREATE\s+UNIQUE\s+INDEX\s+IF\s+NOT\s+EXISTS\s+uq_travel_sessions_one_active_per_user\s+ON\s+travel_sessions\s*\(user_id\)\s+WHERE\s+status\s*=\s*'active'/i
  );

  // Verify PostgresJourneyRepository maps PG unique violation 23505 to ConflictError (409)
  const fakePgDb = {
    async query() {
      const err = new Error('duplicate key value violates unique constraint "uq_travel_sessions_one_active_per_user"');
      err.code = '23505';
      err.constraint = 'uq_travel_sessions_one_active_per_user';
      throw err;
    },
    async withTransaction(fn) {
      return fn(this);
    },
    async ping() {
      return true;
    },
    async close() {},
  };
  const pgRepo = new PostgresJourneyRepository(fakePgDb);
  await assert.rejects(
    () =>
      pgRepo.createSession({
        sessionId: crypto.randomUUID(),
        userId: crypto.randomUUID(),
        status: 'active',
        clientPlatform: 'web',
        startedAt: new Date().toISOString(),
        expectedEndAt: null,
        destAddress: null,
        snoozedUntil: null,
        encryptedLastLocation: null,
        lastPingAt: null,
        pingCount: 0,
        shareTokenHash: 'hash',
        hasAlert: false,
      }),
    (err) => err instanceof ConflictError && err.statusCode === 409
  );

  const stack = await createStateRulesStack();
  t.after(() => stack.stop());

  const userA = crypto.randomUUID();
  const userB = crypto.randomUUID();

  // Fire 6 concurrent /sessions/start requests for User A
  const concurrentResults = await Promise.all(
    Array.from({ length: 6 }, (_, i) =>
      jsonFetch(`${stack.gwBase}/sessions/start`, {
        method: 'POST',
        headers: stack.makeAuthHeaders(userA),
        body: JSON.stringify({
          originLat: 12.9716,
          originLng: 77.5946,
          destAddress: `Concurrent Trip #${i + 1}`,
          expectedDurationS: 1800,
        }),
      })
    )
  );

  const created = concurrentResults.filter((r) => r.status === 201);
  const conflicts = concurrentResults.filter((r) => r.status === 409);
  assert.equal(created.length, 1, `expected exactly 1 created session, got ${created.length}`);
  assert.equal(conflicts.length, 5, `expected 5 conflict responses, got ${conflicts.length}`);
  assert.equal(conflicts[0].body.code, 'CONFLICT');

  const firstSessionId = created[0].body.data.sessionId;

  // Verify only 1 journey.started outbox event was enqueued for User A (no orphan events from failed races)
  const pendingOutbox = await stack.journey.outbox.listPending(50, { includeScheduled: true });
  const userAStarts = pendingOutbox.filter(
    (e) => e.eventType === 'journey.started' && e.payload.payload.userId === userA
  );
  assert.equal(userAStarts.length, 1);

  // User B is unaffected and can start an active session concurrently
  const userBStart = await jsonFetch(`${stack.gwBase}/sessions/start`, {
    method: 'POST',
    headers: stack.makeAuthHeaders(userB),
    body: JSON.stringify({ originLat: 12.97, originLng: 77.59, destAddress: 'User B Trip' }),
  });
  assert.equal(userBStart.status, 201);

  // Sequential second start for User A is also rejected with 409
  const seqDup = await jsonFetch(`${stack.gwBase}/sessions/start`, {
    method: 'POST',
    headers: stack.makeAuthHeaders(userA),
    body: JSON.stringify({ originLat: 12.97, originLng: 77.59, destAddress: 'Second Trip' }),
  });
  assert.equal(seqDup.status, 409);

  // Ending User A's active session permits starting a fresh one
  const endRes = await jsonFetch(`${stack.gwBase}/sessions/${firstSessionId}/end`, {
    method: 'POST',
    headers: stack.makeAuthHeaders(userA),
  });
  assert.equal(endRes.status, 200);

  const restartRes = await jsonFetch(`${stack.gwBase}/sessions/start`, {
    method: 'POST',
    headers: stack.makeAuthHeaders(userA),
    body: JSON.stringify({ originLat: 12.98, originLng: 77.6, destAddress: 'Fresh Trip' }),
  });
  assert.equal(restartRes.status, 201);
  assert.notEqual(restartRes.body.data.sessionId, firstSessionId);
});

// ---------------------------------------------------------------------------
// 2. Batch ping limit (100) + single-transaction atomicity + concurrent batches
// ---------------------------------------------------------------------------
test('State Rule 2: limits batch pings to 100, writes atomically in one transaction, rolls back on failure, and handles concurrent batches', async (t) => {
  const stack = await createStateRulesStack();
  t.after(() => stack.stop());

  const userId = crypto.randomUUID();
  const startRes = await jsonFetch(`${stack.gwBase}/sessions/start`, {
    method: 'POST',
    headers: stack.makeAuthHeaders(userId),
    body: JSON.stringify({ destAddress: 'Batch Test Route', expectedDurationS: 1800 }),
  });
  assert.equal(startRes.status, 201);
  const { sessionId } = startRes.body.data;

  // 2a. Non-array pings rejected with 400
  const nonArrayRes = await jsonFetch(`${stack.gwBase}/sessions/${sessionId}/pings/batch`, {
    method: 'POST',
    headers: stack.makeAuthHeaders(userId),
    body: JSON.stringify({ pings: 'not-an-array' }),
  });
  assert.equal(nonArrayRes.status, 400);

  // 2b. 101 pings rejected with 400 and 0 writes
  const overLimitRes = await jsonFetch(`${stack.gwBase}/sessions/${sessionId}/pings/batch`, {
    method: 'POST',
    headers: stack.makeAuthHeaders(userId),
    body: JSON.stringify({
      pings: Array.from({ length: 101 }, (_, i) => ({
        lat: 12.97 + i * 0.0001,
        lng: 77.59,
        idempotencyKey: `over-${i}`,
      })),
    }),
  });
  assert.equal(overLimitRes.status, 400);
  assert.match(overLimitRes.body.message, /maximum 100 pings/i);

  let active = await jsonFetch(`${stack.gwBase}/sessions/active`, {
    headers: stack.makeAuthHeaders(userId),
  });
  assert.equal(active.body.data.pingCount, 0);

  // 2c. Single invalid ping inside a 20-ping batch rejects entire batch with ZERO partial writes
  const invalidMidBatch = Array.from({ length: 20 }, (_, i) => ({
    lat: i === 15 ? 999 : 12.97 + i * 0.0001,
    lng: 77.59,
    idempotencyKey: `invalid-batch-${i}`,
  }));
  const invalidBatchRes = await jsonFetch(`${stack.gwBase}/sessions/${sessionId}/pings/batch`, {
    method: 'POST',
    headers: stack.makeAuthHeaders(userId),
    body: JSON.stringify({ pings: invalidMidBatch }),
  });
  assert.equal(invalidBatchRes.status, 400);

  active = await jsonFetch(`${stack.gwBase}/sessions/active`, {
    headers: stack.makeAuthHeaders(userId),
  });
  assert.equal(active.body.data.pingCount, 0, 'invalid batch must commit 0 pings');

  // 2d. Exactly 100 valid pings accepted in one batch
  const exact100Res = await jsonFetch(`${stack.gwBase}/sessions/${sessionId}/pings/batch`, {
    method: 'POST',
    headers: stack.makeAuthHeaders(userId),
    body: JSON.stringify({
      pings: Array.from({ length: 100 }, (_, i) => ({
        lat: 12.97 + i * 0.0001,
        lng: 77.59 + i * 0.0001,
        idempotencyKey: `exact-100-${i}`,
      })),
    }),
  });
  assert.equal(exact100Res.status, 200);
  assert.deepEqual(exact100Res.body.data, { accepted: 100, deduplicated: 0 });

  active = await jsonFetch(`${stack.gwBase}/sessions/active`, {
    headers: stack.makeAuthHeaders(userId),
  });
  assert.equal(active.body.data.pingCount, 100);

  // 2e. Concurrent overlapping batches: 4 concurrent requests, each with 10 shared keys + 10 unique keys
  // Total distinct new keys = 10 (shared) + 4 * 10 (unique) = 50; total duplicates = 30
  const sharedKeys = Array.from({ length: 10 }, (_, i) => `shared-conc-${i}`);
  const concurrentBatches = await Promise.all(
    Array.from({ length: 4 }, (_, batchIdx) => {
      const pings = [
        ...sharedKeys.map((k, idx) => ({
          lat: 12.98 + idx * 0.0001,
          lng: 77.6,
          idempotencyKey: k,
        })),
        ...Array.from({ length: 10 }, (_, idx) => ({
          lat: 12.99 + idx * 0.0001,
          lng: 77.61,
          idempotencyKey: `uniq-b${batchIdx}-${idx}`,
        })),
      ];
      return jsonFetch(`${stack.gwBase}/sessions/${sessionId}/pings/batch`, {
        method: 'POST',
        headers: stack.makeAuthHeaders(userId),
        body: JSON.stringify({ pings }),
      });
    })
  );

  for (const res of concurrentBatches) {
    assert.equal(res.status, 200);
  }
  const totalAccepted = concurrentBatches.reduce((sum, r) => sum + r.body.data.accepted, 0);
  const totalDedup = concurrentBatches.reduce((sum, r) => sum + r.body.data.deduplicated, 0);
  assert.equal(totalAccepted, 50, 'exactly 50 distinct pings must be accepted across concurrent batches');
  assert.equal(totalDedup, 30, 'exactly 30 overlapping pings must be deduplicated');

  active = await jsonFetch(`${stack.gwBase}/sessions/active`, {
    headers: stack.makeAuthHeaders(userId),
  });
  assert.equal(active.body.data.pingCount, 150, 'pingCount must reflect exact non-lost concurrent updates');

  // 2f. Mid-batch storage/outbox failure rolls back ALL writes cleanly (in-memory rollback)
  const rollbackRepo = new InMemoryJourneyRepository();
  const baseOutbox = new InMemoryOutbox();
  let failOnThirdEnqueue = true;
  let enqueueCalls = 0;
  const flakyOutbox = {
    async enqueue(...args) {
      enqueueCalls += 1;
      if (failOnThirdEnqueue && enqueueCalls === 3) {
        throw new Error('Simulated mid-transaction outbox write failure');
      }
      return baseOutbox.enqueue(...args);
    },
    listPending: (...args) => baseOutbox.listPending(...args),
    markPublished: (...args) => baseOutbox.markPublished(...args),
    markFailed: (...args) => baseOutbox.markFailed(...args),
  };
  const rollbackSvc = new JourneyApplicationService(
    rollbackRepo,
    flakyOutbox,
    new CoordinateCipher(ENCRYPTION_KEY)
  );
  const started = await rollbackSvc.startSession(userId, { destAddress: 'Rollback Test' });
  enqueueCalls = 0; // reset after journey.started

  await assert.rejects(
    () =>
      rollbackSvc.recordBatchPings(userId, started.sessionId, [
        { lat: 12.91, lng: 77.51, idempotencyKey: 'rb-1' },
        { lat: 12.92, lng: 77.52, idempotencyKey: 'rb-2' },
        { lat: 12.93, lng: 77.53, idempotencyKey: 'rb-3' },
        { lat: 12.94, lng: 77.54, idempotencyKey: 'rb-4' },
      ]),
    /Simulated mid-transaction outbox write failure/
  );

  // Confirm session pingCount & all idempotency keys were rolled back
  const afterFailSession = await rollbackRepo.findSessionById(started.sessionId);
  assert.equal(afterFailSession.pingCount, 0);
  assert.equal(await rollbackRepo.hasProcessedPingKey('rb-1'), false);
  assert.equal(await rollbackRepo.hasProcessedPingKey('rb-2'), false);

  // Retrying after fault clears accepts all 4 cleanly
  failOnThirdEnqueue = false;
  const retryBatch = await rollbackSvc.recordBatchPings(userId, started.sessionId, [
    { lat: 12.91, lng: 77.51, idempotencyKey: 'rb-1' },
    { lat: 12.92, lng: 77.52, idempotencyKey: 'rb-2' },
    { lat: 12.93, lng: 77.53, idempotencyKey: 'rb-3' },
    { lat: 12.94, lng: 77.54, idempotencyKey: 'rb-4' },
  ]);
  assert.deepEqual(retryBatch, { accepted: 4, deduplicated: 0 });
  assert.equal((await rollbackRepo.findSessionById(started.sessionId)).pingCount, 4);

  // 2g. Verify PostgreSQL path uses ONE single withTransaction + SELECT FOR UPDATE + 1 UPDATE travel_sessions
  let txCount = 0;
  const txQueries = [];
  const pgSessionId = crypto.randomUUID();
  const fakeSqlDb = {
    async withTransaction(fn) {
      txCount += 1;
      return fn({
        async query(sql, params) {
          txQueries.push({ sql, params });
          if (sql.includes('SELECT * FROM travel_sessions WHERE session_id = $1 FOR UPDATE')) {
            return {
              rowCount: 1,
              rows: [
                {
                  session_id: pgSessionId,
                  user_id: userId,
                  status: 'active',
                  client_platform: 'web',
                  started_at: new Date().toISOString(),
                  expected_end_at: null,
                  dest_address: 'PG Batch',
                  snoozed_until: null,
                  encrypted_last_location: null,
                  last_ping_at: null,
                  ping_count: 0,
                  share_token_hash: 'h',
                  has_alert: false,
                },
              ],
            };
          }
          if (sql.includes('INSERT INTO ping_idempotency_keys')) {
            return { rowCount: 1, rows: [{ idempotency_key: params[0] }] };
          }
          return { rowCount: 1, rows: [] };
        },
        withTransaction: () => {
          throw new Error('nested tx not expected');
        },
        ping: async () => true,
        close: async () => {},
      });
    },
    async query() {
      throw new Error('recordBatchPings must not query outside withTransaction');
    },
    ping: async () => true,
    close: async () => {},
  };

  const pgBatchSvc = new JourneyApplicationService(
    new PostgresJourneyRepository(fakeSqlDb),
    new InMemoryOutbox(),
    new CoordinateCipher(ENCRYPTION_KEY),
    { db: fakeSqlDb }
  );
  const pgBatchRes = await pgBatchSvc.recordBatchPings(
    userId,
    pgSessionId,
    Array.from({ length: 10 }, (_, i) => ({
      lat: 12.97 + i * 0.001,
      lng: 77.59,
      idempotencyKey: `pg-tx-k-${i}`,
    }))
  );
  assert.deepEqual(pgBatchRes, { accepted: 10, deduplicated: 0 });
  assert.equal(txCount, 1, 'entire batch must run inside exactly ONE PostgreSQL transaction');
  assert.equal(
    txQueries.filter((q) => q.sql.includes('FOR UPDATE')).length,
    1,
    'must lock travel_sessions row with FOR UPDATE'
  );
  assert.equal(
    txQueries.filter((q) => q.sql.includes('INSERT INTO ping_idempotency_keys')).length,
    10
  );
  assert.equal(
    txQueries.filter((q) => q.sql.includes('UPDATE travel_sessions')).length,
    1,
    'must issue a single UPDATE travel_sessions for the batch'
  );
  assert.equal(
    txQueries.filter((q) => q.sql.includes('INSERT INTO outbox_events')).length,
    10
  );
});

// ---------------------------------------------------------------------------
// 3. Response token expiration & immutable resolved alerts (with concurrent races)
// ---------------------------------------------------------------------------
test('State Rule 3: expires response tokens and prevents stale or concurrent tokens from mutating resolved alerts', async (t) => {
  // Verify migration 005 and PostgresAlertRepository atomic SQL guard
  const migration005 = ALERTING_MIGRATIONS.find(
    (m) => m.version === '005_response_token_expiry_and_covert_alerts'
  );
  assert.ok(migration005, 'migration 005_response_token_expiry_and_covert_alerts must exist');
  assert.match(migration005.upSql, /response_token_expires_at\s+TIMESTAMPTZ/i);
  assert.match(migration005.upSql, /is_covert\s+BOOLEAN\s+NOT\s+NULL\s+DEFAULT\s+FALSE/i);

  const capturedSql = [];
  const pgAlertRepo = new PostgresAlertRepository({
    async query(sql, params) {
      capturedSql.push({ sql, params });
      return { rowCount: 0, rows: [] };
    },
    async withTransaction(fn) {
      return fn(this);
    },
    ping: async () => true,
    close: async () => {},
  });
  await pgAlertRepo.acknowledgeIfMutable(crypto.randomUUID(), 'acknowledged', new Date().toISOString());
  assert.match(capturedSql[0].sql, /status\s*<>\s*'resolved'/i);
  assert.match(capturedSql[0].sql, /response_token_expires_at\s*>\s*\$3/i);

  const clock = createControlledClock('2026-12-14T20:00:00.000Z');
  const stack = await createStateRulesStack({ clock, responseTokenTtlSeconds: 60 });
  t.after(() => stack.stop());

  const userId = crypto.randomUUID();

  // 3a. Token expiration via controlled clock
  const trig1 = await stack.alerting.useCases.triggerAlert({
    idempotencyKey: 'token-expiry-alert-1',
    userId,
    userName: 'Priya',
    alertType: 'manual_sos',
    severity: 'critical',
  });
  assert.ok(trig1.responseToken);
  assert.ok(trig1.responseTokenExpiresAt);

  // Before expiry (T + 30s): GET works
  clock.advanceSeconds(30);
  const ctxValid = await jsonFetch(`${stack.gwBase}/alerts/emergency/${trig1.responseToken}`);
  assert.equal(ctxValid.status, 200);
  assert.equal(ctxValid.body.data.alertId, trig1.alertId);
  assert.equal(ctxValid.body.data.expiresAt, trig1.responseTokenExpiresAt);

  // After expiry (T + 61s): GET and POST /acknowledge both return 410 Gone and do NOT mutate alert
  clock.advanceSeconds(31);
  const ctxExpired = await jsonFetch(`${stack.gwBase}/alerts/emergency/${trig1.responseToken}`);
  assert.equal(ctxExpired.status, 410);
  assert.equal(ctxExpired.body.code, 'GONE');

  const ackExpired = await jsonFetch(`${stack.gwBase}/alerts/emergency/${trig1.responseToken}/acknowledge`, {
    method: 'POST',
    headers: stack.csrfOnlyHeaders,
    body: JSON.stringify({ outcome: 'acknowledged' }),
  });
  assert.equal(ackExpired.status, 410);
  assert.equal(ackExpired.body.code, 'GONE');

  const alert1After = await jsonFetch(`${stack.gwBase}/alerts/${trig1.alertId}`, {
    headers: stack.makeAuthHeaders(userId),
  });
  assert.equal(alert1After.body.data.status, 'active', 'expired token must not mutate alert status');

  // 3b. Resolving an alert immediately invalidates its token and blocks stale tokens with 409 Conflict
  const trig2 = await stack.alerting.useCases.triggerAlert({
    idempotencyKey: 'resolved-immutability-alert-2',
    userId,
    userName: 'Priya',
    alertType: 'manual_sos',
    severity: 'critical',
  });
  const resolveRes = await jsonFetch(`${stack.gwBase}/alerts/${trig2.alertId}/resolve`, {
    method: 'POST',
    headers: stack.makeAuthHeaders(userId),
  });
  assert.equal(resolveRes.status, 200);
  assert.equal(resolveRes.body.data.status, 'resolved');

  const staleGet = await jsonFetch(`${stack.gwBase}/alerts/emergency/${trig2.responseToken}`);
  assert.equal(staleGet.status, 410);

  const staleAck1 = await jsonFetch(`${stack.gwBase}/alerts/emergency/${trig2.responseToken}/acknowledge`, {
    method: 'POST',
    headers: stack.csrfOnlyHeaders,
    body: JSON.stringify({ outcome: 'acknowledged' }),
  });
  assert.equal(staleAck1.status, 409);
  assert.equal(staleAck1.body.code, 'CONFLICT');

  const staleAck2 = await jsonFetch(`${stack.gwBase}/alerts/emergency/${trig2.responseToken}/acknowledge`, {
    method: 'POST',
    headers: stack.csrfOnlyHeaders,
    body: JSON.stringify({ outcome: 'called_emergency' }),
  });
  assert.equal(staleAck2.status, 409);

  const alert2After = await jsonFetch(`${stack.gwBase}/alerts/${trig2.alertId}`, {
    headers: stack.makeAuthHeaders(userId),
  });
  assert.equal(alert2After.body.data.status, 'resolved', 'stale tokens must never revert a resolved alert');

  // 3c. Concurrent resolve vs multiple token acknowledge races across 5 alerts
  for (let i = 0; i < 5; i += 1) {
    const trig = await stack.alerting.useCases.triggerAlert({
      idempotencyKey: `concurrent-race-alert-${i}`,
      userId,
      userName: 'Priya',
      alertType: 'manual_sos',
      severity: 'critical',
    });

    const raceResults = await Promise.all([
      jsonFetch(`${stack.gwBase}/alerts/${trig.alertId}/resolve`, {
        method: 'POST',
        headers: stack.makeAuthHeaders(userId),
      }),
      jsonFetch(`${stack.gwBase}/alerts/emergency/${trig.responseToken}/acknowledge`, {
        method: 'POST',
        headers: stack.csrfOnlyHeaders,
        body: JSON.stringify({ outcome: 'acknowledged' }),
      }),
      jsonFetch(`${stack.gwBase}/alerts/emergency/${trig.responseToken}/acknowledge`, {
        method: 'POST',
        headers: stack.csrfOnlyHeaders,
        body: JSON.stringify({ outcome: 'called_emergency' }),
      }),
      jsonFetch(`${stack.gwBase}/alerts/emergency/${trig.responseToken}/acknowledge`, {
        method: 'POST',
        headers: stack.csrfOnlyHeaders,
        body: JSON.stringify({ outcome: 'acknowledged' }),
      }),
    ]);

    assert.equal(raceResults[0].status, 200);
    // Final persisted status MUST ALWAYS be 'resolved' regardless of ordering
    const finalAlert = await jsonFetch(`${stack.gwBase}/alerts/${trig.alertId}`, {
      headers: stack.makeAuthHeaders(userId),
    });
    assert.equal(
      finalAlert.body.data.status,
      'resolved',
      `race #${i}: resolved alert must never be overwritten back by concurrent acknowledge`
    );

    // Follow-up stale ack after race MUST return 409
    const afterRaceAck = await jsonFetch(`${stack.gwBase}/alerts/emergency/${trig.responseToken}/acknowledge`, {
      method: 'POST',
      headers: stack.csrfOnlyHeaders,
      body: JSON.stringify({ outcome: 'acknowledged' }),
    });
    assert.equal(afterRaceAck.status, 409);
  }
});

// ---------------------------------------------------------------------------
// 4. Covert duress login -> alert to user's own contacts, NOTHING visible on device
// ---------------------------------------------------------------------------
test('State Rule 4: duress login raises a covert alert to user own trusted contacts with zero device visibility and concurrent deduplication', async (t) => {
  const clock = createControlledClock('2026-12-14T21:00:00.000Z');
  const stack = await createStateRulesStack({ clock, responseTokenTtlSeconds: 3600 });
  t.after(() => stack.stop());

  // Register User A with primary + duress password
  const regA = await jsonFetch(`${stack.gwBase}/auth/register`, {
    method: 'POST',
    headers: stack.csrfOnlyHeaders,
    body: JSON.stringify({
      name: 'Meera Nair',
      email: 'meera.duress@example.com',
      phone: '+919800001111',
      password: 'PrimaryPassword123!',
      duressPassword: 'SilentDuressCode987!',
      termsAccepted: true,
      privacyAccepted: true,
    }),
  });
  assert.equal(regA.status, 201);
  const userAId = regA.body.data.id;

  // Register User B (separate user whose contacts must NEVER be notified by User A's duress)
  const regB = await jsonFetch(`${stack.gwBase}/auth/register`, {
    method: 'POST',
    headers: stack.csrfOnlyHeaders,
    body: JSON.stringify({
      name: 'Kavya Other',
      email: 'kavya.other@example.com',
      phone: '+919800002222',
      password: 'OtherUserPass123!',
      termsAccepted: true,
      privacyAccepted: true,
    }),
  });
  assert.equal(regB.status, 201);
  const userBId = regB.body.data.id;

  // Register User A's own device push token
  const fcmRes = await jsonFetch(`${stack.gwBase}/users/fcm-token`, {
    method: 'PUT',
    headers: stack.makeAuthHeaders(userAId),
    body: JSON.stringify({ fcmToken: 'fcm_user_a_coerced_device' }),
  });
  assert.equal(fcmRes.status, 200);

  // Add User A's trusted contacts (one SMS, one Email, and one contact whose email matches User A to test push suppression)
  const cA1 = await jsonFetch(`${stack.gwBase}/contacts`, {
    method: 'POST',
    headers: stack.makeAuthHeaders(userAId),
    body: JSON.stringify({
      contactName: 'Rohan Brother',
      contactPhone: '+919811111111',
      contactEmail: 'rohan.contact@example.com',
      priorityLevel: 1,
    }),
  });
  assert.equal(cA1.status, 201);

  const cA2 = await jsonFetch(`${stack.gwBase}/contacts`, {
    method: 'POST',
    headers: stack.makeAuthHeaders(userAId),
    body: JSON.stringify({
      contactName: 'Neha Friend',
      contactEmail: 'neha.contact@example.com',
      priorityLevel: 2,
    }),
  });
  assert.equal(cA2.status, 201);

  // Add User B's trusted contact
  const cB1 = await jsonFetch(`${stack.gwBase}/contacts`, {
    method: 'POST',
    headers: stack.makeAuthHeaders(userBId),
    body: JSON.stringify({
      contactName: 'B-Only Contact',
      contactPhone: '+919822222222',
      contactEmail: 'b.only@example.com',
      priorityLevel: 1,
    }),
  });
  assert.equal(cB1.status, 201);

  // Compare normal login response vs duress login response
  const normalLogin = await jsonFetch(`${stack.gwBase}/auth/login`, {
    method: 'POST',
    headers: stack.csrfOnlyHeaders,
    body: JSON.stringify({
      email: 'meera.duress@example.com',
      password: 'PrimaryPassword123!',
    }),
  });
  assert.equal(normalLogin.status, 200);
  assert.equal(stack.providers.sms.sent.length, 0);
  assert.equal(stack.providers.email.sent.length, 0);

  // Trigger covert duress login!
  const duressLogin = await jsonFetch(`${stack.gwBase}/auth/login`, {
    method: 'POST',
    headers: stack.csrfOnlyHeaders,
    body: JSON.stringify({
      email: 'meera.duress@example.com',
      password: 'SilentDuressCode987!',
    }),
  });
  assert.equal(duressLogin.status, 200);

  // Response body MUST be completely indistinguishable from normal login (zero duress indicators)
  assert.deepEqual(duressLogin.body, normalLogin.body);
  assert.equal(JSON.stringify(duressLogin.body).toLowerCase().includes('alert'), false);
  assert.equal(JSON.stringify(duressLogin.body).toLowerCase().includes('covert'), false);
  assert.equal(duressLogin.headers.get('x-saferoam-is-duress'), null);

  // Extract the duress session cookie issued to the device
  const setCookie = duressLogin.headers.get('set-cookie') ?? '';
  const accessCookieMatch = setCookie.match(/sr_access=([^;]+)/);
  assert.ok(accessCookieMatch, 'duress login must issue standard sr_access cookie');
  const duressDeviceHeaders = {
    'content-type': 'application/json',
    cookie: `sr_csrf=${stack.csrfToken}; sr_access=${accessCookieMatch[1]}`,
    'x-csrf-token': stack.csrfToken,
  };

  // Flush the fire-and-forget duress outbox event, then deliver via Kafka consumer
  await stack.identity.outboxRelay.flushOnce();
  await stack.broker.notifyConsumers();

  // Verify User A's own trusted contacts received the covert duress alert (and NOT User B's contact, NOT User A's device!)
  assert.equal(stack.providers.sms.sent.length, 1, 'Rohan Brother must receive SMS');
  assert.equal(stack.providers.sms.sent[0].destination, '+919811111111');
  assert.match(stack.providers.sms.sent[0].body, /COVERT DURESS ALERT/i);
  assert.match(stack.providers.sms.sent[0].body, /Do NOT call or message their device directly/i);

  assert.equal(stack.providers.email.sent.length, 1, 'Neha Friend must receive Email');
  assert.equal(stack.providers.email.sent[0].destination, 'neha.contact@example.com');
  assert.match(stack.providers.email.sent[0].subject, /COVERT DURESS/i);

  assert.equal(
    stack.providers.push.sent.some((p) => p.destination === 'fcm_user_a_coerced_device'),
    false,
    'coerced user device push token must NEVER receive any notification'
  );
  assert.equal(
    stack.providers.sms.sent.some((m) => m.destination === '+919822222222'),
    false,
    'User B contact must NEVER be notified by User A duress login'
  );

  // Inspect covert alert via internal-only endpoint (blocked externally at API Gateway)
  const externalInternalBlocked = await jsonFetch(
    `${stack.gwBase}/internal/v1/users/${userAId}/alerts`,
    { headers: duressDeviceHeaders }
  );
  assert.equal(externalInternalBlocked.status, 403);

  const internalAlerts = await jsonFetch(`${stack.alBase}/internal/v1/users/${userAId}/alerts`, {
    headers: { 'x-saferoam-internal-token': INTERNAL_SECRET },
  });
  assert.equal(internalAlerts.status, 200);
  assert.equal(internalAlerts.body.data.length, 1);
  const covertAlert = internalAlerts.body.data[0];
  assert.equal(covertAlert.alertType, 'duress_login');
  assert.equal(covertAlert.severity, 'critical');
  assert.equal(covertAlert.isCovert, true);
  assert.equal(covertAlert.deliveries.length, 2);

  // CRITICAL: NOTHING visible on the user's device (both via duress cookie and normal session!)
  for (const deviceHdrs of [duressDeviceHeaders, stack.makeAuthHeaders(userAId)]) {
    const listAlerts = await jsonFetch(`${stack.gwBase}/alerts`, { headers: deviceHdrs });
    assert.equal(listAlerts.status, 200);
    assert.deepEqual(listAlerts.body.data, [], 'GET /alerts must hide covert duress alerts completely');

    const getById = await jsonFetch(`${stack.gwBase}/alerts/${covertAlert.id}`, { headers: deviceHdrs });
    assert.equal(getById.status, 404);

    const getDeliveries = await jsonFetch(`${stack.gwBase}/alerts/${covertAlert.id}/deliveries`, {
      headers: deviceHdrs,
    });
    assert.equal(getDeliveries.status, 404);

    const markRead = await jsonFetch(`${stack.gwBase}/alerts/${covertAlert.id}/read`, {
      method: 'PATCH',
      headers: deviceHdrs,
    });
    assert.equal(markRead.status, 404);

    const resolveAttempt = await jsonFetch(`${stack.gwBase}/alerts/${covertAlert.id}/resolve`, {
      method: 'POST',
      headers: deviceHdrs,
    });
    assert.equal(resolveAttempt.status, 404);

    const deleteAttempt = await jsonFetch(`${stack.gwBase}/alerts/${covertAlert.id}`, {
      method: 'DELETE',
      headers: deviceHdrs,
    });
    assert.equal(deleteAttempt.status, 404);
  }

  // Trusted contact can open and acknowledge the covert duress alert via the signed response link
  const responseUrl = stack.providers.sms.sent[0].responseUrl;
  const tokenMatch = responseUrl.match(/\/respond\/([^/?#]+)/);
  assert.ok(tokenMatch, 'SMS must include valid /respond/<token> URL');
  const duressResponseToken = decodeURIComponent(tokenMatch[1]);

  const contactView = await jsonFetch(`${stack.gwBase}/alerts/emergency/${duressResponseToken}`);
  assert.equal(contactView.status, 200);
  assert.equal(contactView.body.data.alertId, covertAlert.id);
  assert.equal(contactView.body.data.alertType, 'duress_login');

  const contactAck = await jsonFetch(
    `${stack.gwBase}/alerts/emergency/${duressResponseToken}/acknowledge`,
    {
      method: 'POST',
      headers: stack.csrfOnlyHeaders,
      body: JSON.stringify({ outcome: 'called_emergency' }),
    }
  );
  assert.equal(contactAck.status, 200);
  assert.equal(contactAck.body.data.status, 'manual_handoff_requested');

  // Concurrent duress login burst within the same minute deduplicates to exactly 1 covert alert
  const burst = await Promise.all(
    Array.from({ length: 5 }, () =>
      jsonFetch(`${stack.gwBase}/auth/login`, {
        method: 'POST',
        headers: stack.csrfOnlyHeaders,
        body: JSON.stringify({
          email: 'meera.duress@example.com',
          password: 'SilentDuressCode987!',
        }),
      })
    )
  );
  for (const res of burst) {
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, normalLogin.body);
  }
  await stack.broker.notifyConsumers();

  const internalAfterBurst = await jsonFetch(`${stack.alBase}/internal/v1/users/${userAId}/alerts`, {
    headers: { 'x-saferoam-internal-token': INTERNAL_SECRET },
  });
  assert.equal(
    internalAfterBurst.body.data.length,
    1,
    'concurrent duress logins in the same minute must deduplicate to exactly 1 covert alert'
  );
});
