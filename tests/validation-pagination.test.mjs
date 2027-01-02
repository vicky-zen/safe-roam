import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  encodeCursor,
  InMemoryEventBroker,
  InMemoryOutbox,
  signGatewayIdentityHeaders,
} from '../packages/contracts/dist/index.js';
import { createIdentityApp } from '../services/identity-service/dist/app.js';
import { InMemoryIdentityRepository } from '../services/identity-service/dist/infrastructure/repositories.js';
import { createJourneyApp } from '../services/journey-service/dist/app.js';
import {
  InMemoryJourneyRepository,
  PostgresJourneyRepository,
} from '../services/journey-service/dist/infrastructure/repositories.js';
import { JOURNEY_MIGRATIONS } from '../services/journey-service/dist/infrastructure/migrations.js';
import { createAlertingApp } from '../services/alerting-service/dist/app.js';
import {
  InMemoryAlertRepository,
  PostgresAlertRepository,
} from '../services/alerting-service/dist/infrastructure/repositories.js';
import { ALERTING_MIGRATIONS } from '../services/alerting-service/dist/infrastructure/migrations.js';
import { createCommunityApp } from '../services/community-service/dist/app.js';
import {
  InMemoryCommunityRepository,
  PostgresCommunityRepository,
} from '../services/community-service/dist/infrastructure/repositories.js';
import { COMMUNITY_MIGRATIONS } from '../services/community-service/dist/infrastructure/migrations.js';
import { createEvidenceApp } from '../services/evidence-service/dist/app.js';
import {
  InMemoryEvidenceRepository,
  PostgresEvidenceRepository,
} from '../services/evidence-service/dist/infrastructure/repositories.js';
import { EVIDENCE_MIGRATIONS } from '../services/evidence-service/dist/infrastructure/migrations.js';
import { createOperationsApp } from '../services/operations-service/dist/app.js';
import {
  InMemoryOperationsRepository,
  PostgresOperationsRepository,
} from '../services/operations-service/dist/infrastructure/repositories.js';
import { OPERATIONS_MIGRATIONS } from '../services/operations-service/dist/infrastructure/migrations.js';

const SIGNING_SECRET = 'test-validation-jwt-secret-32chars!!';
const INTERNAL_SECRET = 'test-validation-internal-secret-32!!';
const COORD_KEY = crypto.randomBytes(32);
const VAULT_KEY = crypto.randomBytes(32);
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

function userHeaders(userId, role = 'user', extra = {}) {
  return {
    'content-type': 'application/json',
    'x-saferoam-internal-token': INTERNAL_SECRET,
    ...signGatewayIdentityHeaders(
      { userId, isAdmin: role === 'admin', isDuress: false, mfaVerified: role === 'admin' },
      INTERNAL_SECRET
    ),
    ...extra,
  };
}

function internalHeaders(extra = {}) {
  return {
    'content-type': 'application/json',
    'x-saferoam-internal-token': INTERNAL_SECRET,
    ...extra,
  };
}

function assertValidation400(res, label) {
  assert.equal(res.status, 400, `${label}: expected HTTP 400, got ${res.status} (${JSON.stringify(res.body)})`);
  assert.equal(res.body?.success, false, `${label}: expected success=false`);
  assert.equal(res.body?.code, 'VALIDATION_ERROR', `${label}: expected VALIDATION_ERROR code`);
  assert.ok(
    Array.isArray(res.body?.details?.issues) && res.body.details.issues.length > 0,
    `${label}: expected non-empty validation issues array`
  );
}

function makeFakeDb(captured) {
  return {
    async query(text, params = []) {
      captured.push({ text, params });
      return { rows: [], rowCount: 0 };
    },
    async withTransaction(fn) {
      return fn(this);
    },
    async ping() {
      return true;
    },
    async close() {},
  };
}

