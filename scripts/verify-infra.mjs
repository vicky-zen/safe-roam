#!/usr/bin/env node
/**
 * SafeRoam Batch 2 real-infrastructure verification runner.
 *
 * Modes:
 *   node scripts/verify-infra.mjs migrations  # Empty DB + step-by-step upgrade for all 6 services
 *   node scripts/verify-infra.mjs e2e         # Full safety flow using FAKE/sandbox notification adapters only
 *   node scripts/verify-infra.mjs drills      # Failure drills (requires --docker to stop/start containers)
 *
 * Environment variables (defaults match docker-compose.infra.yml):
 *   TEST_DATABASE_URL   (default: postgresql://saferoam:saferoam_local_password@127.0.0.1:5432/saferoam?sslmode=disable)
 *   TEST_REDIS_URL      (default: redis://127.0.0.1:6379)
 *   TEST_KAFKA_BROKERS  (default: 127.0.0.1:9092)
 *   TEST_S3_ENDPOINT    (default: http://127.0.0.1:9000)
 *   TEST_S3_BUCKET_NAME (default: saferoam-evidence)
 *   TEST_AWS_ACCESS_KEY_ID     (default: saferoam_minio)
 *   TEST_AWS_SECRET_ACCESS_KEY (default: saferoam_minio_local_pw)
 *   TEST_AWS_REGION            (default: us-east-1)
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

import {
  MigrationRunner,
  KafkaEventPublisher,
  KAFKA_TOPICS,
  createPostgresExecutor,
  createRedisClient,
  closeRedisClient,
  PostgresOutboxStore,
} from '../packages/contracts/dist/index.js';

import { createApiGatewayApp } from '../services/api-gateway/dist/app.js';
import { createIdentityApp } from '../services/identity-service/dist/app.js';
import { IDENTITY_MIGRATIONS } from '../services/identity-service/dist/infrastructure/migrations.js';
import { PostgresIdentityRepository } from '../services/identity-service/dist/infrastructure/repositories.js';
import { createJourneyApp } from '../services/journey-service/dist/app.js';
import { JOURNEY_MIGRATIONS } from '../services/journey-service/dist/infrastructure/migrations.js';
import { PostgresJourneyRepository } from '../services/journey-service/dist/infrastructure/repositories.js';
import { createAlertingApp } from '../services/alerting-service/dist/app.js';
import { ALERTING_MIGRATIONS } from '../services/alerting-service/dist/infrastructure/migrations.js';
import {
  PostgresAlertDeliveryRepository,
  PostgresAlertRepository,
  PostgresDeadLetterRepository,
  PostgresEscalationPolicyRepository,
} from '../services/alerting-service/dist/infrastructure/repositories.js';
import { COMMUNITY_MIGRATIONS } from '../services/community-service/dist/infrastructure/migrations.js';
import { createEvidenceApp } from '../services/evidence-service/dist/app.js';
import { EVIDENCE_MIGRATIONS } from '../services/evidence-service/dist/infrastructure/migrations.js';
import { S3ObjectStorage } from '../services/evidence-service/dist/infrastructure/object-storage.js';
import { PostgresPqcKeyStore } from '../services/evidence-service/dist/infrastructure/pqc-key-store.js';
import { PostgresEvidenceRepository } from '../services/evidence-service/dist/infrastructure/repositories.js';
import { OPERATIONS_MIGRATIONS } from '../services/operations-service/dist/infrastructure/migrations.js';

const MODE = process.argv[2] ?? 'help';
const USE_DOCKER = process.argv.includes('--docker');

const BASE_DB_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://saferoam:saferoam_local_password@127.0.0.1:5432/saferoam?sslmode=disable';
const REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://127.0.0.1:6379';
const KAFKA_BROKERS = (process.env.TEST_KAFKA_BROKERS ?? '127.0.0.1:9092')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const S3_ENDPOINT = process.env.TEST_S3_ENDPOINT ?? 'http://127.0.0.1:9000';
const S3_BUCKET = process.env.TEST_S3_BUCKET_NAME ?? 'saferoam-evidence';
const S3_ACCESS_KEY = process.env.TEST_AWS_ACCESS_KEY_ID ?? 'saferoam_minio';
const S3_SECRET_KEY = process.env.TEST_AWS_SECRET_ACCESS_KEY ?? 'saferoam_minio_local_pw';
const S3_REGION = process.env.TEST_AWS_REGION ?? 'us-east-1';

const REDPANDA_CONTAINER = process.env.REDPANDA_CONTAINER ?? 'saferoam-infra-redpanda';
const REDIS_CONTAINER = process.env.REDIS_CONTAINER ?? 'saferoam-infra-redis';

const SERVICE_MIGRATIONS = [
  ['identity', IDENTITY_MIGRATIONS],
  ['journey', JOURNEY_MIGRATIONS],
  ['alerting', ALERTING_MIGRATIONS],
  ['community', COMMUNITY_MIGRATIONS],
  ['evidence', EVIDENCE_MIGRATIONS],
  ['operations', OPERATIONS_MIGRATIONS],
];

function makeDbUrl(baseUrl, dbName) {
  const u = new URL(baseUrl);
  u.pathname = `/${dbName}`;
  return u.toString();
}

async function createTempDatabase(adminDb, prefix) {
  const dbName = `sr_verify_${prefix}_${crypto.randomBytes(4).toString('hex')}`;
  await adminDb.query(`CREATE DATABASE "${dbName}"`);
  return dbName;
}

async function dropTempDatabase(adminDb, dbName) {
  await adminDb.query(
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
    [dbName]
  );
  await adminDb.query(`DROP DATABASE IF EXISTS "${dbName}"`);
}

async function waitFor(fn, { label, timeoutMs = 15_000, intervalMs = 150 } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastErr;
  while (Date.now() < deadline) {
    try {
      const ok = await fn();
      if (ok) return ok;
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Timed out waiting for ${label}${lastErr ? `: ${lastErr.message}` : ''}`);
}

async function jsonFetch(url, options = {}) {
  const res = await fetch(url, options);
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: res.status, headers: res.headers, body };
}

function createFakeProviders(sentLog) {
  const make = (channel, providerName) => ({
    channel,
    providerName,
    isConfigured: () => true,
    send: async (req) => {
      const msgId = `fake-${channel}-${crypto.randomUUID()}`;
      sentLog.push({ channel, providerName, msgId, destination: req.destination, alertId: req.alertId });
      return { providerName, providerMessageId: msgId, status: 'sent' };
    },
  });
  return {
    sms: make('sms', 'fake-sandbox-sms'),
    email: make('email', 'fake-sandbox-email'),
    push: make('push', 'fake-sandbox-push'),
  };
}

function extractCookies(headers) {
  const raw = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
  const map = {};
  for (const line of raw) {
    const first = line.split(';')[0];
    const eq = first.indexOf('=');
    if (eq > 0) map[first.slice(0, eq).trim()] = first.slice(eq + 1).trim();
  }
  return map;
}

function buildCookieHeader(map) {
  return Object.entries(map)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function createMinimalJpeg() {
  return Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01,
    0x00, 0x48, 0x00, 0x48, 0x00, 0x00, 0xff, 0xdb, 0x00, 0x43, 0x00, 0x08, 0x06, 0x06,
    0x07, 0x06, 0x05, 0x08, 0x07, 0x07, 0x07, 0x09, 0x09, 0x08, 0x0a, 0x0c, 0x14, 0x0d,
    0xff, 0xd9,
  ]);
}

async function runMigrationsVerification() {
  const adminDb = await createPostgresExecutor(BASE_DB_URL, { applicationName: 'sr-verify-admin' });
  let failed = false;
  try {
    for (const [serviceName, migrations] of SERVICE_MIGRATIONS) {
      const sorted = [...migrations].sort((a, b) => a.version.localeCompare(b.version));

      // (a) Fresh empty database — all migrations in one pass + idempotency re-run
      const emptyDbName = await createTempDatabase(adminDb, `${serviceName}_empty`);
      try {
        const db = await createPostgresExecutor(makeDbUrl(BASE_DB_URL, emptyDbName), {
          applicationName: `sr-verify-${serviceName}-empty`,
        });
        try {
          const runner = new MigrationRunner(serviceName, db, sorted);
          const first = await runner.run();
          assert.equal(first.applied.length, sorted.length);
          const second = await runner.run();
          assert.equal(second.applied.length, 0);
          assert.equal(second.skipped.length, sorted.length);
          console.log(`[PASS] ${serviceName} (empty DB): applied=${first.applied.length}, idempotent-skip=${second.skipped.length}`);
        } finally {
          await db.close();
        }
      } catch (err) {
        failed = true;
        console.error(`[FAIL] ${serviceName} (empty DB): ${err.message}`);
      } finally {
        await dropTempDatabase(adminDb, emptyDbName);
      }

      // (b) Step-by-step upgrade — apply one migration at a time
      const stepDbName = await createTempDatabase(adminDb, `${serviceName}_step`);
      try {
        const db = await createPostgresExecutor(makeDbUrl(BASE_DB_URL, stepDbName), {
          applicationName: `sr-verify-${serviceName}-step`,
        });
        try {
          for (let i = 1; i <= sorted.length; i += 1) {
            const slice = sorted.slice(0, i);
            const runner = new MigrationRunner(serviceName, db, slice);
            const res = await runner.run();
            assert.equal(res.applied.length, 1, `expected 1 newly applied migration at step ${i}`);
            assert.equal(res.skipped.length, i - 1, `expected ${i - 1} skipped migrations at step ${i}`);
          }
          console.log(`[PASS] ${serviceName} (step-by-step): ${sorted.length}/${sorted.length} upgraded cleanly one at a time`);
        } finally {
          await db.close();
        }
      } catch (err) {
        failed = true;
        console.error(`[FAIL] ${serviceName} (step-by-step): ${err.message}`);
      } finally {
        await dropTempDatabase(adminDb, stepDbName);
      }
    }
  } finally {
    await adminDb.close();
  }
  if (failed) process.exit(1);
}

async function bootRealStack({ sentLog, redisOutageMode = 'fail_closed' }) {
  const adminDb = await createPostgresExecutor(BASE_DB_URL, { applicationName: 'sr-e2e-admin' });
  const tempDbs = {};
  const svcDbs = {};

  for (const [name, migrations] of [
    ['identity', IDENTITY_MIGRATIONS],
    ['journey', JOURNEY_MIGRATIONS],
    ['alerting', ALERTING_MIGRATIONS],
    ['evidence', EVIDENCE_MIGRATIONS],
  ]) {
    const dbName = await createTempDatabase(adminDb, `e2e_${name}`);
    tempDbs[name] = dbName;
    const db = await createPostgresExecutor(makeDbUrl(BASE_DB_URL, dbName), {
      applicationName: `sr-e2e-${name}`,
    });
    await new MigrationRunner(name, db, migrations).run();
    svcDbs[name] = db;
  }

  const signingSecret = crypto.randomBytes(32).toString('hex');
  const internalAuthSecret = crypto.randomBytes(32).toString('hex');
  const mfaKey = crypto.randomBytes(32);
  const encKey = crypto.randomBytes(32);
  const kafkaPublisher = new KafkaEventPublisher({
    brokers: KAFKA_BROKERS,
    clientId: `sr-verify-${crypto.randomBytes(3).toString('hex')}`,
  });

  const s3 = new S3ObjectStorage({
    bucket: S3_BUCKET,
    endpoint: S3_ENDPOINT,
    region: S3_REGION,
    accessKeyId: S3_ACCESS_KEY,
    secretAccessKey: S3_SECRET_KEY,
    forcePathStyle: true,
  });
  await s3.ensureBucket();

  const redisGw = createRedisClient(REDIS_URL, { connectionName: 'sr-verify-gw', commandTimeoutMs: 500 });
  const redisId = createRedisClient(REDIS_URL, { connectionName: 'sr-verify-id', commandTimeoutMs: 500 });

  const identity = createIdentityApp({
    db: svcDbs.identity,
    repository: new PostgresIdentityRepository(svcDbs.identity),
    outbox: new PostgresOutboxStore(svcDbs.identity, { supportsRetryMetadata: true }),
    signingSecret,
    internalAuthSecret,
    mfaEncryptionKey: mfaKey,
    publisher: kafkaPublisher,
    redis: redisId,
    redisOutageMode,
    outboxPollIntervalMs: 100,
    autoStartRelay: true,
  });
  const idPort = await identity.listen(0);
  const idUrl = `http://127.0.0.1:${idPort}`;

  const consumerGroupId = `sr-verify-alerting-${crypto.randomBytes(3).toString('hex')}`;
  const createAlerting = () =>
    createAlertingApp({
      db: svcDbs.alerting,
      repository: new PostgresAlertRepository(svcDbs.alerting),
      deliveryRepository: new PostgresAlertDeliveryRepository(svcDbs.alerting),
      policyRepository: new PostgresEscalationPolicyRepository(svcDbs.alerting),
      deadLetters: new PostgresDeadLetterRepository(svcDbs.alerting),
      outbox: new PostgresOutboxStore(svcDbs.alerting, { supportsRetryMetadata: true }),
      internalAuthSecret,
      identityServiceUrl: idUrl,
      providers: createFakeProviders(sentLog),
      publisher: kafkaPublisher,
      kafkaBrokers: KAFKA_BROKERS,
      consumerGroupId,
      outboxPollIntervalMs: 100,
      autoStartWorkers: true,
      autoStartEscalationScheduler: false,
    });

  let alerting = createAlerting();
  let alertPort = await alerting.listen(0);
  let alertUrl = `http://127.0.0.1:${alertPort}`;

  const journey = createJourneyApp({
    db: svcDbs.journey,
    repository: new PostgresJourneyRepository(svcDbs.journey),
    outbox: new PostgresOutboxStore(svcDbs.journey, { supportsRetryMetadata: true }),
    internalAuthSecret,
    encryptionKey: encKey,
    identityServiceUrl: idUrl,
    publisher: kafkaPublisher,
    kafkaBrokers: KAFKA_BROKERS,
    outboxPollIntervalMs: 100,
    autoStartRelay: true,
    autoStartScheduler: false,
  });
  const journeyPort = await journey.listen(0);
  const journeyUrl = `http://127.0.0.1:${journeyPort}`;

  const evidence = createEvidenceApp({
    db: svcDbs.evidence,
    repository: new PostgresEvidenceRepository(svcDbs.evidence),
    pqcKeyStore: new PostgresPqcKeyStore(svcDbs.evidence),
    outbox: new PostgresOutboxStore(svcDbs.evidence),
    storage: s3,
    internalAuthSecret,
    vaultKey: encKey,
    autoStartCleanupWorker: false,
  });
  const evPort = await evidence.listen(0);
  const evUrl = `http://127.0.0.1:${evPort}`;

  const gateway = createApiGatewayApp({
    signingSecret,
    internalAuthSecret,
    redis: redisGw,
    redisOutageMode,
    allowedOrigins: ['http://127.0.0.1'],
    upstreams: {
      identity: idUrl,
      journey: journeyUrl,
      alerting: alertUrl,
      community: journeyUrl,
      evidence: evUrl,
      operations: idUrl,
    },
  });
  const gwPort = await gateway.listen(0);
  const gwBase = `http://127.0.0.1:${gwPort}/api/v1`;

  const stop = async () => {
    await Promise.allSettled([
      gateway.stop(),
      journey.stop(),
      alerting.stop(),
      evidence.stop(),
      identity.stop(),
      kafkaPublisher.close?.(),
      closeRedisClient(redisGw),
      closeRedisClient(redisId),
    ]);
    for (const [name, db] of Object.entries(svcDbs)) {
      await db.close().catch(() => undefined);
      await dropTempDatabase(adminDb, tempDbs[name]).catch(() => undefined);
    }
    await adminDb.close().catch(() => undefined);
  };

  return {
    gwBase,
    idUrl,
    journeyUrl,
    get alertUrl() {
      return alertUrl;
    },
    get alerting() {
      return alerting;
    },
    restartAlerting: async () => {
      await alerting.stop();
      alerting = createAlerting();
      alertPort = await alerting.listen(alertPort);
      alertUrl = `http://127.0.0.1:${alertPort}`;
    },
    svcDbs,
    stop,
    internalAuthSecret,
  };
}

async function runStep(results, name, fn) {
  try {
    const detail = await fn();
    results.push({ name, status: 'PASSED', detail: detail ?? '' });
    console.log(`[PASSED] ${name}${detail ? ` — ${detail}` : ''}`);
  } catch (err) {
    results.push({ name, status: 'FAILED', detail: err instanceof Error ? err.message : String(err) });
    console.error(`[FAILED] ${name} — ${err instanceof Error ? err.message : String(err)}`);
    throw err;
  }
}

async function runE2eFlow() {
  const sentLog = [];
  const results = [];
  const stack = await bootRealStack({ sentLog });
  const cookies = {};
  let csrf = '';
  let sessionId = '';
  let alertId = '';
  let responseToken = '';
  let evidenceId = '';
  let uploadedBytes;
  let uploadedSha256 = '';

  const headers = (extra = {}) => ({
    'content-type': 'application/json',
    ...(csrf ? { 'x-csrf-token': csrf } : {}),
    ...(Object.keys(cookies).length ? { cookie: buildCookieHeader(cookies) } : {}),
    ...extra,
  });

  try {
    const csrfRes = await jsonFetch(`${stack.gwBase}/auth/csrf`);
    assert.equal(csrfRes.status, 200);
    csrf = csrfRes.body.data.csrfToken;
    Object.assign(cookies, extractCookies(csrfRes.headers));

    await runStep(results, 'register', async () => {
      const email = `e2e-${crypto.randomBytes(4).toString('hex')}@saferoam.example`;
      const res = await jsonFetch(`${stack.gwBase}/auth/register`, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({
          name: 'Infra E2E User',
          email,
          phone: '+919999900001',
          password: 'SafeRoam!Infra#2026',
          acceptedTerms: true,
          acceptedPrivacy: true,
        }),
      });
      assert.equal(res.status, 201, `register failed: ${JSON.stringify(res.body)}`);
      Object.assign(cookies, extractCookies(res.headers));
      return email;
    });

    await runStep(results, 'add contact', async () => {
      const res = await jsonFetch(`${stack.gwBase}/contacts`, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({
          contactName: 'Priya Contact',
          contactPhone: '+919999900002',
          contactEmail: 'priya.sandbox@saferoam.example',
          priorityLevel: 1,
        }),
      });
      assert.equal(res.status, 201, `add contact failed: ${JSON.stringify(res.body)}`);
      return res.body.data.id;
    });

    await runStep(results, 'start journey', async () => {
      const res = await jsonFetch(`${stack.gwBase}/sessions/start`, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({
          originLat: 12.9716,
          originLng: 77.5946,
          destAddress: 'Indiranagar Metro',
          expectedDurationS: 1800,
        }),
      });
      assert.equal(res.status, 201, `start journey failed: ${JSON.stringify(res.body)}`);
      sessionId = res.body.data.sessionId;
      return sessionId;
    });

    await runStep(results, 'ping', async () => {
      const res = await jsonFetch(`${stack.gwBase}/sessions/${sessionId}/ping`, {
        method: 'POST',
        headers: headers({ 'x-idempotency-key': `ping-${crypto.randomUUID()}` }),
        body: JSON.stringify({
          lat: 12.9721,
          lng: 77.5952,
          accuracy: 8,
          timestamp: new Date().toISOString(),
        }),
      });
      assert.ok([200, 201].includes(res.status), `ping failed: ${res.status} ${JSON.stringify(res.body)}`);
      return `status=${res.status}`;
    });

    await runStep(results, 'SOS', async () => {
      const res = await jsonFetch(`${stack.gwBase}/sessions/${sessionId}/sos`, {
        method: 'POST',
        headers: headers({ 'x-idempotency-key': `sos-${crypto.randomUUID()}` }),
      });
      assert.equal(res.status, 201, `SOS failed: ${JSON.stringify(res.body)}`);
      alertId = res.body.data.alertId;
      responseToken = res.body.data.responseToken ?? '';
      return `alertId=${alertId}, deliveryStatus=${res.body.data.deliveryStatus}`;
    });

    await runStep(results, 'alert (materialized in Postgres)', async () => {
      await waitFor(
        async () => {
          const res = await jsonFetch(`${stack.gwBase}/alerts/${alertId}`, { headers: headers() });
          if (res.status !== 200) return false;
          if (!responseToken && res.body?.data?.responseToken) responseToken = res.body.data.responseToken;
          return true;
        },
        { label: 'alert in PostgreSQL' }
      );
      return alertId;
    });

    await runStep(results, 'notification (fake sandbox adapter only)', async () => {
      await waitFor(() => sentLog.some((e) => e.alertId === alertId), {
        label: 'fake sandbox notification dispatch',
      });
      const channels = [...new Set(sentLog.filter((e) => e.alertId === alertId).map((e) => e.providerName))];
      return `providers=${channels.join(',')}`;
    });

    await runStep(results, 'acknowledge', async () => {
      if (!responseToken) {
        const err = new Error('No responseToken returned from SOS/alert payload; cannot call public acknowledge endpoint without token.');
        results.push({ name: 'acknowledge', status: 'NOT TESTED', detail: err.message });
        console.log(`[NOT TESTED] acknowledge — ${err.message}`);
        return 'skipped (token not exposed)';
      }
      const res = await jsonFetch(`${stack.gwBase}/alerts/emergency/${encodeURIComponent(responseToken)}/acknowledge`, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({ note: 'Sandbox contact acknowledged' }),
      });
      assert.equal(res.status, 200, `acknowledge failed: ${JSON.stringify(res.body)}`);
      return 'acknowledged';
    });

    await runStep(results, 'resolve', async () => {
      const res = await jsonFetch(`${stack.gwBase}/alerts/${alertId}/resolve`, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({ note: 'Safe now (infra verification)' }),
      });
      assert.equal(res.status, 200, `resolve failed: ${JSON.stringify(res.body)}`);
      return 'resolved';
    });

    await runStep(results, 'upload evidence (MinIO S3)', async () => {
      uploadedBytes = createMinimalJpeg();
      uploadedSha256 = crypto.createHash('sha256').update(uploadedBytes).digest('hex');
      const form = new FormData();
      form.append('file', new Blob([uploadedBytes], { type: 'image/jpeg' }), 'verify.jpg');
      const res = await fetch(`${stack.gwBase}/evidence/upload`, {
        method: 'POST',
        headers: {
          'x-csrf-token': csrf,
          cookie: buildCookieHeader(cookies),
        },
        body: form,
      });
      const body = await res.json();
      assert.ok([200, 201].includes(res.status), `upload failed: ${res.status} ${JSON.stringify(body)}`);
      const recRes = await jsonFetch(`${stack.gwBase}/evidence`, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({
          type: 'photo',
          uploadToken: body.data.uploadToken,
          sessionId,
          notes: 'Infra verification photo',
        }),
      });
      assert.equal(recRes.status, 201, `create evidence record failed: ${JSON.stringify(recRes.body)}`);
      evidenceId = recRes.body.data.id;
      return `evidenceId=${evidenceId}`;
    });

    await runStep(results, 'retrieve evidence (MinIO S3 + SHA-256 check)', async () => {
      const res = await fetch(`${stack.gwBase}/evidence/${evidenceId}/download`, {
        headers: { cookie: buildCookieHeader(cookies) },
      });
      assert.equal(res.status, 200, `download failed: ${res.status}`);
      const dlBytes = Buffer.from(await res.arrayBuffer());
      const dlSha = crypto.createHash('sha256').update(dlBytes).digest('hex');
      assert.equal(dlSha, uploadedSha256, 'SHA-256 mismatch on downloaded evidence');
      return `bytes=${dlBytes.length}, sha256=match`;
    });

    console.log(`\nE2E summary: ${results.filter((r) => r.status === 'PASSED').length} passed, ${results.filter((r) => r.status === 'FAILED').length} failed.`);
  } finally {
    await stack.stop();
  }
}

function dockerExec(args) {
  return execFileSync('docker', args, { encoding: 'utf8', stdio: 'pipe' });
}

async function runFailureDrills() {
  if (!USE_DOCKER) {
    console.error('Pass --docker to let this script stop/start Redpanda and Redis containers during drills.');
    process.exit(2);
  }
  const sentLog = [];
  const stack = await bootRealStack({ sentLog, redisOutageMode: 'fail_closed' });
  const cookies = {};
  let csrf = '';
  const headers = (extra = {}) => ({
    'content-type': 'application/json',
    'x-csrf-token': csrf,
    cookie: buildCookieHeader(cookies),
    ...extra,
  });

  try {
    const csrfRes = await jsonFetch(`${stack.gwBase}/auth/csrf`);
    csrf = csrfRes.body.data.csrfToken;
    Object.assign(cookies, extractCookies(csrfRes.headers));
    const reg = await jsonFetch(`${stack.gwBase}/auth/register`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        name: 'Drill User',
        email: `drill-${crypto.randomBytes(4).toString('hex')}@saferoam.example`,
        phone: '+919999900011',
        password: 'SafeRoam!Drill#2026',
        acceptedTerms: true,
        acceptedPrivacy: true,
      }),
    });
    Object.assign(cookies, extractCookies(reg.headers));
    const sess = await jsonFetch(`${stack.gwBase}/sessions/start`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        originLat: 12.9716,
        originLng: 77.5946,
        destAddress: 'Drill Dest',
        expectedDurationS: 1800,
      }),
    });
    const sessionId = sess.body.data.sessionId;

    // Drill 1: Stop Redpanda broker during SOS
    console.log('\n--- Drill 1: Stop Redpanda broker during SOS ---');
    dockerExec(['stop', REDPANDA_CONTAINER]);
    try {
      const sos1 = await jsonFetch(`${stack.gwBase}/sessions/${sessionId}/sos`, {
        method: 'POST',
        headers: headers({ 'x-idempotency-key': `drill-broker-${crypto.randomUUID()}` }),
      });
      console.log(`During broker outage: HTTP ${sos1.status}`, JSON.stringify(sos1.body));
      const pending = await stack.svcDbs.journey.query(
        `SELECT COUNT(*)::int AS cnt FROM outbox_events WHERE topic = $1 AND status IN ('pending','retrying')`,
        [KAFKA_TOPICS.ANOMALY_CREATED]
      );
      console.log(`Journey outbox pending events while broker down: ${pending.rows[0].cnt}`);
    } finally {
      dockerExec(['start', REDPANDA_CONTAINER]);
      await waitFor(
        () => dockerExec(['exec', REDPANDA_CONTAINER, 'rpk', 'cluster', 'health']).includes('Healthy:'),
        { label: 'Redpanda recovery', timeoutMs: 30_000, intervalMs: 1000 }
      );
    }

    // Drill 2: Restart alerting service during delivery
    console.log('\n--- Drill 2: Restart alerting service ---');
    const idemKey2 = `drill-restart-${crypto.randomUUID()}`;
    const sos2 = await jsonFetch(`${stack.gwBase}/sessions/${sessionId}/sos`, {
      method: 'POST',
      headers: headers({ 'x-idempotency-key': idemKey2 }),
    });
    await stack.restartAlerting();
    const dup2 = await jsonFetch(`${stack.gwBase}/sessions/${sessionId}/sos`, {
      method: 'POST',
      headers: headers({ 'x-idempotency-key': idemKey2 }),
    });
    console.log(`Before restart: HTTP ${sos2.status}, alertId=${sos2.body?.data?.alertId}`);
    console.log(`After restart replay: HTTP ${dup2.status}, deduplicated=${dup2.body?.data?.deduplicated}, alertId=${dup2.body?.data?.alertId}`);

    // Drill 3: Stop Redis during SOS (fail_closed mode)
    console.log('\n--- Drill 3: Stop Redis during SOS (fail_closed) ---');
    dockerExec(['stop', REDIS_CONTAINER]);
    try {
      const nonSos = await jsonFetch(`${stack.gwBase}/config/client`);
      const sos3 = await jsonFetch(`${stack.gwBase}/sessions/${sessionId}/sos`, {
        method: 'POST',
        headers: headers({ 'x-idempotency-key': `drill-redis-${crypto.randomUUID()}` }),
      });
      console.log(`Non-SOS while Redis down (fail_closed): HTTP ${nonSos.status}`);
      console.log(`Authenticated SOS while Redis down (fail_closed): HTTP ${sos3.status}, alertId=${sos3.body?.data?.alertId}`);
    } finally {
      dockerExec(['start', REDIS_CONTAINER]);
      await waitFor(
        () => dockerExec(['exec', REDIS_CONTAINER, 'redis-cli', 'ping']).trim() === 'PONG',
        { label: 'Redis recovery', timeoutMs: 20_000, intervalMs: 500 }
      );
    }
  } finally {
    await stack.stop();
  }
}

async function main() {
  if (MODE === 'migrations') return runMigrationsVerification();
  if (MODE === 'e2e') return runE2eFlow();
  if (MODE === 'drills') return runFailureDrills();
  console.log('Usage: node scripts/verify-infra.mjs <migrations|e2e|drills> [--docker]');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
