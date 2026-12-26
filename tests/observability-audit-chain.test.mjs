import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  AUDIT_CHAIN_GENESIS_HASH,
  AUDIT_CHAIN_VERSION,
  canonicalizeJson,
  computeAuditEntryHash,
  createChildTraceparent,
  createMicroserviceServer,
  createTraceparent,
  InMemoryOutbox,
  KAFKA_TOPICS,
  OtelTelemetry,
  OutboxRelayWorker,
  parseTraceparent,
  PrometheusHistogram,
  PrometheusLabeledCounter,
  signGatewayIdentityHeaders,
  verifyAuditLogChain,
} from '../packages/contracts/dist/index.js';
import { createAlertingApp } from '../services/alerting-service/dist/app.js';
import { AlertDeliveryOrchestrator } from '../services/alerting-service/dist/application/delivery.service.js';
import {
  InMemoryAlertDeliveryRepository,
  InMemoryAlertRepository,
} from '../services/alerting-service/dist/infrastructure/repositories.js';
import { ProviderDeliveryError } from '../services/alerting-service/dist/infrastructure/providers.js';
import { createJourneyApp } from '../services/journey-service/dist/app.js';
import { createOperationsApp } from '../services/operations-service/dist/app.js';
import { OPERATIONS_MIGRATIONS } from '../services/operations-service/dist/infrastructure/migrations.js';
import {
  InMemoryOperationsRepository,
  PostgresOperationsRepository,
} from '../services/operations-service/dist/infrastructure/repositories.js';

const INTERNAL_SECRET = 'test-internal-secret-with-at-least-32-chars-0123456789';

function createFakePgDb() {
  const rows = [];
  const calls = [];
  const tx = {
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.includes('pg_advisory_xact_lock')) {
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes('SELECT seq, entry_hash FROM audit_logs ORDER BY seq DESC LIMIT 1')) {
        const sorted = [...rows].sort((a, b) => Number(b.seq) - Number(a.seq));
        return { rows: sorted.slice(0, 1).map((r) => ({ seq: r.seq, entry_hash: r.entry_hash })), rowCount: Math.min(1, sorted.length) };
      }
      if (sql.includes('INSERT INTO audit_logs')) {
        const [
          id,
          actor_id,
          actor_role,
          action,
          resource_type,
          resource_id,
          outcome,
          metadataJson,
          recorded_at,
          seq,
          prev_hash,
          entry_hash,
          chain_version,
        ] = params;
        rows.push({
          id,
          actor_id,
          actor_role,
          action,
          resource_type,
          resource_id,
          outcome,
          metadata: metadataJson ? JSON.parse(metadataJson) : null,
          recorded_at: new Date(recorded_at),
          seq,
          prev_hash,
          entry_hash,
          chain_version,
        });
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('FROM audit_logs') && sql.includes('ORDER BY seq ASC')) {
        const sorted = [...rows].sort((a, b) => Number(a.seq) - Number(b.seq));
        return { rows: sorted, rowCount: sorted.length };
      }
      return { rows: [], rowCount: 0 };
    },
    withTransaction: async (fn) => fn(tx),
    ping: async () => true,
    close: async () => undefined,
  };
  return {
    rows,
    calls,
    query: tx.query,
    withTransaction: async (fn) => fn(tx),
    ping: async () => true,
    close: async () => undefined,
  };
}