test('Validation: all 6 domain services reject invalid coordinates, timestamps, enums, and oversized inputs with clear 400 while SOS remains unblocked', async (t) => {
  const userId = crypto.randomUUID();
  const broker = new InMemoryEventBroker();

  const identity = createIdentityApp({
    port: 0,
    signingSecret: SIGNING_SECRET,
    internalAuthSecret: INTERNAL_SECRET,
    mfaEncryptionKey: MFA_KEY,
    repository: new InMemoryIdentityRepository(),
  });
  const journey = createJourneyApp({
    port: 0,
    internalAuthSecret: INTERNAL_SECRET,
    encryptionKey: COORD_KEY,
    repository: new InMemoryJourneyRepository(),
    outbox: new InMemoryOutbox(),
    eventPublisher: broker,
  });
  const alerting = createAlertingApp({
    port: 0,
    internalAuthSecret: INTERNAL_SECRET,
    sendGridWebhookSecret: 'test-sendgrid-webhook-secret-32chars!',
    repository: new InMemoryAlertRepository(),
    outbox: new InMemoryOutbox(),
    eventPublisher: broker,
  });
  const community = createCommunityApp({
    port: 0,
    internalAuthSecret: INTERNAL_SECRET,
    repository: new InMemoryCommunityRepository(),
    outbox: new InMemoryOutbox(),
    eventPublisher: broker,
  });
  const evidence = createEvidenceApp({
    port: 0,
    internalAuthSecret: INTERNAL_SECRET,
    vaultKey: VAULT_KEY,
    repository: new InMemoryEvidenceRepository(),
    outbox: new InMemoryOutbox(),
    eventPublisher: broker,
  });
  const ops = createOperationsApp({
    port: 0,
    internalAuthSecret: INTERNAL_SECRET,
    repository: new InMemoryOperationsRepository(),
  });

  const apps = [identity, journey, alerting, community, evidence, ops];
  t.after(async () => {
    await Promise.all(apps.map((a) => a.stop()));
  });
  const ports = await Promise.all(apps.map((a) => a.listen(0)));
  const [idUrl, jrUrl, alUrl, cmUrl, evUrl, opUrl] = ports.map((p) => `http://127.0.0.1:${p}`);

  {
    // ── Identity service validation ────────────────────────────────────
    assertValidation400(
      await jsonFetch(`${idUrl}/auth/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Asha', email: 'not-an-email', phone: '+919876543210', password: 'StrongPassword1!' }),
      }),
      'identity register invalid email'
    );
    assertValidation400(
      await jsonFetch(`${idUrl}/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'asha@example.com', password: 'x'.repeat(257) }),
      }),
      'identity login oversized password'
    );
    assertValidation400(
      await jsonFetch(`${idUrl}/contacts`, {
        method: 'POST',
        headers: userHeaders(userId),
        body: JSON.stringify({ contactName: '   ', contactPhone: '+919876543210' }),
      }),
      'identity create contact blank name'
    );
    assertValidation400(
      await jsonFetch(`${idUrl}/contacts`, {
        method: 'POST',
        headers: userHeaders(userId),
        body: JSON.stringify({ contactName: 'Priya', contactPhone: '+919876543210', priorityLevel: 99 }),
      }),
      'identity create contact priorityLevel > 20'
    );
    assertValidation400(
      await jsonFetch(`${idUrl}/contacts/reorder`, {
        method: 'PUT',
        headers: userHeaders(userId),
        body: JSON.stringify({ orderedContactIds: Array.from({ length: 21 }, (_, i) => `c-${i}`) }),
      }),
      'identity reorder > 20 contacts'
    );

    // ── Journey service validation ─────────────────────────────────────
    assertValidation400(
      await jsonFetch(`${jrUrl}/sessions/start`, {
        method: 'POST',
        headers: userHeaders(userId),
        body: JSON.stringify({ originLat: 91, originLng: 77.5 }),
      }),
      'journey start originLat > 90'
    );
    assertValidation400(
      await jsonFetch(`${jrUrl}/sessions/start`, {
        method: 'POST',
        headers: userHeaders(userId),
        body: JSON.stringify({ originLat: 12.97 }),
      }),
      'journey start unpaired originLat without originLng'
    );
    assertValidation400(
      await jsonFetch(`${jrUrl}/sessions/start`, {
        method: 'POST',
        headers: userHeaders(userId),
        body: JSON.stringify({ expectedDurationS: 10 }),
      }),
      'journey start expectedDurationS below minimum'
    );
    assertValidation400(
      await jsonFetch(`${jrUrl}/checkins`, {
        method: 'POST',
        headers: userHeaders(userId),
        body: JSON.stringify({ deadline: '2026-02-31T10:00:00.000Z' }),
      }),
      'journey checkin calendar rollover timestamp'
    );
    assertValidation400(
      await jsonFetch(`${jrUrl}/geocode/search?q=MG+Road&limit=99`, {
        method: 'GET',
        headers: userHeaders(userId),
      }),
      'journey geocode limit > max'
    );

    // Start a real session to test pings and verify SOS is NEVER blocked
    const started = await jsonFetch(`${jrUrl}/sessions/start`, {
      method: 'POST',
      headers: userHeaders(userId),
      body: JSON.stringify({ originLat: 12.9716, originLng: 77.5946, destAddress: 'Indiranagar' }),
    });
    assert.equal(started.status, 201);
    const sessionId = started.body.data.sessionId;

    assertValidation400(
      await jsonFetch(`${jrUrl}/sessions/${sessionId}/ping`, {
        method: 'POST',
        headers: userHeaders(userId),
        body: JSON.stringify({ lat: 12.97, lng: -181 }),
      }),
      'journey ping lng < -180'
    );
    assertValidation400(
      await jsonFetch(`${jrUrl}/sessions/${sessionId}/ping`, {
        method: 'POST',
        headers: userHeaders(userId),
        body: JSON.stringify({ lat: 12.97, lng: 77.59, recordedAt: 'not-a-timestamp' }),
      }),
      'journey ping invalid timestamp'
    );
    assertValidation400(
      await jsonFetch(`${jrUrl}/sessions/${sessionId}/pings/batch`, {
        method: 'POST',
        headers: userHeaders(userId),
        body: JSON.stringify({
          pings: Array.from({ length: 101 }, (_, i) => ({
            lat: 12.97,
            lng: 77.59,
            recordedAt: new Date(Date.now() + i * 1000).toISOString(),
          })),
        }),
      }),
      'journey batch pings > 100'
    );

    // CRITICAL: SOS with empty body must STILL succeed (never blocked by schema validation)
    const sosRes = await jsonFetch(`${jrUrl}/sessions/${sessionId}/sos`, {
      method: 'POST',
      headers: userHeaders(userId),
      body: JSON.stringify({}),
    });
    assert.equal(sosRes.status, 201, `SOS with empty body must return 201, got ${sosRes.status}`);

    // ── Alerting service validation ────────────────────────────────────
    assertValidation400(
      await jsonFetch(`${alUrl}/internal/v1/alerts/trigger`, {
        method: 'POST',
        headers: internalHeaders(),
        body: JSON.stringify({ userId, alertType: 'sos', severity: 'critical', lastLat: 95, lastLng: 77.5 }),
      }),
      'alerting trigger lastLat > 90'
    );
    assertValidation400(
      await jsonFetch(`${alUrl}/internal/v1/alerts/deliveries/receipt`, {
        method: 'POST',
        headers: internalHeaders(),
        body: JSON.stringify({ provider: 'twilio', deliveryId: 'd-1', status: 'unknown_status' }),
      }),
      'alerting delivery receipt invalid status'
    );
    assertValidation400(
      await jsonFetch(`${alUrl}/notifications/webhooks/sendgrid`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-saferoam-webhook-secret': 'test-sendgrid-webhook-secret-32chars!',
        },
        body: JSON.stringify(Array.from({ length: 101 }, () => ({ event: 'delivered' }))),
      }),
      'alerting sendgrid webhook > 100 events'
    );
    assertValidation400(
      await jsonFetch(`${alUrl}/alerts/escalation-policy`, {
        method: 'PUT',
        headers: userHeaders(userId),
        body: JSON.stringify({ intervalsSeconds: [0] }),
      }),
      'alerting escalationPolicy interval < 1'
    );
    assertValidation400(
      await jsonFetch(`${alUrl}/alerts?status=bogus`, {
        method: 'GET',
        headers: userHeaders(userId),
      }),
      'alerting list invalid status'
    );

    // ── Community service validation ───────────────────────────────────
    assertValidation400(
      await jsonFetch(`${cmUrl}/zones`, {
        method: 'POST',
        headers: userHeaders(userId),
        body: JSON.stringify({ lat: 120, lng: 77.5, category: 'poor_lighting' }),
      }),
      'community zone lat > 90'
    );
    assertValidation400(
      await jsonFetch(`${cmUrl}/zones`, {
        method: 'POST',
        headers: userHeaders(userId),
        body: JSON.stringify({ lat: 12.97, lng: 77.59, radiusMeters: 99999, category: 'poor_lighting' }),
      }),
      'community zone radiusMeters > 5000'
    );
    assertValidation400(
      await jsonFetch(`${cmUrl}/zones`, {
        method: 'POST',
        headers: userHeaders(userId),
        body: JSON.stringify({ lat: 12.97, lng: 77.59, title: 'x'.repeat(141), category: 'poor_lighting' }),
      }),
      'community zone title > 140'
    );
    assertValidation400(
      await jsonFetch(`${cmUrl}/zones?status=bogus`, {
        method: 'GET',
        headers: userHeaders(userId),
      }),
      'community list invalid status'
    );

    // ── Evidence service validation ────────────────────────────────────
    assertValidation400(
      await jsonFetch(`${evUrl}/evidence`, {
        method: 'POST',
        headers: userHeaders(userId),
        body: JSON.stringify({ type: 'video', title: 'Clip' }),
      }),
      'evidence invalid type'
    );
    assertValidation400(
      await jsonFetch(`${evUrl}/evidence`, {
        method: 'POST',
        headers: userHeaders(userId),
        body: JSON.stringify({ type: 'text', title: 'Huge', content: 'a'.repeat(100_001) }),
      }),
      'evidence content > 100,000 chars'
    );
    assertValidation400(
      await jsonFetch(`${evUrl}/evidence`, {
        method: 'POST',
        headers: userHeaders(userId),
        body: JSON.stringify({ type: 'photo', title: 'Big token', uploadToken: 't'.repeat(257) }),
      }),
      'evidence uploadToken > 256'
    );

    // ── Operations service validation ──────────────────────────────────
    assertValidation400(
      await jsonFetch(`${opUrl}/internal/v1/audit`, {
        method: 'POST',
        headers: internalHeaders(),
        body: JSON.stringify({
          actorId: 'admin-1',
          actorRole: 'admin',
          action: 'test.event',
          resourceType: 'zone',
          resourceId: 'z-1',
          outcome: 'success',
          recordedAt: '2026-02-31T00:00:00.000Z',
        }),
      }),
      'operations audit invalid rollover timestamp'
    );
    assertValidation400(
      await jsonFetch(`${opUrl}/admin/webhooks`, {
        method: 'POST',
        headers: userHeaders(userId, 'admin'),
        body: JSON.stringify({ name: 'Bad hook', targetUrl: 'ftp://bad.example.com/hook', events: ['alert.created'] }),
      }),
      'operations webhook non-http URL'
    );
    assertValidation400(
      await jsonFetch(`${opUrl}/admin/webhooks`, {
        method: 'POST',
        headers: userHeaders(userId, 'admin'),
        body: JSON.stringify({ name: 'Empty hook', targetUrl: 'https://example.com/hook', events: [] }),
      }),
      'operations webhook empty events'
    );
    assertValidation400(
      await jsonFetch(`${opUrl}/admin/feature-flags/late_arrival_scanner`, {
        method: 'PATCH',
        headers: userHeaders(userId, 'admin'),
        body: JSON.stringify({ enabled: 'yes' }),
      }),
      'operations feature flag non-boolean enabled'
    );
    for (const badQuery of ['limit=101', 'limit=0', 'limit=abc', 'cursor=not-valid-base64!']) {
      assertValidation400(
        await jsonFetch(`${opUrl}/admin/audit-logs?${badQuery}`, {
          method: 'GET',
          headers: userHeaders(userId, 'admin'),
        }),
        `operations audit-logs bad query (${badQuery})`
      );
    }
  }
});

