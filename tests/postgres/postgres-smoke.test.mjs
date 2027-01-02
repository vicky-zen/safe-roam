import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import net from 'node:net';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  MigrationRunner,
  createPostgresExecutor,
  generateTotpCode,
  signSessionToken,
} from '../../packages/contracts/dist/index.js';
import { createApiGatewayApp } from '../../services/api-gateway/dist/app.js';
import { derivePasswordHash } from '../../services/identity-service/dist/domain/models.js';
import { ALERTING_MIGRATIONS } from '../../services/alerting-service/dist/infrastructure/migrations.js';
import { COMMUNITY_MIGRATIONS } from '../../services/community-service/dist/infrastructure/migrations.js';
import { EVIDENCE_MIGRATIONS } from '../../services/evidence-service/dist/infrastructure/migrations.js';
import { IDENTITY_MIGRATIONS } from '../../services/identity-service/dist/infrastructure/migrations.js';
import { JOURNEY_MIGRATIONS } from '../../services/journey-service/dist/infrastructure/migrations.js';
import { OPERATIONS_MIGRATIONS } from '../../services/operations-service/dist/infrastructure/migrations.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');

const SERVICES = [
  {
    key: 'identity',
    name: 'identity-service',
    entrypoint: path.join(REPO_ROOT, 'services', 'identity-service', 'dist', 'index.js'),
    migrations: IDENTITY_MIGRATIONS,
  },
  {
    key: 'journey',
    name: 'journey-service',
    entrypoint: path.join(REPO_ROOT, 'services', 'journey-service', 'dist', 'index.js'),
    migrations: JOURNEY_MIGRATIONS,
  },
  {
    key: 'alerting',
    name: 'alerting-service',
    entrypoint: path.join(REPO_ROOT, 'services', 'alerting-service', 'dist', 'index.js'),
    migrations: ALERTING_MIGRATIONS,
  },
  {
    key: 'community',
    name: 'community-service',
    entrypoint: path.join(REPO_ROOT, 'services', 'community-service', 'dist', 'index.js'),
    migrations: COMMUNITY_MIGRATIONS,
  },
  {
    key: 'evidence',
    name: 'evidence-service',
    entrypoint: path.join(REPO_ROOT, 'services', 'evidence-service', 'dist', 'index.js'),
    migrations: EVIDENCE_MIGRATIONS,
  },
  {
    key: 'operations',
    name: 'operations-service',
    entrypoint: path.join(REPO_ROOT, 'services', 'operations-service', 'dist', 'index.js'),
    migrations: OPERATIONS_MIGRATIONS,
  },
];

function buildSchemaDatabaseUrl(baseUrl, schemaName) {
  const url = new URL(baseUrl);
  url.searchParams.set('options', `-c search_path=${schemaName}`);
  return url.toString();
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Failed to allocate ephemeral TCP port.')));
        return;
      }
      const { port } = addr;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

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

async function waitForReady(serviceName, baseUrl, proc, logs, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = 'no response yet';
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error(
        `${serviceName} exited prematurely with code ${proc.exitCode}.\n--- logs ---\n${logs.join('')}`
      );
    }
    try {
      const res = await jsonFetch(`${baseUrl}/health/ready`);
      if (res.status === 200 && res.body?.status === 'ready') {
        return;
      }
      lastError = `HTTP ${res.status} (${JSON.stringify(res.body)})`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(
    `${serviceName} failed readiness check within ${timeoutMs}ms (last error: ${lastError}).\n--- logs ---\n${logs.join('')}`
  );
}

async function stopChild(proc) {
  if (!proc || proc.exitCode !== null) return;
  await new Promise((resolve) => {
    const forceKill = setTimeout(() => {
      try {
        proc.kill('SIGKILL');
      } catch {
        // Already exited
      }
      resolve();
    }, 5_000);
    forceKill.unref?.();
    proc.once('exit', () => {
      clearTimeout(forceKill);
      resolve();
    });
    try {
      proc.kill('SIGTERM');
    } catch {
      clearTimeout(forceKill);
      resolve();
    }
  });
}