// ── 1. W3C Traceparent & OTel Exporter ──────────────────────────────────────
test('W3C traceparent parsing, child creation, and invalid/zero rejection', () => {
  const valid = createTraceparent();
  const parsed = parseTraceparent(valid);
  assert.ok(parsed);
  assert.equal(parsed.sampled, true);

  const child = createChildTraceparent(valid);
  assert.equal(child.traceId, parsed.traceId);
  assert.equal(child.parentSpanId, parsed.spanId);
  assert.notEqual(child.spanId, parsed.spanId);
  assert.equal(child.sampled, true);

  // Reject malformed and zero trace/span IDs
  assert.equal(parseTraceparent('not-a-traceparent'), null);
  assert.equal(parseTraceparent(`00-${'0'.repeat(32)}-0123456789abcdef-01`), null);
  assert.equal(parseTraceparent(`00-0123456789abcdef0123456789abcdef-${'0'.repeat(16)}-01`), null);
  assert.equal(parseTraceparent(`ff-0123456789abcdef0123456789abcdef-0123456789abcdef-01`), null);

  const fallback = createChildTraceparent('bad-header');
  assert.equal(fallback.parentSpanId, null);
  assert.ok(parseTraceparent(fallback.traceparent));
});

test('OtelTelemetry exports OTLP/HTTP JSON, redacts secrets/PII, caps queue, and fails gracefully', async () => {
  // Disabled when no endpoint configured
  const disabled = new OtelTelemetry({
    serviceName: 'test-svc',
    serviceVersion: '1.0.0',
    endpoint: '',
  });
  assert.equal(disabled.isEnabled(), false);
  const dSpan = disabled.startSpan('noop.op');
  dSpan.end();
  assert.equal(await disabled.flush(), 0);

  // Enabled with mock collector capturing OTLP payload
  const exported = [];
  const tracer = new OtelTelemetry({
    serviceName: 'alerting-service',
    serviceVersion: '2.0.0',
    endpoint: 'http://otel.local:4318/',
    maxQueueSize: 10,
    fetchImpl: async (url, init) => {
      exported.push({ url: String(url), body: JSON.parse(init.body) });
      return new Response('', { status: 200 });
    },
  });
  assert.equal(tracer.isEnabled(), true);

  const span = tracer.startSpan('alert.delivery.attempt', {
    kind: 'CLIENT',
    attributes: {
      'saferoam.channel': 'sms',
      destination: '+15550001111',
      email: 'alice@example.com',
      phone: '+15550001111',
      authorization: 'Bearer secret-token',
      cookie: 'sr_access=secret',
      lat: 37.7749,
      lng: -122.4194,
    },
  });
  span.setAttribute('fcmToken', 'fcm-secret-token');
  span.setStatus('OK');
  span.end();

  const count = await tracer.flush();
  assert.equal(count, 1);
  assert.equal(exported.length, 1);
  assert.equal(exported[0].url, 'http://otel.local:4318/v1/traces');

  const attrs = exported[0].body.resourceSpans[0].scopeSpans[0].spans[0].attributes;
  const attrMap = Object.fromEntries(attrs.map((a) => [a.key, a.value]));
  assert.equal(attrMap['saferoam.channel'].stringValue, 'sms');
  for (const sensitive of ['destination', 'email', 'phone', 'authorization', 'cookie', 'lat', 'lng', 'fcmToken']) {
    assert.equal(attrMap[sensitive].stringValue, '[REDACTED]', `Expected ${sensitive} to be redacted`);
  }

  // Queue cap drops oldest spans cleanly
  for (let i = 0; i < 15; i += 1) {
    const s = tracer.startSpan(`op.${i}`);
    s.end();
  }
  const beforeFlush = tracer.getStats();
  assert.equal(beforeFlush.queuedSpans, 10);
  assert.equal(beforeFlush.droppedSpans, 5);

  // Graceful handling when collector returns HTTP 500 or throws
  const failingTracer = new OtelTelemetry({
    serviceName: 'test-svc',
    serviceVersion: '1.0.0',
    endpoint: 'http://otel.down:4318',
    fetchImpl: async () => new Response('down', { status: 503 }),
  });
  const fsSpan = failingTracer.startSpan('fail.op');
  fsSpan.end();
  assert.equal(await failingTracer.flush(), 0);
  assert.equal(failingTracer.getStats().exportErrors, 1);
  await tracer.shutdown();
  await failingTracer.shutdown();
});