test('Pagination: cursor pagination walks all 5 resources deterministically with tied timestamps and rejects bad cursors/limits', async (t) => {
  const userId = crypto.randomUUID();
  const broker = new InMemoryEventBroker();
  const journeyRepo = new InMemoryJourneyRepository();
  const alertRepo = new InMemoryAlertRepository();
  const communityRepo = new InMemoryCommunityRepository();
  const evidenceRepo = new InMemoryEvidenceRepository();
  const opsRepo = new InMemoryOperationsRepository();

  const journey = createJourneyApp({
    port: 0,
    internalAuthSecret: INTERNAL_SECRET,
    encryptionKey: COORD_KEY,
    repository: journeyRepo,
    outbox: new InMemoryOutbox(),
    eventPublisher: broker,
  });
  const alerting = createAlertingApp({
    port: 0,
    internalAuthSecret: INTERNAL_SECRET,
    repository: alertRepo,
    outbox: new InMemoryOutbox(),
    eventPublisher: broker,
  });
  const community = createCommunityApp({
    port: 0,
    internalAuthSecret: INTERNAL_SECRET,
    repository: communityRepo,
    outbox: new InMemoryOutbox(),
    eventPublisher: broker,
  });
  const evidence = createEvidenceApp({
    port: 0,
    internalAuthSecret: INTERNAL_SECRET,
    vaultKey: VAULT_KEY,
    repository: evidenceRepo,
    outbox: new InMemoryOutbox(),
    eventPublisher: broker,
  });
  const ops = createOperationsApp({
    port: 0,
    internalAuthSecret: INTERNAL_SECRET,
    repository: opsRepo,
  });

  const apps = [journey, alerting, community, evidence, ops];
  t.after(async () => {
    await Promise.all(apps.map((a) => a.stop()));
  });
  const ports = await Promise.all(apps.map((a) => a.listen(0)));
  const [jrUrl, alUrl, cmUrl, evUrl, opUrl] = ports.map((p) => `http://127.0.0.1:${p}`);

  const tiedTs = '2026-12-18T10:00:00.000Z';
  const timestamps = [
    '2026-12-18T12:00:00.000Z',
    '2026-12-18T11:00:00.000Z',
    tiedTs,
    tiedTs,
    tiedTs,
    '2026-12-18T09:00:00.000Z',
    '2026-12-18T08:00:00.000Z',
  ];
  const fixedIds = [
    '00000000-0000-4000-8000-000000000007',
    '00000000-0000-4000-8000-000000000006',
    '00000000-0000-4000-8000-000000000005',
    '00000000-0000-4000-8000-000000000004',
    '00000000-0000-4000-8000-000000000003',
    '00000000-0000-4000-8000-000000000002',
    '00000000-0000-4000-8000-000000000001',
  ];

  // Seed 7 items per resource (3 sharing the exact same timestamp to test keyset tie-breaking)
  for (let i = 0; i < 7; i += 1) {
    await journeyRepo.createSession({
      sessionId: fixedIds[i],
      userId,
      status: 'completed',
      clientPlatform: 'web',
      startedAt: timestamps[i],
      expectedEndAt: null,
      destAddress: `Trip ${i + 1}`,
      snoozedUntil: null,
      encryptedLastLocation: null,
      lastPingAt: null,
      pingCount: i,
      shareTokenHash: '',
      hasAlert: false,
    });
    await alertRepo.create({
      id: fixedIds[i],
      idempotencyKey: `idem-${i}`,
      userId,
      userName: 'Asha',
      sessionId: null,
      alertType: 'sos',
      severity: 'critical',
      status: 'active',
      escalationLevel: 1,
      maxEscalationLevel: 3,
      nextEscalationAt: null,
      lastEscalatedAt: null,
      escalationIntervalsSeconds: [120, 300],
      targetContactIds: null,
      stagedEscalation: false,
      lastLat: '12.97',
      lastLng: '77.59',
      responseTokenHash: `hash-${i}`,
      responseTokenExpiresAt: '2026-12-19T12:00:00.000Z',
      isCovert: false,
      isRead: false,
      createdAt: timestamps[i],
      resolvedAt: null,
    });
    await communityRepo.createZone(
      {
        id: fixedIds[i],
        lat: '12.9716',
        lng: '77.5946',
        radiusMeters: 100,
        title: `Zone ${i + 1}`,
        description: 'Test safety observation',
        category: 'poor_lighting',
        voteCount: 0,
        verificationStatus: 'pending',
        createdAt: timestamps[i],
      },
      userId
    );
    await evidenceRepo.create({
      id: fixedIds[i],
      userId,
      sessionId: null,
      type: 'text',
      title: `Note ${i + 1}`,
      encryptedContent: null,
      objectKey: null,
      mimeType: null,
      fileSizeBytes: null,
      sha256Checksum: null,
      originalFilename: null,
      encryptionKeyId: null,
      createdAt: timestamps[i],
    });
    await opsRepo.recordAudit({
      id: fixedIds[i],
      actorId: userId,
      actorRole: 'admin',
      action: `action.${i + 1}`,
      resourceType: 'zone',
      resourceId: fixedIds[i],
      outcome: 'success',
      metadata: null,
      recordedAt: timestamps[i],
    });
  }

  async function walkAll(baseUrl, headers, idField, label) {
    const collected = [];
    let cursor = null;
    let pages = 0;
    do {
      const qs = new URLSearchParams({ limit: '3' });
      if (cursor) qs.set('cursor', cursor);
      const res = await jsonFetch(`${baseUrl}?${qs.toString()}`, { method: 'GET', headers });
      assert.equal(res.status, 200, `${label} page ${pages + 1}: expected 200`);
      assert.ok(Array.isArray(res.body.data), `${label}: expected array data`);
      assert.equal(res.body.meta.limit, 3, `${label}: expected meta.limit=3`);
      assert.ok(res.body.data.length <= 3, `${label}: page exceeded limit`);
      collected.push(...res.body.data.map((item) => item[idField]));
      cursor = res.body.meta.nextCursor;
      pages += 1;
      if (res.body.meta.hasMore) {
        assert.ok(typeof cursor === 'string' && cursor.length > 0, `${label}: hasMore requires nextCursor`);
      } else {
        assert.equal(cursor, null, `${label}: final page must return nextCursor=null`);
      }
      assert.ok(pages <= 5, `${label}: pagination did not terminate`);
    } while (cursor);

    assert.equal(pages, 3, `${label}: expected 3 pages (3+3+1) for 7 items`);
    assert.deepEqual(collected, fixedIds, `${label}: expected exact DESC order with zero duplicates/skips`);

    assertValidation400(
      await jsonFetch(`${baseUrl}?limit=101`, { method: 'GET', headers }),
      `${label} limit=101`
    );
    assertValidation400(
      await jsonFetch(`${baseUrl}?cursor=broken-cursor`, { method: 'GET', headers }),
      `${label} invalid cursor`
    );
  }

  await walkAll(`${jrUrl}/sessions/history`, userHeaders(userId), 'sessionId', 'session history');
  await walkAll(`${alUrl}/alerts`, userHeaders(userId), 'id', 'alerts');
  await walkAll(`${cmUrl}/zones`, userHeaders(userId), 'id', 'zones');
  await walkAll(`${evUrl}/evidence`, userHeaders(userId), 'id', 'evidence');
  await walkAll(`${opUrl}/admin/audit-logs`, userHeaders(userId, 'admin'), 'id', 'audit logs');
});