test('PostgreSQL smoke: migrations, boot of all 6 database-backed services, and live read/write verification', async (t) => {
  const baseDatabaseUrl = (process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || '').trim();
  if (!baseDatabaseUrl) {
    assert.fail(
      [
        'TEST_DATABASE_URL (or DATABASE_URL) is required to run the live PostgreSQL smoke test.',
        'Start a real PostgreSQL container and re-run:',
        '  docker run --rm -d --name saferoam-pg-smoke \\',
        '    -e POSTGRES_USER=saferoam -e POSTGRES_PASSWORD=saferoam -e POSTGRES_DB=saferoam \\',
        '    -p 5432:5432 postgres:16-alpine',
        '  TEST_DATABASE_URL="postgresql://saferoam:saferoam@127.0.0.1:5432/saferoam?sslmode=disable" npm run test:postgres',
      ].join('\n')
    );
  }

  const runId = crypto.randomBytes(4).toString('hex');
  const signingSecret = `pg-smoke-jwt-secret-${crypto.randomBytes(16).toString('hex')}`;
  const internalAuthSecret = `pg-smoke-internal-secret-${crypto.randomBytes(16).toString('hex')}`;
  const dataEncryptionKey = crypto.randomBytes(32).toString('base64');

  const adminDb = await createPostgresExecutor(baseDatabaseUrl, {
    applicationName: 'saferoam-pg-smoke-admin',
    max: 4,
    min: 0,
  });

  const pingOk = await adminDb.ping();
  assert.equal(
    pingOk,
    true,
    'Failed to connect to PostgreSQL via TEST_DATABASE_URL / DATABASE_URL.'
  );

  const schemas = [];
  const serviceDbs = new Map();
  const children = [];
  let gateway = null;

  t.after(async () => {
    if (gateway) {
      await gateway.stop();
    }
    await Promise.all(children.map((proc) => stopChild(proc)));
    await Promise.all([...serviceDbs.values()].map((db) => db.close()));
    for (const schema of schemas) {
      await adminDb.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    }
    await adminDb.close();
  });

  // 1. Provision isolated schemas and execute + verify idempotent migrations for all 6 services
  const serviceUrls = {};
  const serviceEnvUrls = {};

  for (const svc of SERVICES) {
    const schemaName = `sr_smoke_${runId}_${svc.key}`;
    await adminDb.query(`CREATE SCHEMA "${schemaName}"`);
    schemas.push(schemaName);

    const schemaDbUrl = buildSchemaDatabaseUrl(baseDatabaseUrl, schemaName);
    serviceEnvUrls[svc.key] = schemaDbUrl;

    const svcDb = await createPostgresExecutor(schemaDbUrl, {
      applicationName: `${svc.name}-migrator`,
      max: 3,
      min: 0,
    });
    serviceDbs.set(svc.key, svcDb);

    if (svc.key === 'identity') {
      // Simulate a pre-SR-02 legacy database: apply migration 001, insert a legacy user
      // whose duress_hash was derived with the primary salt and had no duress_salt column,
      // then apply migration 002 and confirm duress_salt is backfilled cleanly.
      const legacyRunner = new MigrationRunner(svc.name, svcDb, [svc.migrations[0]]);
      const legacyRun = await legacyRunner.run();
      assert.deepEqual(legacyRun.applied, ['001_init_identity_schema']);

      const legacyId = crypto.randomUUID();
      const legacySalt = crypto.randomBytes(16).toString('hex');
      const legacyPrimaryHash = derivePasswordHash('LegacyPrimary123!', legacySalt).toString('hex');
      const legacyDuressHash = derivePasswordHash('LegacyDuress999!', legacySalt).toString('hex');
      await svcDb.query(
        `INSERT INTO users (id, name, email, phone, salt, password_hash, duress_hash)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          legacyId,
          'Legacy User',
          `legacy.${runId}@example.com`,
          '+919800000099',
          legacySalt,
          legacyPrimaryHash,
          legacyDuressHash,
        ]
      );

      const upgradeRunner = new MigrationRunner(svc.name, svcDb, svc.migrations);
      const upgradeRun = await upgradeRunner.run();
      assert.deepEqual(upgradeRun.skipped, ['001_init_identity_schema']);
      assert.deepEqual(upgradeRun.applied, [
        '002_add_role_mfa_and_duress_salt',
        '003_add_outbox_retry_and_dlq',
        '004_add_admin_roles_and_suspension',
        '005_add_session_revoked_before_and_mfa_step',
        '006_account_verification_sessions_prefs_deletion',
        '007_refresh_token_rotations',
      ]);

      const backfilled = await svcDb.query(
        'SELECT role, duress_salt, mfa_enabled, mfa_secret, mfa_recovery_hashes FROM users WHERE id = $1',
        [legacyId]
      );
      assert.equal(backfilled.rows[0].role, 'user');
      assert.equal(backfilled.rows[0].duress_salt, legacySalt);
      assert.equal(backfilled.rows[0].mfa_enabled, false);
      assert.equal(backfilled.rows[0].mfa_secret, null);
      assert.deepEqual(backfilled.rows[0].mfa_recovery_hashes, []);

      const secondRun = await upgradeRunner.run();
      assert.deepEqual(secondRun.applied, []);
      assert.equal(secondRun.skipped.length, svc.migrations.length);
      continue;
    }

    const runner = new MigrationRunner(svc.name, svcDb, svc.migrations);
    const firstRun = await runner.run();
    assert.equal(
      firstRun.applied.length,
      svc.migrations.length,
      `${svc.name}: expected all migrations to apply on first run`
    );
    assert.deepEqual(firstRun.skipped, []);

    const secondRun = await runner.run();
    assert.deepEqual(secondRun.applied, []);
    assert.equal(
      secondRun.skipped.length,
      svc.migrations.length,
      `${svc.name}: expected second migration run to be idempotent`
    );
  }

  // 2. Boot all 6 compiled Node services as real child processes with DATABASE_URL set
  for (const svc of SERVICES) {
    const port = await getFreePort();
    const baseUrl = `http://127.0.0.1:${port}`;
    serviceUrls[svc.key] = baseUrl;

    const logs = [];
    const child = spawn(process.execPath, [svc.entrypoint], {
      cwd: REPO_ROOT,
      env: {
        ...process.env,
        NODE_ENV: 'test',
        PORT: String(port),
        DATABASE_URL: serviceEnvUrls[svc.key],
        DB_POOL_MAX: '5',
        DB_POOL_MIN: '0',
        JWT_SIGNING_SECRET: signingSecret,
        INTERNAL_SERVICE_TOKEN: internalAuthSecret,
        DATA_ENCRYPTION_KEY_BASE64: dataEncryptionKey,
        ...((svc.key === 'alerting' || svc.key === 'journey') && serviceUrls.identity
          ? { IDENTITY_SERVICE_URL: serviceUrls.identity }
          : {}),
        SAFEROAM_LOG_SILENT: 'false',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout?.on('data', (chunk) => logs.push(chunk.toString('utf8')));
    child.stderr?.on('data', (chunk) => logs.push(chunk.toString('utf8')));
    children.push(child);

    await waitForReady(svc.name, baseUrl, child, logs);
  }

  // 3. Wire API Gateway to the 6 live PostgreSQL-backed services
  gateway = createApiGatewayApp({
    port: 0,
    signingSecret,
    internalAuthSecret,
    upstreams: serviceUrls,
  });
  const gwPort = await gateway.listen(0);
  const gwBase = `http://127.0.0.1:${gwPort}/api/v1`;

  const csrfRes = await jsonFetch(`${gwBase}/auth/csrf`);
  assert.equal(csrfRes.status, 200);
  const csrfToken = csrfRes.body.data.csrfToken;

  const mintToken = (userId, isAdmin = false) =>
    signSessionToken(
      {
        sub: userId,
        email: `${userId}@example.com`,
        name: 'Smoke Test User',
        role: isAdmin ? 'admin' : 'user',
        isAdmin,
        isDuress: false,
        mfaVerified: isAdmin,
        jti: crypto.randomUUID(),
      },
      signingSecret,
      900
    );

  const gwHeaders = (userId = '', isAdmin = false, contentType = 'application/json') => {
    const cookies = [`sr_csrf=${csrfToken}`];
    if (userId) {
      cookies.push(`sr_access=${encodeURIComponent(mintToken(userId, isAdmin))}`);
    }
    return {
      'content-type': contentType,
      'x-csrf-token': csrfToken,
      cookie: cookies.join('; '),
    };
  };

  // 4a. identity-service: registration, login, roles, duress salt & rotation, encrypted MFA at rest
  const extractCookie = (setCookieHeader, name) => {
    if (!setCookieHeader) return null;
    const match = setCookieHeader.match(new RegExp(`${name}=([^;]+)`));
    return match ? decodeURIComponent(match[1]) : null;
  };

  // Verify backfilled legacy user can log in with duress password against PostgreSQL
  const legacyDuressLogin = await jsonFetch(`${gwBase}/auth/login`, {
    method: 'POST',
    headers: gwHeaders(),
    body: JSON.stringify({
      email: `legacy.${runId}@example.com`,
      password: 'LegacyDuress999!',
    }),
  });
  assert.equal(legacyDuressLogin.status, 200, `legacy duress login failed: ${JSON.stringify(legacyDuressLogin.body)}`);

  const regRes = await jsonFetch(`${gwBase}/auth/register`, {
    method: 'POST',
    headers: gwHeaders(),
    body: JSON.stringify({
      name: 'Priya Menon',
      email: `priya.${runId}@example.com`,
      phone: '+919876543210',
      password: 'SmokeTestPass123!',
      duressPassword: 'InitialDuress123!',
      role: 'admin', // Mass-assignment must be ignored; DB role must remain 'user'
      termsAccepted: true,
      privacyAccepted: true,
    }),
  });
  assert.equal(regRes.status, 201, `identity register failed: ${JSON.stringify(regRes.body)}`);
  const userId = regRes.body.data.id;
  assert.ok(userId);

  const pgRegistered = await serviceDbs
    .get('identity')
    .query('SELECT id, email, role, salt, duress_salt, duress_hash FROM users WHERE id = $1', [userId]);
  assert.equal(pgRegistered.rowCount, 1);
  assert.equal(pgRegistered.rows[0].role, 'user');
  assert.ok(pgRegistered.rows[0].duress_salt);
  assert.notEqual(pgRegistered.rows[0].duress_salt, pgRegistered.rows[0].salt);

  // Initial duress login works on real PostgreSQL
  const initDuressLogin = await jsonFetch(`${gwBase}/auth/login`, {
    method: 'POST',
    headers: gwHeaders(),
    body: JSON.stringify({
      email: `priya.${runId}@example.com`,
      password: 'InitialDuress123!',
    }),
  });
  assert.equal(initDuressLogin.status, 200, `initial duress login failed: ${JSON.stringify(initDuressLogin.body)}`);

  const loginRes = await jsonFetch(`${gwBase}/auth/login`, {
    method: 'POST',
    headers: gwHeaders(),
    body: JSON.stringify({
      email: `priya.${runId}@example.com`,
      password: 'SmokeTestPass123!',
    }),
  });
  assert.equal(loginRes.status, 200, `identity login failed: ${JSON.stringify(loginRes.body)}`);
  assert.equal(loginRes.body.data.user.role, 'user');
  const userSessionCookie = extractCookie(loginRes.headers.get('set-cookie'), 'sr_access');
  assert.ok(userSessionCookie);

  // Regular user must receive 403 on admin routes
  const nonAdminDash = await jsonFetch(`${gwBase}/admin/dashboard`, {
    headers: { cookie: `sr_access=${encodeURIComponent(userSessionCookie)}` },
  });
  assert.equal(nonAdminDash.status, 403);

  // Update duress password -> verify new duress_salt is saved -> rotate primary password -> verify duress login still succeeds
  const updateDuress = await jsonFetch(`${gwBase}/users/duress-password`, {
    method: 'PUT',
    headers: {
      'content-type': 'application/json',
      'x-csrf-token': csrfToken,
      cookie: `sr_csrf=${csrfToken}; sr_access=${encodeURIComponent(userSessionCookie)}`,
    },
    body: JSON.stringify({
      currentPassword: 'SmokeTestPass123!',
      duressPassword: 'RotatedDuress456!',
    }),
  });
  assert.equal(updateDuress.status, 200, `update duress failed: ${JSON.stringify(updateDuress.body)}`);

  const pgAfterDuress = await serviceDbs
    .get('identity')
    .query('SELECT salt, duress_salt FROM users WHERE id = $1', [userId]);
  assert.notEqual(pgAfterDuress.rows[0].duress_salt, pgRegistered.rows[0].duress_salt);
  assert.notEqual(pgAfterDuress.rows[0].duress_salt, pgAfterDuress.rows[0].salt);

  const changePwd = await jsonFetch(`${gwBase}/auth/password/change`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-csrf-token': csrfToken,
      cookie: `sr_csrf=${csrfToken}; sr_access=${encodeURIComponent(userSessionCookie)}`,
    },
    body: JSON.stringify({
      currentPassword: 'SmokeTestPass123!',
      newPassword: 'SmokeTestPass456!',
    }),
  });
  assert.equal(changePwd.status, 200, `password change failed: ${JSON.stringify(changePwd.body)}`);

  const duressAfterRotate = await jsonFetch(`${gwBase}/auth/login`, {
    method: 'POST',
    headers: gwHeaders(),
    body: JSON.stringify({
      email: `priya.${runId}@example.com`,
      password: 'RotatedDuress456!',
    }),
  });
  assert.equal(
    duressAfterRotate.status,
    200,
    `duress login after primary password rotation failed: ${JSON.stringify(duressAfterRotate.body)}`
  );

  // Re-login with rotated primary password for MFA & contacts verification
  const loginAfterRotate = await jsonFetch(`${gwBase}/auth/login`, {
    method: 'POST',
    headers: gwHeaders(),
    body: JSON.stringify({
      email: `priya.${runId}@example.com`,
      password: 'SmokeTestPass456!',
    }),
  });
  assert.equal(loginAfterRotate.status, 200);
  const rotatedCookie = extractCookie(loginAfterRotate.headers.get('set-cookie'), 'sr_access');
  assert.ok(rotatedCookie);

  // MFA enroll -> verify encrypted at rest in PostgreSQL -> confirm -> enforce on login -> recovery -> disable
  const mfaEnroll = await jsonFetch(`${gwBase}/auth/mfa/enroll`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-csrf-token': csrfToken,
      cookie: `sr_csrf=${csrfToken}; sr_access=${encodeURIComponent(rotatedCookie)}`,
    },
  });
  assert.equal(mfaEnroll.status, 200, `mfa enroll failed: ${JSON.stringify(mfaEnroll.body)}`);
  const totpSecret = mfaEnroll.body.data.secret;
  const recoveryCode = mfaEnroll.body.data.recoveryCodes[0];
  assert.ok(totpSecret);

  const pgMfaEnrolled = await serviceDbs
    .get('identity')
    .query('SELECT mfa_enabled, mfa_secret, mfa_recovery_hashes FROM users WHERE id = $1', [userId]);
  assert.equal(pgMfaEnrolled.rows[0].mfa_enabled, false);
  assert.equal(
    typeof pgMfaEnrolled.rows[0].mfa_secret === 'string' &&
      pgMfaEnrolled.rows[0].mfa_secret.startsWith('enc:v1:'),
    true,
    'mfa_secret must be stored as an enc:v1: encrypted envelope in PostgreSQL'
  );
  assert.equal(
    pgMfaEnrolled.rows[0].mfa_secret.includes(totpSecret),
    false,
    'mfa_secret in PostgreSQL must never contain the plaintext TOTP secret'
  );
  assert.equal(pgMfaEnrolled.rows[0].mfa_recovery_hashes.length, 8);

  const mfaConfirm = await jsonFetch(`${gwBase}/auth/mfa/confirm`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-csrf-token': csrfToken,
      cookie: `sr_csrf=${csrfToken}; sr_access=${encodeURIComponent(rotatedCookie)}`,
    },
    body: JSON.stringify({ totpCode: generateTotpCode(totpSecret) }),
  });
  assert.equal(mfaConfirm.status, 200, `mfa confirm failed: ${JSON.stringify(mfaConfirm.body)}`);
  assert.equal(mfaConfirm.body.data.mfaEnabled, true);
  const mfaCookie = extractCookie(mfaConfirm.headers.get('set-cookie'), 'sr_access');
  assert.ok(mfaCookie && mfaCookie !== rotatedCookie);

  // Standard login without MFA code must be rejected; covert duress login must still bypass MFA
  const loginMissingMfa = await jsonFetch(`${gwBase}/auth/login`, {
    method: 'POST',
    headers: gwHeaders(),
    body: JSON.stringify({ email: `priya.${runId}@example.com`, password: 'SmokeTestPass456!' }),
  });
  assert.equal(loginMissingMfa.status, 401);

  const duressBypassMfa = await jsonFetch(`${gwBase}/auth/login`, {
    method: 'POST',
    headers: gwHeaders(),
    body: JSON.stringify({ email: `priya.${runId}@example.com`, password: 'RotatedDuress456!' }),
  });
  assert.equal(duressBypassMfa.status, 200);

  const loginWithTotp = await jsonFetch(`${gwBase}/auth/login`, {
    method: 'POST',
    headers: gwHeaders(),
    body: JSON.stringify({
      email: `priya.${runId}@example.com`,
      password: 'SmokeTestPass456!',
      totpCode: generateTotpCode(totpSecret),
    }),
  });
  assert.equal(loginWithTotp.status, 200);
  assert.equal(loginWithTotp.body.data.user.mfaEnabled, true);

  // Single-use recovery code works once and fails on replay
  const loginWithRecovery = await jsonFetch(`${gwBase}/auth/login`, {
    method: 'POST',
    headers: gwHeaders(),
    body: JSON.stringify({
      email: `priya.${runId}@example.com`,
      password: 'SmokeTestPass456!',
      recoveryCode,
    }),
  });
  assert.equal(loginWithRecovery.status, 200);

  const replayRecovery = await jsonFetch(`${gwBase}/auth/login`, {
    method: 'POST',
    headers: gwHeaders(),
    body: JSON.stringify({
      email: `priya.${runId}@example.com`,
      password: 'SmokeTestPass456!',
      recoveryCode,
    }),
  });
  assert.equal(replayRecovery.status, 401);

  // Disable MFA and confirm columns reset in PostgreSQL
  const mfaDisable = await jsonFetch(`${gwBase}/auth/mfa/disable`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-csrf-token': csrfToken,
      cookie: `sr_csrf=${csrfToken}; sr_access=${encodeURIComponent(mfaCookie)}`,
    },
    body: JSON.stringify({
      currentPassword: 'SmokeTestPass456!',
      totpCode: generateTotpCode(totpSecret),
    }),
  });
  assert.equal(mfaDisable.status, 200);

  const pgMfaDisabled = await serviceDbs
    .get('identity')
    .query('SELECT mfa_enabled, mfa_secret, mfa_recovery_hashes FROM users WHERE id = $1', [userId]);
  assert.equal(pgMfaDisabled.rows[0].mfa_enabled, false);
  assert.equal(pgMfaDisabled.rows[0].mfa_secret, null);
  assert.deepEqual(pgMfaDisabled.rows[0].mfa_recovery_hashes, []);

  // Roles: promote a dedicated admin account in PostgreSQL and verify DB check constraint + real admin login
  const adminReg = await jsonFetch(`${gwBase}/auth/register`, {
    method: 'POST',
    headers: gwHeaders(),
    body: JSON.stringify({
      name: 'Ops Admin',
      email: `admin.${runId}@example.com`,
      phone: '+919800000010',
      password: 'AdminUserPass123!',
      termsAccepted: true,
      privacyAccepted: true,
    }),
  });
  assert.equal(adminReg.status, 201);
  const adminUserId = adminReg.body.data.id;

  await assert.rejects(
    () =>
      serviceDbs
        .get('identity')
        .query(`UPDATE users SET role = 'superadmin' WHERE id = $1`, [adminUserId]),
    /chk_users_role_valid/
  );
  await serviceDbs
    .get('identity')
    .query(`UPDATE users SET role = 'admin' WHERE id = $1`, [adminUserId]);

  const adminLogin = await jsonFetch(`${gwBase}/auth/login`, {
    method: 'POST',
    headers: gwHeaders(),
    body: JSON.stringify({
      email: `admin.${runId}@example.com`,
      password: 'AdminUserPass123!',
    }),
  });
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.body.data.user.role, 'admin');
  assert.equal(adminLogin.body.data.user.mfaEnrollmentRequired, true);
  const adminCookie = extractCookie(adminLogin.headers.get('set-cookie'), 'sr_access');
  assert.ok(adminCookie);

  // Admin without MFA must be rejected from admin endpoints
  const adminDashBlocked = await jsonFetch(`${gwBase}/admin/dashboard`, {
    headers: { cookie: `sr_access=${encodeURIComponent(adminCookie)}` },
  });
  assert.equal(adminDashBlocked.status, 403);
  assert.equal(adminDashBlocked.body.code, 'MFA_REQUIRED');

  // Enroll and confirm MFA for admin, then verify rotated cookie grants admin access
  const adminEnroll = await jsonFetch(`${gwBase}/auth/mfa/enroll`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-csrf-token': csrfToken,
      cookie: `sr_csrf=${csrfToken}; sr_access=${encodeURIComponent(adminCookie)}`,
    },
  });
  assert.equal(adminEnroll.status, 200);

  const adminConfirm = await jsonFetch(`${gwBase}/auth/mfa/confirm`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-csrf-token': csrfToken,
      cookie: `sr_csrf=${csrfToken}; sr_access=${encodeURIComponent(adminCookie)}`,
    },
    body: JSON.stringify({ totpCode: generateTotpCode(adminEnroll.body.data.secret) }),
  });
  assert.equal(adminConfirm.status, 200);
  const adminMfaCookie = extractCookie(adminConfirm.headers.get('set-cookie'), 'sr_access');
  assert.ok(adminMfaCookie && adminMfaCookie !== adminCookie);

  const adminDashOk = await jsonFetch(`${gwBase}/admin/dashboard`, {
    headers: { cookie: `sr_access=${encodeURIComponent(adminMfaCookie)}` },
  });
  assert.equal(adminDashOk.status, 200);

  const contactRes = await jsonFetch(`${gwBase}/contacts`, {
    method: 'POST',
    headers: gwHeaders(userId),
    body: JSON.stringify({ contactName: 'Ananya', contactPhone: '+919811111111' }),
  });
  assert.equal(contactRes.status, 201, `contact create failed: ${JSON.stringify(contactRes.body)}`);

  const contactsList = await jsonFetch(`${gwBase}/contacts`, { headers: gwHeaders(userId) });
  assert.equal(contactsList.status, 200);
  assert.equal(contactsList.body.data.length, 1);
  assert.equal(contactsList.body.data[0].contactName, 'Ananya');

  const pgContacts = await serviceDbs
    .get('identity')
    .query('SELECT id, contact_name FROM trusted_contacts WHERE user_id = $1', [userId]);
  assert.equal(pgContacts.rowCount, 1);

  // 4b. journey-service write + read + direct PostgreSQL verification
  const startRes = await jsonFetch(`${gwBase}/sessions/start`, {
    method: 'POST',
    headers: gwHeaders(userId),
    body: JSON.stringify({
      originLat: 12.9716,
      originLng: 77.5946,
      destAddress: 'Koramangala',
      expectedDurationS: 1800,
    }),
  });
  assert.equal(startRes.status, 201, `journey start failed: ${JSON.stringify(startRes.body)}`);
  const { sessionId, shareToken } = startRes.body.data;

  const pingRes = await jsonFetch(`${gwBase}/sessions/${sessionId}/ping`, {
    method: 'POST',
    headers: { ...gwHeaders(userId), 'x-idempotency-key': `smoke-ping-${runId}` },
    body: JSON.stringify({ lat: 12.9352, lng: 77.6245 }),
  });
  assert.equal(pingRes.status, 200);
  assert.equal(pingRes.body.data.accepted, true);

  const trackRes = await jsonFetch(`${gwBase}/sessions/track/${shareToken}`);
  assert.equal(trackRes.status, 200);
  assert.equal(trackRes.body.data.lastLat, '12.9352');

  const sosKey = `smoke-sos-${runId}`;
  const sosFirst = await jsonFetch(`${gwBase}/sessions/${sessionId}/sos`, {
    method: 'POST',
    headers: { ...gwHeaders(userId), 'x-idempotency-key': sosKey },
  });
  assert.equal(sosFirst.status, 201, `manual SOS failed: ${JSON.stringify(sosFirst.body)}`);
  assert.equal(sosFirst.body.data.deduplicated, false);

  const sosDup = await jsonFetch(`${gwBase}/sessions/${sessionId}/sos`, {
    method: 'POST',
    headers: { ...gwHeaders(userId), 'x-idempotency-key': sosKey },
  });
  assert.equal(sosDup.status, 200);
  assert.equal(sosDup.body.data.deduplicated, true);
  assert.equal(sosDup.body.data.alertId, sosFirst.body.data.alertId);

  const pgSosKeys = await serviceDbs
    .get('journey')
    .query('SELECT idempotency_key, alert_id FROM sos_idempotency_keys WHERE idempotency_key = $1', [sosKey]);
  assert.equal(pgSosKeys.rowCount, 1);
  assert.equal(pgSosKeys.rows[0].alert_id, sosFirst.body.data.alertId);

  const pgJourneyOutbox = await serviceDbs
    .get('journey')
    .query(
      `SELECT event_type, next_attempt_at, last_error, dead_lettered_at
       FROM outbox_events
       WHERE payload->>'idempotencyKey' = $1`,
      [sosKey]
    );
  assert.equal(pgJourneyOutbox.rowCount, 1);
  assert.equal(pgJourneyOutbox.rows[0].event_type, 'anomaly.created');
  assert.ok(pgJourneyOutbox.rows[0].next_attempt_at);

  // Second concurrent/sequential active journey for the same user must be rejected by DB unique constraint (409)
  const dupStartRes = await jsonFetch(`${gwBase}/sessions/start`, {
    method: 'POST',
    headers: gwHeaders(userId),
    body: JSON.stringify({
      originLat: 12.9716,
      originLng: 77.5946,
      destAddress: 'Duplicate Trip',
    }),
  });
  assert.equal(dupStartRes.status, 409);

  // Batch pings > 100 rejected; valid batch written atomically in one transaction
  const overLimitBatch = await jsonFetch(`${gwBase}/sessions/${sessionId}/pings/batch`, {
    method: 'POST',
    headers: gwHeaders(userId),
    body: JSON.stringify({
      pings: Array.from({ length: 101 }, (_, i) => ({
        lat: 12.93 + i * 0.0001,
        lng: 77.62,
        idempotencyKey: `smoke-over-${runId}-${i}`,
      })),
    }),
  });
  assert.equal(overLimitBatch.status, 400);

  const validBatch = await jsonFetch(`${gwBase}/sessions/${sessionId}/pings/batch`, {
    method: 'POST',
    headers: gwHeaders(userId),
    body: JSON.stringify({
      pings: [
        { lat: 12.936, lng: 77.625, idempotencyKey: `smoke-batch-${runId}-1` },
        { lat: 12.937, lng: 77.626, idempotencyKey: `smoke-batch-${runId}-2` },
      ],
    }),
  });
  assert.equal(validBatch.status, 200);
  assert.equal(validBatch.body.data.accepted, 2);

  const endRes = await jsonFetch(`${gwBase}/sessions/${sessionId}/end`, {
    method: 'POST',
    headers: gwHeaders(userId),
  });
  assert.equal(endRes.status, 200);

  const pgSessions = await serviceDbs
    .get('journey')
    .query('SELECT session_id, status, ping_count, has_alert FROM travel_sessions WHERE session_id = $1', [
      sessionId,
    ]);
  assert.equal(pgSessions.rowCount, 1);
  assert.equal(pgSessions.rows[0].status, 'completed');
  assert.equal(pgSessions.rows[0].ping_count, 4);
  assert.equal(pgSessions.rows[0].has_alert, true);

  // Verify scheduled check-in deadline + contact ownership validation & persistence on PostgreSQL
  const contactId = contactsList.body.data[0].id;
  const pastCheckin = await jsonFetch(`${gwBase}/checkins`, {
    method: 'POST',
    headers: gwHeaders(userId),
    body: JSON.stringify({
      deadline: new Date(Date.now() - 60_000).toISOString(),
      contactIds: [contactId],
    }),
  });
  assert.equal(pastCheckin.status, 400);

  const foreignCheckin = await jsonFetch(`${gwBase}/checkins`, {
    method: 'POST',
    headers: gwHeaders(userId),
    body: JSON.stringify({
      deadline: new Date(Date.now() + 30 * 60_000).toISOString(),
      contactIds: [crypto.randomUUID()],
    }),
  });
  assert.equal(foreignCheckin.status, 403);

  const validCheckin = await jsonFetch(`${gwBase}/checkins`, {
    method: 'POST',
    headers: gwHeaders(userId),
    body: JSON.stringify({
      deadline: new Date(Date.now() + 30 * 60_000).toISOString(),
      message: 'Home from office',
      contactIds: [contactId],
      reminderLeadSeconds: 600,
    }),
  });
  assert.equal(validCheckin.status, 201, `checkin create failed: ${JSON.stringify(validCheckin.body)}`);
  const pgCheckin = await serviceDbs
    .get('journey')
    .query('SELECT id, status, reminder_at FROM scheduled_checkins WHERE id = $1', [validCheckin.body.data.id]);
  assert.equal(pgCheckin.rowCount, 1);
  assert.equal(pgCheckin.rows[0].status, 'pending');
  assert.ok(pgCheckin.rows[0].reminder_at);

  // Verify user escalation policy persistence on PostgreSQL
  const policyRes = await jsonFetch(`${gwBase}/alerts/escalation-policy`, {
    method: 'PUT',
    headers: gwHeaders(userId),
    body: JSON.stringify({
      intervalsSeconds: [90, 240],
      contactOrder: [contactId],
      stagedEscalation: true,
      reminderLeadSeconds: 600,
    }),
  });
  assert.equal(policyRes.status, 200, `escalation policy update failed: ${JSON.stringify(policyRes.body)}`);
  const pgPolicy = await serviceDbs
    .get('alerting')
    .query('SELECT intervals_seconds, staged_escalation FROM user_escalation_policies WHERE user_id = $1', [
      userId,
    ]);
  assert.equal(pgPolicy.rowCount, 1);
  assert.equal(pgPolicy.rows[0].staged_escalation, true);

  // 4c. alerting-service write + idempotent duplicate + read + direct PostgreSQL verification
  const alertTrig = await jsonFetch(`${serviceUrls.alerting}/internal/v1/alerts/trigger`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-saferoam-internal-token': internalAuthSecret,
    },
    body: JSON.stringify({
      alertId: sosFirst.body.data.alertId,
      idempotencyKey: `smoke-alert-${runId}`,
      userId,
      userName: 'Priya Menon',
      sessionId,
      alertType: 'manual_sos',
      severity: 'critical',
      lastLat: 12.9352,
      lastLng: 77.6245,
    }),
  });
  assert.equal(alertTrig.status, 201, `alert trigger failed: ${JSON.stringify(alertTrig.body)}`);
  const { alertId } = alertTrig.body.data;
  assert.equal(alertId, sosFirst.body.data.alertId);

  const alertDup = await jsonFetch(`${serviceUrls.alerting}/internal/v1/alerts/trigger`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-saferoam-internal-token': internalAuthSecret,
    },
    body: JSON.stringify({
      alertId: sosFirst.body.data.alertId,
      idempotencyKey: `smoke-alert-${runId}`,
      userId,
      userName: 'Priya Menon',
      sessionId,
      alertType: 'manual_sos',
      severity: 'critical',
      lastLat: 12.9352,
      lastLng: 77.6245,
    }),
  });
  assert.equal(alertDup.status, 200);
  assert.equal(alertDup.body.data.deduplicated, true);
  assert.equal(alertDup.body.data.alertId, alertId);

  const dlqCheck = await jsonFetch(`${serviceUrls.alerting}/internal/v1/dlq`, {
    headers: { 'x-saferoam-internal-token': internalAuthSecret },
  });
  assert.equal(dlqCheck.status, 200);
  assert.deepEqual(dlqCheck.body.data, []);

  const alertsList = await jsonFetch(`${gwBase}/alerts`, { headers: gwHeaders(userId) });
  assert.equal(alertsList.status, 200);
  assert.equal(alertsList.body.data.length, 1);
  assert.equal(alertsList.body.data[0].id, alertId);
  assert.ok(Array.isArray(alertsList.body.data[0].deliveries));
  assert.equal(alertsList.body.data[0].deliveries.length, 1);
  assert.equal(alertsList.body.data[0].deliveries[0].contactName, 'Ananya');
  assert.equal(alertsList.body.data[0].deliveries[0].channel, 'sms');
  assert.equal(alertsList.body.data[0].deliveries[0].status, 'failed');
  assert.equal(alertsList.body.data[0].deliverySummary.overallStatus, 'failed');

  const deliveriesRes = await jsonFetch(`${gwBase}/alerts/${alertId}/deliveries`, {
    headers: gwHeaders(userId),
  });
  assert.equal(deliveriesRes.status, 200);
  assert.equal(deliveriesRes.body.data.deliveries.length, 1);
  const pgDeliveryId = deliveriesRes.body.data.deliveries[0].id;

  const receiptRes = await jsonFetch(`${serviceUrls.alerting}/internal/v1/alerts/deliveries/receipt`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-saferoam-internal-token': internalAuthSecret,
    },
    body: JSON.stringify({
      provider: 'twilio',
      deliveryId: pgDeliveryId,
      status: 'delivered',
    }),
  });
  assert.equal(receiptRes.status, 200);
  assert.equal(receiptRes.body.data.updated, true);

  const pgDeliveries = await serviceDbs
    .get('alerting')
    .query('SELECT id, contact_name, channel, status, attempts, delivered_at FROM alert_deliveries WHERE alert_id = $1', [
      alertId,
    ]);
  assert.equal(pgDeliveries.rowCount, 1);
  assert.equal(pgDeliveries.rows[0].contact_name, 'Ananya');
  assert.equal(pgDeliveries.rows[0].status, 'delivered');
  assert.equal(pgDeliveries.rows[0].attempts, 1);
  assert.ok(pgDeliveries.rows[0].delivered_at);

  const resolveRes = await jsonFetch(`${gwBase}/alerts/${alertId}/resolve`, {
    method: 'POST',
    headers: gwHeaders(userId),
  });
  assert.equal(resolveRes.status, 200);
  assert.equal(resolveRes.body.data.status, 'resolved');

  const pgAlerts = await serviceDbs
    .get('alerting')
    .query('SELECT id, status FROM alerts WHERE id = $1', [alertId]);
  assert.equal(pgAlerts.rowCount, 1);
  assert.equal(pgAlerts.rows[0].status, 'resolved');

  // 4d. community-service write + read + direct PostgreSQL verification (strict UUID voters)
  const zoneRes = await jsonFetch(`${gwBase}/zones`, {
    method: 'POST',
    headers: gwHeaders(userId),
    body: JSON.stringify({
      lat: 12.935,
      lng: 77.624,
      title: 'Dark pedestrian crossing',
      category: 'poor_lighting',
    }),
  });
  assert.equal(zoneRes.status, 201, `zone create failed: ${JSON.stringify(zoneRes.body)}`);
  const zoneId = zoneRes.body.data.id;

  const voterId = crypto.randomUUID();
  const voteRes = await jsonFetch(`${gwBase}/zones/${zoneId}/vote`, {
    method: 'POST',
    headers: gwHeaders(voterId),
  });
  assert.equal(voteRes.status, 200);
  assert.equal(voteRes.body.data.voteCount, 1);

  const zonesList = await jsonFetch(`${gwBase}/zones`, { headers: gwHeaders(userId) });
  assert.equal(zonesList.status, 200);
  assert.equal(zonesList.body.data.some((z) => z.id === zoneId), true);

  const pgZones = await serviceDbs
    .get('community')
    .query('SELECT id, vote_count FROM unsafe_zones WHERE id = $1', [zoneId]);
  assert.equal(pgZones.rowCount, 1);
  assert.equal(pgZones.rows[0].vote_count, 1);

  // 4e. evidence-service encrypted write + decrypted read + direct PostgreSQL verification
  const plaintextNote = `Auto plate KA-03-EQ-${runId}`;
  const evCreate = await jsonFetch(`${gwBase}/evidence`, {
    method: 'POST',
    headers: gwHeaders(userId),
    body: JSON.stringify({ type: 'text', title: 'Smoke Vault Note', content: plaintextNote }),
  });
  assert.equal(evCreate.status, 201, `evidence create failed: ${JSON.stringify(evCreate.body)}`);
  const evidenceId = evCreate.body.data.id;

  const evList = await jsonFetch(`${gwBase}/evidence`, { headers: gwHeaders(userId) });
  assert.equal(evList.status, 200);
  assert.equal(evList.body.data.length, 1);
  assert.equal(evList.body.data[0].content, plaintextNote);

  const pgEvidence = await serviceDbs
    .get('evidence')
    .query('SELECT id, encrypted_content FROM evidence_records WHERE id = $1', [evidenceId]);
  assert.equal(pgEvidence.rowCount, 1);
  assert.equal(JSON.stringify(pgEvidence.rows[0].encrypted_content).includes(plaintextNote), false);

  // Verify binary photo evidence metadata + SHA-256 persistence in PostgreSQL + authorized download
  const smokeJpeg = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]),
    Buffer.from(`smoke-photo-${runId}`),
    Buffer.from([0xff, 0xd9]),
  ]);
  const smokeSha = crypto.createHash('sha256').update(smokeJpeg).digest('hex');
  const smokeUpload = await jsonFetch(`${gwBase}/evidence/upload`, {
    method: 'POST',
    headers: { ...gwHeaders(userId), 'content-type': 'image/jpeg', 'x-file-name': 'smoke.jpg' },
    body: smokeJpeg,
  });
  assert.equal(smokeUpload.status, 201, `evidence upload failed: ${JSON.stringify(smokeUpload.body)}`);
  assert.equal(smokeUpload.body.data.sha256Checksum, smokeSha);

  const photoRec = await jsonFetch(`${gwBase}/evidence`, {
    method: 'POST',
    headers: gwHeaders(userId),
    body: JSON.stringify({
      type: 'photo',
      title: 'Smoke Photo',
      uploadToken: smokeUpload.body.data.uploadToken,
    }),
  });
  assert.equal(photoRec.status, 201);
  const pgPhoto = await serviceDbs
    .get('evidence')
    .query(
      'SELECT mime_type, file_size_bytes, sha256_checksum, object_key FROM evidence_records WHERE id = $1',
      [photoRec.body.data.id]
    );
  assert.equal(pgPhoto.rowCount, 1);
  assert.equal(pgPhoto.rows[0].mime_type, 'image/jpeg');
  assert.equal(Number(pgPhoto.rows[0].file_size_bytes), smokeJpeg.length);
  assert.equal(pgPhoto.rows[0].sha256_checksum, smokeSha);
  assert.ok(pgPhoto.rows[0].object_key);

  const dlGrant = await jsonFetch(`${gwBase}/evidence/${photoRec.body.data.id}/download-grant`, {
    method: 'POST',
    headers: gwHeaders(userId),
  });
  assert.equal(dlGrant.status, 200);
  const dlRes = await fetch(`http://127.0.0.1:${gwPort}${dlGrant.body.data.downloadUrl}`);
  assert.equal(dlRes.status, 200);
  const dlBytes = Buffer.from(await dlRes.arrayBuffer());
  assert.equal(Buffer.compare(dlBytes, smokeJpeg), 0);

  // 4f. operations-service internal audit + admin feature flags + webhook write/read
  const auditRes = await jsonFetch(`${serviceUrls.operations}/internal/v1/audit`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-saferoam-internal-token': internalAuthSecret,
    },
    body: JSON.stringify({
      actorId: userId,
      actorRole: 'user',
      action: 'smoke.postgres.verify',
      resourceType: 'session',
      resourceId: sessionId,
      outcome: 'success',
    }),
  });
  assert.equal(auditRes.status, 201, `audit record failed: ${JSON.stringify(auditRes.body)}`);

  const flagsRes = await jsonFetch(`${gwBase}/admin/feature-flags`, {
    headers: gwHeaders(userId, true),
  });
  assert.equal(flagsRes.status, 200);
  assert.ok(flagsRes.body.data.length >= 3);

  const hookRes = await jsonFetch(`${gwBase}/admin/webhooks`, {
    method: 'POST',
    headers: gwHeaders(userId, true),
    body: JSON.stringify({
      name: 'Smoke SOC Webhook',
      targetUrl: 'https://soc.partner.example.com/smoke-events',
    }),
  });
  assert.equal(hookRes.status, 201, `webhook create failed: ${JSON.stringify(hookRes.body)}`);

  const auditList = await jsonFetch(`${gwBase}/admin/audit-logs`, {
    headers: gwHeaders(userId, true),
  });
  assert.equal(auditList.status, 200);
  assert.equal(auditList.body.data.some((a) => a.action === 'smoke.postgres.verify'), true);

  const pgAudit = await serviceDbs
    .get('operations')
    .query('SELECT COUNT(*)::int AS cnt FROM audit_logs WHERE action = $1', ['smoke.postgres.verify']);
  assert.equal(pgAudit.rows[0].cnt, 1);

  const pgHooks = await serviceDbs
    .get('operations')
    .query('SELECT COUNT(*)::int AS cnt FROM admin_webhooks WHERE name = $1', ['Smoke SOC Webhook']);
  assert.equal(pgHooks.rows[0].cnt, 1);

  // Verify real PostgreSQL partial unique index + transactional stale-grant expiry on re-request
  const { PostgresOperationsRepository } = await import(
    '../../services/operations-service/dist/infrastructure/repositories.js'
  );
  const opsRepo = new PostgresOperationsRepository(serviceDbs.get('operations'));
  const targetAdminId = crypto.randomUUID();
  const approverId = crypto.randomUUID();
  const staleGrantId = crypto.randomUUID();
  const freshGrantId = crypto.randomUUID();
  await opsRepo.createAccessGrantWithEvent(
    {
      id: staleGrantId,
      requesterId: userId,
      targetAdminId,
      targetRole: 'auditor',
      durationHours: 1,
      reason: 'Expired smoke grant',
      status: 'approved',
      requestedAt: '2020-01-01T00:00:00.000Z',
      expiresAt: '2020-01-01T01:00:00.000Z',
      approvedBy: approverId,
      approvedAt: '2020-01-01T00:05:00.000Z',
      secondApprovedBy: null,
      secondApprovedAt: null,
      rejectedBy: null,
      rejectedAt: null,
      revokedBy: null,
      revokedAt: null,
      decisionNote: null,
      version: 1,
      updatedAt: '2020-01-01T00:05:00.000Z',
    },
    {
      id: crypto.randomUUID(),
      grantId: staleGrantId,
      event: 'requested',
      actorId: userId,
      actorRole: 'super_admin',
      recordedAt: '2020-01-01T00:00:00.000Z',
    }
  );
  await opsRepo.createAccessGrantWithEvent(
    {
      id: freshGrantId,
      requesterId: userId,
      targetAdminId,
      targetRole: 'auditor',
      durationHours: 4,
      reason: 'Renewed smoke grant',
      status: 'pending',
      requestedAt: new Date().toISOString(),
      expiresAt: '2099-01-01T00:00:00.000Z',
      approvedBy: null,
      approvedAt: null,
      secondApprovedBy: null,
      secondApprovedAt: null,
      rejectedBy: null,
      rejectedAt: null,
      revokedBy: null,
      revokedAt: null,
      decisionNote: null,
      version: 1,
      updatedAt: new Date().toISOString(),
    },
    {
      id: crypto.randomUUID(),
      grantId: freshGrantId,
      event: 'requested',
      actorId: userId,
      actorRole: 'super_admin',
      recordedAt: new Date().toISOString(),
    }
  );
  const expiredRow = await opsRepo.getAccessGrantById(staleGrantId);
  assert.equal(expiredRow?.status, 'expired');
  assert.equal(expiredRow?.version, 2);
  const expiredEvents = (await opsRepo.listAccessGrantEventsByGrantIds([staleGrantId])).get(staleGrantId) ?? [];
  assert.deepEqual(
    expiredEvents.map((e) => e.event),
    ['requested', 'expired']
  );
});