test('createMicroserviceServer normalizes sensitive route tokens in OTel spans', async () => {
  const exported = [];
  const srv = createMicroserviceServer(
    {
      serviceName: 'edge-test',
      domain: 'safety',
      port: 0,
      version: '1.0.0',
      internalAuthSecret: INTERNAL_SECRET,
      otelEndpoint: 'http://otel.local:4318',
      otelFetchImpl: async (_url, init) => {
        exported.push(JSON.parse(init.body));
        return new Response('', { status: 200 });
      },
    },
    async (ctx) => {
      if (ctx.pathname.startsWith('/alerts/emergency/')) {
        ctx.sendJson(200, { ok: true, traceparent: ctx.traceparent });
        return true;
      }
      return false;
    }
  );
  const port = await srv.listen(0);
  try {
    const inbound = createTraceparent();
    const res = await fetch(`http://127.0.0.1:${port}/alerts/emergency/super-secret-response-token-12345`, {
      headers: { traceparent: inbound },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(parseTraceparent(body.traceparent)?.traceId, parseTraceparent(inbound)?.traceId);
    assert.notEqual(parseTraceparent(body.traceparent)?.spanId, parseTraceparent(inbound)?.spanId);
  } finally {
    await srv.stop();
  }
  assert.equal(exported.length, 1);
  const span = exported[0].resourceSpans[0].scopeSpans[0].spans[0];
  assert.equal(span.name, 'GET /alerts/emergency/:token');
  assert.ok(!JSON.stringify(span).includes('super-secret-response-token-12345'));
});

// ── 2. Prometheus Histogram & Counter ───────────────────────────────────────
test('PrometheusHistogram and PrometheusLabeledCounter format buckets and escape labels', () => {
  const hist = new PrometheusHistogram('saferoam_test_seconds', 'Test histogram', [0.5, 2]);
  hist.observe(0.25, { channel: 'sms' });
  hist.observe(1.5, { channel: 'sms' });
  hist.observe(5, { channel: 'sms' });
  const lines = hist.toPrometheusLines().join('\n');
  assert.match(lines, /# TYPE saferoam_test_seconds histogram/);
  assert.match(lines, /saferoam_test_seconds_bucket\{channel="sms",le="0\.5"\} 1/);
  assert.match(lines, /saferoam_test_seconds_bucket\{channel="sms",le="2"\} 2/);
  assert.match(lines, /saferoam_test_seconds_bucket\{channel="sms",le="\+Inf"\} 3/);
  assert.match(lines, /saferoam_test_seconds_sum\{channel="sms"\} 6\.75/);
  assert.match(lines, /saferoam_test_seconds_count\{channel="sms"\} 3/);

  const counter = new PrometheusLabeledCounter('saferoam_test_total', 'Test counter');
  counter.inc({ provider: 'twilio"v1\nline' }, 2);
  assert.equal(counter.get({ provider: 'twilio"v1\nline' }), 2);
  assert.match(
    counter.toPrometheusLines().join('\n'),
    /saferoam_test_total\{provider="twilio\\"v1\\nline"\} 2/
  );
});

// ── 3. Outbox Lag Metrics & Publish Lag Histogram ───────────────────────────
test('OutboxRelayWorker records pending count, oldest pending age, failed count, and publish lag histogram', async () => {
  const outbox = new InMemoryOutbox();
  const oldRec = outbox.enqueue(
    'journey-service',
    KAFKA_TOPICS.ANOMALY_CREATED,
    'anomaly.created',
    'session',
    'sess-1',
    { ok: true },
    'key-1'
  );
  // Backdate createdAt to simulate 12s lag
  oldRec.createdAt = new Date(Date.now() - 12_000).toISOString();

  let shouldFail = true;
  const publisher = {
    async publish() {
      if (shouldFail) throw new Error('broker down');
    },
  };

  const relay = new OutboxRelayWorker(outbox, publisher, {
    serviceName: 'journey-service',
    maxAttempts: 2,
    baseBackoffMs: 0,
  });

  await relay.flushOnce();
  const lagDuringOutage = relay.getLagSnapshot();
  assert.equal(lagDuringOutage.pendingCount, 1);
  assert.ok(lagDuringOutage.oldestPendingAgeSeconds >= 10);

  shouldFail = false;
  await relay.flushOnce();
  const lagAfterPublish = relay.getLagSnapshot();
  assert.equal(lagAfterPublish.pendingCount, 0);
  assert.equal(lagAfterPublish.oldestPendingAgeSeconds, 0);

  const metricsText = relay.getMetricLines('journey-service').join('\n');
  assert.match(metricsText, /saferoam_outbox_pending_count\{service="journey-service"\} 0/);
  assert.match(metricsText, /saferoam_outbox_oldest_pending_age_seconds\{service="journey-service"\} 0/);
  assert.match(metricsText, /saferoam_outbox_publish_lag_seconds_count\{service="journey-service"\} 1/);
  assert.match(metricsText, /saferoam_outbox_published_total\{service="journey-service"\} 1/);
  assert.match(metricsText, /saferoam_outbox_failed_attempts_total\{service="journey-service"\} 1/);
});

// ── 4. SOS Delivery Latency & Failure Metrics + /metrics Endpoints ──────────
test('AlertDeliveryOrchestrator emits SOS latency histogram, failure reason counters, and redacted OTel spans', async () => {
  const alertRepo = new InMemoryAlertRepository();
  const deliveryRepo = new InMemoryAlertDeliveryRepository();
  const exported = [];
  const telemetry = new OtelTelemetry({
    serviceName: 'alerting-service',
    serviceVersion: '2.0.0',
    endpoint: 'http://otel.local:4318',
    fetchImpl: async (_url, init) => {
      exported.push(JSON.parse(init.body));
      return new Response('', { status: 200 });
    },
  });

  const alert = await alertRepo.create({
    id: crypto.randomUUID(),
    userId: 'u1',
    userName: 'Alice',
    sessionId: 's1',
    alertType: 'manual_sos',
    severity: 'critical',
    status: 'active',
    isCovert: false,
    isRead: false,
    lastLat: '37.7749',
    lastLng: '-122.4194',
    escalationLevel: 1,
    stagedEscalation: false,
    escalationIntervalsSeconds: [60],
    nextEscalationAt: null,
    targetContactIds: [],
    createdAt: new Date(Date.now() - 2_000).toISOString(),
    updatedAt: new Date().toISOString(),
    resolvedAt: null,
    resolvedBy: null,
  });

  const smsDelivery = await deliveryRepo.create({
    id: crypto.randomUUID(),
    alertId: alert.id,
    contactId: 'c1',
    contactName: 'Bob',
    channel: 'sms',
    destination: '+15551234567',
    provider: 'twilio',
    status: 'queued',
    escalationLevel: 1,
    attempts: 0,
    maxAttempts: 2,
    providerMessageId: null,
    failureReason: null,
    fallbackFromDeliveryId: null,
    nextAttemptAt: new Date().toISOString(),
    lastAttemptAt: null,
    sentAt: null,
    deliveredAt: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  const emailDelivery = await deliveryRepo.create({
    id: crypto.randomUUID(),
    alertId: alert.id,
    contactId: 'c2',
    contactName: 'Carol',
    channel: 'email',
    destination: 'carol@example.com',
    provider: 'sendgrid',
    status: 'queued',
    escalationLevel: 1,
    attempts: 0,
    maxAttempts: 1,
    providerMessageId: null,
    failureReason: null,
    fallbackFromDeliveryId: null,
    nextAttemptAt: new Date().toISOString(),
    lastAttemptAt: null,
    sentAt: null,
    deliveredAt: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  const orchestrator = new AlertDeliveryOrchestrator(
    alertRepo,
    deliveryRepo,
    {
      sms: {
        providerName: 'twilio',
        isConfigured: () => true,
        async send() {
          return { provider: 'twilio', providerMessageId: 'SM123', status: 'sent' };
        },
      },
      email: {
        providerName: 'sendgrid',
        isConfigured: () => true,
        async send() {
          throw new ProviderDeliveryError('Hard bounce', false);
        },
      },
    },
    null,
    { telemetry }
  );

  await orchestrator.attemptDelivery(smsDelivery, alert);
  await orchestrator.attemptDelivery(emailDelivery, alert);
  await telemetry.shutdown();

  const metricsText = orchestrator.getMetricLines().join('\n');
  assert.match(metricsText, /saferoam_sos_delivery_latency_seconds_count\{channel="sms",status="sent"\} 1/);
  assert.match(
    metricsText,
    /saferoam_notification_failures_total\{channel="email",provider="sendgrid",reason_class="permanent_error"\} 1/
  );

  // Verify no destination/PII leaked in exported span payload
  const spanPayload = JSON.stringify(exported);
  assert.ok(spanPayload.includes('alert.delivery.attempt'));
  assert.ok(!spanPayload.includes('+15551234567'));
  assert.ok(!spanPayload.includes('carol@example.com'));
  assert.ok(!spanPayload.includes('37.7749'));
});

test('alerting-service and journey-service /metrics expose outbox lag and SOS delivery metrics', async () => {
  const noopPublisher = { async publish() {} };
  const alerting = createAlertingApp({
    port: 0,
    internalAuthSecret: INTERNAL_SECRET,
    publisher: noopPublisher,
    autoStartWorkers: false,
  });
  const journey = createJourneyApp({
    port: 0,
    internalAuthSecret: INTERNAL_SECRET,
    encryptionKey: crypto.randomBytes(32),
    publisher: noopPublisher,
    autoStartRelay: false,
    autoStartScheduler: false,
  });

  const [alertPort, journeyPort] = await Promise.all([alerting.listen(0), journey.listen(0)]);
  try {
    const [aMetrics, jMetrics] = await Promise.all([
      fetch(`http://127.0.0.1:${alertPort}/metrics`).then((r) => r.text()),
      fetch(`http://127.0.0.1:${journeyPort}/metrics`).then((r) => r.text()),
    ]);
    assert.match(aMetrics, /saferoam_outbox_pending_count\{service="alerting-service"\}/);
    assert.match(aMetrics, /saferoam_outbox_oldest_pending_age_seconds\{service="alerting-service"\}/);
    assert.match(aMetrics, /# TYPE saferoam_sos_delivery_latency_seconds histogram/);
    assert.match(aMetrics, /# TYPE saferoam_notification_failures_total counter/);
    assert.match(jMetrics, /saferoam_outbox_pending_count\{service="journey-service"\}/);
    assert.match(jMetrics, /saferoam_outbox_oldest_pending_age_seconds\{service="journey-service"\}/);
  } finally {
    await Promise.all([alerting.stop(), journey.stop()]);
  }
});

// ── 5. Hash-Chained Audit Logs & Verification Endpoint ──────────────────────
test('canonicalizeJson is deterministic regardless of object key order', () => {
  const a = canonicalizeJson({ z: 1, a: { d: 2, c: 3 }, skip: undefined });
  const b = canonicalizeJson({ a: { c: 3, d: 2 }, z: 1 });
  assert.equal(a, b);
  assert.equal(a, '{"a":{"c":3,"d":2},"z":1}');
});

test('hash-chained audit log detects payload tampering, broken prevHash, and deleted sequence gaps', () => {
  const hmacKey = 'audit-chain-test-secret-key';
  const entry1 = {
    chainVersion: AUDIT_CHAIN_VERSION,
    seq: 1,
    id: crypto.randomUUID(),
    actorId: 'admin-1',
    actorRole: 'super_admin',
    action: 'admin.login',
    resourceType: 'admin_session',
    resourceId: 'admin-1',
    outcome: 'success',
    metadata: { ip: '203.0.113.10', mfaEnabled: true },
    recordedAt: '2026-12-26T00:00:00.000Z',
    prevHash: AUDIT_CHAIN_GENESIS_HASH,
    entryHash: '',
  };
  entry1.entryHash = computeAuditEntryHash(entry1, AUDIT_CHAIN_GENESIS_HASH, hmacKey);

  const entry2 = {
    chainVersion: AUDIT_CHAIN_VERSION,
    seq: 2,
    id: crypto.randomUUID(),
    actorId: 'admin-1',
    actorRole: 'super_admin',
    action: 'admin.flag.update',
    resourceType: 'feature_flag',
    resourceId: 'late_arrival_scanner',
    outcome: 'success',
    metadata: { enabled: false },
    recordedAt: '2026-12-26T00:01:00.000Z',
    prevHash: entry1.entryHash,
    entryHash: '',
  };
  entry2.entryHash = computeAuditEntryHash(entry2, entry1.entryHash, hmacKey);

  // Valid chain with HMAC-SHA256
  const ok = verifyAuditLogChain([entry2, entry1], hmacKey);
  assert.equal(ok.valid, true);
  assert.equal(ok.algorithm, 'hmac-sha256');
  assert.equal(ok.checkedCount, 2);
  assert.equal(ok.headSeq, 2);
  assert.equal(ok.headHash, entry2.entryHash);

  // Tampered metadata fails verification
  const tampered = verifyAuditLogChain(
    [entry1, { ...entry2, metadata: { enabled: true } }],
    hmacKey
  );
  assert.equal(tampered.valid, false);
  assert.equal(tampered.brokenAtSeq, 2);
  assert.match(tampered.reason, /hash mismatch/i);

  // Broken prevHash link fails verification
  const brokenLink = verifyAuditLogChain(
    [entry1, { ...entry2, prevHash: 'f'.repeat(64) }],
    hmacKey
  );
  assert.equal(brokenLink.valid, false);
  assert.equal(brokenLink.brokenAtSeq, 2);
  assert.match(brokenLink.reason, /prev_hash/i);

  // Deleted middle row / sequence gap fails verification
  const gap = verifyAuditLogChain([entry2], hmacKey);
  assert.equal(gap.valid, false);
  assert.equal(gap.brokenAtSeq, 2);
  assert.match(gap.reason, /gap/i);

  // Wrong HMAC key fails verification
  const wrongKey = verifyAuditLogChain([entry1, entry2], 'different-secret-key');
  assert.equal(wrongKey.valid, false);
  assert.equal(wrongKey.brokenAtSeq, 1);
});

test('PostgresOperationsRepository serializes audit chain appends with pg_advisory_xact_lock and verifies chain', async () => {
  const mig005 = OPERATIONS_MIGRATIONS.find((m) => m.version === '005_audit_log_hash_chain');
  assert.ok(mig005, 'Missing 005_audit_log_hash_chain migration');
  assert.match(mig005.upSql, /BEFORE UPDATE OR DELETE ON audit_logs/i);
  assert.match(mig005.upSql, /CREATE UNIQUE INDEX IF NOT EXISTS uq_audit_logs_seq/i);

  const db = createFakePgDb();
  const repo = new PostgresOperationsRepository(db, { auditChainHmacKey: 'pg-test-hmac-key' });

  const first = await repo.recordAudit({
    id: crypto.randomUUID(),
    actorId: 'admin-1',
    actorRole: 'super_admin',
    action: 'admin.login',
    resourceType: 'admin_session',
    resourceId: 'admin-1',
    outcome: 'success',
    metadata: { mfaEnabled: true },
    recordedAt: '2026-12-26T00:00:00.000Z',
  });
  const second = await repo.recordAudit({
    id: crypto.randomUUID(),
    actorId: 'admin-1',
    actorRole: 'super_admin',
    action: 'admin.user.read',
    resourceType: 'user',
    resourceId: 'u-1',
    outcome: 'success',
    recordedAt: '2026-12-26T00:00:05.000Z',
  });

  assert.equal(first.seq, 1);
  assert.equal(first.prevHash, AUDIT_CHAIN_GENESIS_HASH);
  assert.equal(second.seq, 2);
  assert.equal(second.prevHash, first.entryHash);
  assert.ok(db.calls.some((c) => c.sql.includes('pg_advisory_xact_lock(741852963)')));

  const verified = await repo.verifyAuditChain();
  assert.equal(verified.valid, true);
  assert.equal(verified.checkedCount, 2);
  assert.equal(verified.headHash, second.entryHash);

  // Tamper directly in DB rows and ensure verification catches it
  db.rows[0].action = 'admin.deleted_evidence';
  const failed = await repo.verifyAuditChain();
  assert.equal(failed.valid, false);
  assert.equal(failed.brokenAtSeq, 1);
});

test('GET /admin/audit-logs/verify enforces audit:read RBAC and updates Prometheus gauge', async () => {
  const repo = new InMemoryOperationsRepository({ auditChainHmacKey: 'route-test-key' });
  const app = createOperationsApp({
    port: 0,
    internalAuthSecret: INTERNAL_SECRET,
    repository: repo,
  });
  const port = await app.listen(0);
  const base = `http://127.0.0.1:${port}`;
  try {
    // Unauthenticated denied
    const unauth = await fetch(`${base}/admin/audit-logs/verify`);
    assert.equal(unauth.status, 403);

    // Moderator (no audit:read) denied
    const modHeaders = signGatewayIdentityHeaders(
      { userId: 'mod-1', isAdmin: true, isDuress: false, mfaVerified: true, role: 'moderator' },
      INTERNAL_SECRET
    );
    const modRes = await fetch(`${base}/admin/audit-logs/verify`, { headers: modHeaders });
    assert.equal(modRes.status, 403);

    // Auditor (read-only with audit:read) allowed
    const auditorHeaders = signGatewayIdentityHeaders(
      { userId: 'aud-1', isAdmin: true, isDuress: false, mfaVerified: true, role: 'auditor' },
      INTERNAL_SECRET
    );
    const audRes = await fetch(`${base}/admin/audit-logs/verify`, { headers: auditorHeaders });
    assert.equal(audRes.status, 200);
    const audBody = await audRes.json();
    assert.equal(audBody.data.valid, true);
    assert.equal(audBody.data.algorithm, 'hmac-sha256');
    assert.ok(audBody.data.checkedCount >= 1);

    // Metrics reflect valid chain
    const metrics = await fetch(`${base}/metrics`).then((r) => r.text());
    assert.match(metrics, /saferoam_audit_chain_valid\{service="operations-service"\} 1/);
  } finally {
    await app.stop();
  }
});

// ── 6. Dashboards & Alert Rules Sanity Check ────────────────────────────────
test('Grafana dashboard JSON and Prometheus alert rules exist and reference live metrics', () => {
  const dashboardRaw = fs.readFileSync(
    path.resolve('monitoring/grafana/dashboards/saferoam-safety-slo.json'),
    'utf8'
  );
  const dashboard = JSON.parse(dashboardRaw);
  assert.equal(dashboard.uid, 'saferoam-safety-slo');
  assert.ok(Array.isArray(dashboard.panels) && dashboard.panels.length >= 6);

  const alertsYaml = fs.readFileSync(path.resolve('monitoring/prometheus/alerts.yml'), 'utf8');
  for (const required of [
    'SafeRoamSosDeliveryLatencyP95High',
    'SafeRoamNotificationFailureRateHigh',
    'SafeRoamOutboxLagWarning',
    'SafeRoamOutboxLagCritical',
    'SafeRoamAuditChainIntegrityFailure',
    'saferoam_sos_delivery_latency_seconds_bucket',
    'saferoam_notification_failures_total',
    'saferoam_outbox_oldest_pending_age_seconds',
    'saferoam_audit_chain_valid',
  ]) {
    assert.ok(alertsYaml.includes(required), `alerts.yml missing ${required}`);
  }
});