test('Pagination SQL: Postgres repositories issue parameterized keyset queries with LIMIT limit + 1', async () => {
  const captured = [];
  const db = makeFakeDb(captured);
  const userId = '11111111-1111-4111-8111-111111111111';
  const cursor = encodeCursor('2026-12-18T10:00:00.000Z', '22222222-2222-4222-8222-222222222222');

  await new PostgresJourneyRepository(db).listCompletedSessionsByUser(userId, { limit: 10, cursor });
  await new PostgresAlertRepository(db).listByUser(userId, { limit: 10, cursor, includeCovert: false });
  await new PostgresCommunityRepository(db).listZones({ limit: 10, cursor, status: 'verified' });
  await new PostgresEvidenceRepository(db).listByUser(userId, { limit: 10, cursor });
  await new PostgresOperationsRepository(db).listAuditLogs(10, cursor);

  assert.equal(captured.length, 5);

  // Journey
  assert.match(captured[0].text, /\(started_at, session_id\) < \(\$\d+::timestamptz, \$\d+::uuid\)/i);
  assert.match(captured[0].text, /ORDER BY started_at DESC, session_id DESC\s+LIMIT \$\d+/i);
  assert.equal(captured[0].params.at(-1), 11);

  // Alerting
  assert.match(captured[1].text, /\(created_at, id\) < \(\$\d+::timestamptz, \$\d+::uuid\)/i);
  assert.match(captured[1].text, /ORDER BY created_at DESC, id DESC\s+LIMIT \$\d+/i);
  assert.equal(captured[1].params.at(-1), 11);

  // Community
  assert.match(captured[2].text, /\((?:z\.)?created_at, (?:z\.)?id\) < \(\$\d+::timestamptz, \$\d+::uuid\)/i);
  assert.match(captured[2].text, /ORDER BY (?:z\.)?created_at DESC, (?:z\.)?id DESC\s+LIMIT \$\d+/i);
  assert.equal(captured[2].params.at(-1), 11);

  // Evidence
  assert.match(captured[3].text, /\(created_at, id\) < \(\$\d+::timestamptz, \$\d+::uuid\)/i);
  assert.match(captured[3].text, /ORDER BY created_at DESC, id DESC\s+LIMIT \$\d+/i);
  assert.equal(captured[3].params.at(-1), 11);

  // Operations
  assert.match(captured[4].text, /\(recorded_at, id\) < \(\$\d+::timestamptz, \$\d+::uuid\)/i);
  assert.match(captured[4].text, /ORDER BY recorded_at DESC, id DESC\s+LIMIT \$\d+/i);
  assert.equal(captured[4].params.at(-1), 11);
});

test('Indexes: audit section 11.2 and pagination migrations match real table names and avoid duplicating unique active journey index', () => {
  // Journey: migration 005 after 004, real table scheduled_checkins (not checkins)
  const journey005 = JOURNEY_MIGRATIONS.find((m) => m.version === '005_add_audit_and_pagination_indexes');
  assert.ok(journey005, 'Expected migration 005_add_audit_and_pagination_indexes');
  const journeySql = journey005.upSql;
  assert.match(journeySql, /CREATE INDEX IF NOT EXISTS idx_scheduled_checkins_status_deadline\s+ON scheduled_checkins \(status, deadline\)/i);
  assert.match(journeySql, /CREATE INDEX IF NOT EXISTS idx_travel_sessions_user_status_started_id\s+ON travel_sessions \(user_id, status, started_at DESC, session_id DESC\)/i);
  assert.doesNotMatch(journeySql, /CREATE UNIQUE INDEX IF NOT EXISTS uq_travel_sessions_one_active_per_user/i);
  assert.match(JOURNEY_MIGRATIONS.find((m) => m.version === '004_enforce_single_active_journey').upSql, /uq_travel_sessions_one_active_per_user/i);

  // Alerting: migration 006
  const alerting006 = ALERTING_MIGRATIONS.find((m) => m.version === '006_add_audit_and_pagination_indexes');
  assert.ok(alerting006, 'Expected migration 006_add_audit_and_pagination_indexes');
  const alertSql = alerting006.upSql;
  assert.match(alertSql, /CREATE INDEX IF NOT EXISTS idx_alerts_escalation\s+ON alerts \(status, escalation_level, created_at\)/i);
  assert.match(alertSql, /CREATE INDEX IF NOT EXISTS idx_alerts_user_visible_created_id\s+ON alerts \(user_id, created_at DESC, id DESC\)\s+WHERE is_covert = FALSE/i);
  assert.match(alertSql, /CREATE INDEX IF NOT EXISTS idx_alerts_user_created_id\s+ON alerts \(user_id, created_at DESC, id DESC\)/i);

  // Community: migration 002
  assert.equal(COMMUNITY_MIGRATIONS.at(-1)?.version, '002_add_zone_and_pagination_indexes');
  const communitySql = COMMUNITY_MIGRATIONS.at(-1).upSql;
  assert.match(communitySql, /CREATE INDEX IF NOT EXISTS idx_unsafe_zones_coordinates\s+ON unsafe_zones \(lat, lng\)/i);
  assert.match(communitySql, /CREATE INDEX IF NOT EXISTS idx_unsafe_zones_created_id\s+ON unsafe_zones \(created_at DESC, id DESC\)/i);
  assert.match(communitySql, /CREATE INDEX IF NOT EXISTS idx_unsafe_zones_verification_created_id\s+ON unsafe_zones \(verification_status, created_at DESC, id DESC\)/i);

  // Evidence: migration 003 (and 004 adds ML-KEM key management)
  const evidence003 = EVIDENCE_MIGRATIONS.find((m) => m.version === '003_add_evidence_pagination_index');
  assert.ok(evidence003, 'Missing 003_add_evidence_pagination_index');
  assert.match(
    evidence003.upSql,
    /CREATE INDEX IF NOT EXISTS idx_evidence_records_user_created_id\s+ON evidence_records \(user_id, created_at DESC, id DESC\)/i
  );
  assert.equal(EVIDENCE_MIGRATIONS.at(-1)?.version, '004_add_pqc_key_management');

  // Operations: migration 002 (003 adds incidents/tickets, 004 adds governance grants, 005 adds hash chain)
  const ops002 = OPERATIONS_MIGRATIONS.find((m) => m.version === '002_add_audit_logs_pagination_index');
  assert.ok(ops002, 'Missing 002_add_audit_logs_pagination_index');
  assert.match(
    ops002.upSql,
    /CREATE INDEX IF NOT EXISTS idx_audit_logs_recorded_id\s+ON audit_logs \(recorded_at DESC, id DESC\)/i
  );
  assert.equal(OPERATIONS_MIGRATIONS.at(-1)?.version, '005_audit_log_hash_chain');
});

test('Clients: web-client and web-admin implement cursor pagination helpers and controls', () => {
  const apiTs = fs.readFileSync(path.resolve('apps/web-client/src/lib/api.ts'), 'utf8');
  const appTsx = [
    'apps/web-client/src/hooks/useResources.ts',
    'apps/web-client/src/features/journey/JourneysView.tsx',
    'apps/web-client/src/features/community/UnsafeZonesView.tsx',
    'apps/web-client/src/features/alerts/AlertsView.tsx',
    'apps/web-client/src/features/vault/ToolsView.tsx',
  ]
    .map((p) => fs.readFileSync(path.resolve(p), 'utf8'))
    .join('\n');
  const adminSvc = fs.readFileSync(path.resolve('apps/web-admin/src/app/services/admin.service.ts'), 'utf8');
  const auditTs = fs.readFileSync(path.resolve('apps/web-admin/src/app/components/audit-logs/audit-logs.component.ts'), 'utf8');
  const auditHtml = fs.readFileSync(path.resolve('apps/web-admin/src/app/components/audit-logs/audit-logs.component.html'), 'utf8');

  assert.match(apiTs, /export async function apiPage</);
  assert.match(appTsx, /export function useCursorList<T>/);
  assert.match(appTsx, /useCursorList<Session>\('\/sessions\/history'/);
  assert.match(appTsx, /useCursorList<Zone>\('\/zones'/);
  assert.match(appTsx, /useCursorList<Alert>\('\/alerts'/);
  assert.match(appTsx, /useCursorList<Evidence>\('\/evidence'/);
  assert.match(appTsx, /Load more journeys/);
  assert.match(appTsx, /Load more notices/);
  assert.match(appTsx, /Load more alerts/);
  assert.match(appTsx, /Load more evidence/);

  assert.match(adminSvc, /nextCursor\?: string \| null/);
  assert.match(adminSvc, /hasMore\?: boolean/);
  assert.match(auditTs, /cursorStack/);
  assert.match(auditTs, /nextPage\(\)/);
  assert.match(auditTs, /prevPage\(\)/);
  assert.match(auditHtml, /\(click\)="nextPage\(\)"/);
  assert.match(auditHtml, /\(click\)="prevPage\(\)"/);
});
