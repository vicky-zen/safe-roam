import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  InMemoryOutbox,
  KAFKA_TOPICS,
  MigrationRunner,
  OutboxRelayWorker,
  PoisonEventError,
  TransientEventError,
  buildPostgresPoolConfig,
  computeMigrationChecksum,
  createPostgresExecutor,
  isExplicitTestMode,
  resolveAes256KeyBase64,
  resolveInternalServiceSecret,
  resolveRequiredSecret,
  toDeadLetterTopic,
} from '../packages/contracts/dist/index.js';
import {
  MfaSecretCipher,
  assertStrongPassword,
  derivePasswordHash,
  resolveMfaEncryptionKey,
  timingSafePasswordMatch,
} from '../services/identity-service/dist/domain/models.js';
import { IDENTITY_MIGRATIONS } from '../services/identity-service/dist/infrastructure/migrations.js';
import { PostgresIdentityRepository } from '../services/identity-service/dist/infrastructure/repositories.js';
import { CoordinateCipher } from '../services/journey-service/dist/domain/models.js';
import { AlertingApplicationService } from '../services/alerting-service/dist/application/alerting.service.js';
import { InMemoryAlertRepository } from '../services/alerting-service/dist/infrastructure/repositories.js';
import { VaultCipher } from '../services/evidence-service/dist/domain/models.js';
import { isSafeWebhookUrl } from '../services/operations-service/dist/domain/models.js';

function createFakeSqlExecutor() {
  const migrations = new Map();
  const executedSql = [];
  const executor = {
    executedSql,
    async query(sql, params = []) {
      const normalized = sql.trim();
      executedSql.push({ sql: normalized, params });
      if (normalized.startsWith('SELECT version, checksum FROM schema_migrations')) {
        return {
          rows: [...migrations.entries()].map(([version, checksum]) => ({ version, checksum })),
          rowCount: migrations.size,
        };
      }
      if (normalized.startsWith('INSERT INTO schema_migrations')) {
        migrations.set(params[0], params[2]);
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    async withTransaction(fn) {
      return fn(executor);
    },
    async ping() {
      return true;
    },
    async close() {},
  };
  return executor;
}

test('Unit: Password strength & timing-safe comparison', () => {
  assert.throws(() => assertStrongPassword('weak'), /at least 8 characters/);
  assert.throws(() => assertStrongPassword('alllowercase1'), /uppercase/);
  assert.throws(() => assertStrongPassword('NoNumbersHere'), /number/);
  assert.doesNotThrow(() => assertStrongPassword('SafeRoam2026!'));

  const salt = crypto.randomBytes(16).toString('hex');
  const hash = derivePasswordHash('SafeRoam2026!', salt).toString('hex');
  assert.equal(timingSafePasswordMatch('SafeRoam2026!', salt, hash), true);
  assert.equal(timingSafePasswordMatch('WrongPass2026!', salt, hash), false);
  assert.equal(timingSafePasswordMatch('SafeRoam2026!', salt, null), false);
});

test('Unit: CoordinateCipher & VaultCipher AES-256-GCM encryption and tamper detection', () => {
  const key = crypto.randomBytes(32);
  const coordCipher = new CoordinateCipher(key, 'test-v1');
  const encrypted = coordCipher.encrypt(12.9716, 77.5946);
  assert.equal(encrypted.keyId, 'test-v1');
  assert.deepEqual(coordCipher.decrypt(encrypted), { lat: 12.9716, lng: 77.5946 });

  // Tampering with ciphertext must fail authentication tag verification
  const tampered = { ...encrypted, ciphertext: Buffer.from('corrupted').toString('base64') };
  assert.throws(() => coordCipher.decrypt(tampered));

  const vaultCipher = new VaultCipher(key, 'vault-v1');
  const noteBlob = vaultCipher.encrypt('Vehicle plate KA-01-AB-1234 near MG Road');
  assert.equal(vaultCipher.decrypt(noteBlob), 'Vehicle plate KA-01-AB-1234 near MG Road');
});

test('Unit: Webhook URL validation blocks non-HTTPS, loopback, private, and cloud metadata hosts', () => {
  assert.equal(isSafeWebhookUrl('https://hooks.partner-dispatch.example.com/saferoam'), true);
  assert.equal(isSafeWebhookUrl('http://hooks.partner-dispatch.example.com/saferoam'), false);
  assert.equal(isSafeWebhookUrl('https://localhost:8443/hook'), false);
  assert.equal(isSafeWebhookUrl('https://127.0.0.1/hook'), false);
  assert.equal(isSafeWebhookUrl('https://169.254.169.254/latest/meta-data/'), false);
  assert.equal(isSafeWebhookUrl('https://10.0.0.5/internal'), false);
  assert.equal(isSafeWebhookUrl('https://172.16.4.2/internal'), false);
  assert.equal(isSafeWebhookUrl('https://192.168.1.10/internal'), false);
  assert.equal(isSafeWebhookUrl('https://service.saferoam.internal/hook'), false);
  assert.equal(isSafeWebhookUrl('not-a-url'), false);
});

test('Unit: MigrationRunner applies migrations idempotently and detects checksum drift', async () => {
  const db = createFakeSqlExecutor();
  const migrations = [
    { version: '002_second', name: 'Second', upSql: 'CREATE TABLE b (id INT);' },
    { version: '001_first', name: 'First', upSql: 'CREATE TABLE a (id INT);' },
  ];

  const runner = new MigrationRunner('test-service', db, migrations);
  const firstRun = await runner.run();
  assert.deepEqual(firstRun.applied, ['001_first', '002_second']);
  assert.deepEqual(firstRun.skipped, []);

  // Second run skips already applied migrations
  const secondRun = await runner.run();
  assert.deepEqual(secondRun.applied, []);
  assert.deepEqual(secondRun.skipped, ['001_first', '002_second']);

  // Modified SQL for an already applied version triggers drift protection
  const driftedRunner = new MigrationRunner('test-service', db, [
    { version: '001_first', name: 'First', upSql: 'CREATE TABLE a (id BIGINT);' },
  ]);
  await assert.rejects(() => driftedRunner.run(), /checksum drift/);
  assert.equal(computeMigrationChecksum('SELECT 1;').length, 64);
});

test('Unit: OutboxRelayWorker publishes pending records and dead-letters persistent failures', async () => {
  const outbox = new InMemoryOutbox();
  outbox.enqueue(
    'identity-service',
    KAFKA_TOPICS.IDENTITY_DURESS_DETECTED,
    'identity.duress_detected',
    'user',
    'u-1',
    { userId: 'u-1' },
    'duress:u-1:1'
  );
  outbox.enqueue(
    'alerting-service',
    KAFKA_TOPICS.ALERT_ESCALATED,
    'alert.escalated',
    'alert',
    'a-1',
    { alertId: 'a-1' },
    'alert:a-1:1'
  );

  const delivered = [];
  const worker = new OutboxRelayWorker(
    outbox,
    {
      async publish(topic, envelope) {
        if (topic === KAFKA_TOPICS.ALERT_ESCALATED) {
          throw new Error('Broker unavailable');
        }
        delivered.push({ topic, id: envelope.eventId });
      },
    },
    { maxAttempts: 2 }
  );

  const pass1 = await worker.flushOnce();
  assert.deepEqual(pass1, { published: 1, failed: 1 });
  assert.equal(delivered.length, 1);
  assert.equal(outbox.pendingCount(), 1);

  // Second failure hits maxAttempts=2 -> transitions to failed (dead-letter)
  const pass2 = await worker.flushOnce();
  assert.deepEqual(pass2, { published: 0, failed: 1 });
  assert.equal(outbox.pendingCount(), 0);
  const failedRec = outbox.all().find((r) => r.topic === KAFKA_TOPICS.ALERT_ESCALATED);
  assert.equal(failedRec?.status, 'failed');
});

test('Unit: buildPostgresPoolConfig validates pool limits, timeouts, and SSL policy', () => {
  const devCfg = buildPostgresPoolConfig(
    'postgresql://saferoam:pass@127.0.0.1:5432/saferoam_identity',
    { NODE_ENV: 'development' },
    { applicationName: 'identity-service' }
  );
  assert.equal(devCfg.application_name, 'identity-service');
  assert.equal(devCfg.max, 15);
  assert.equal(devCfg.min, 0);
  assert.equal(devCfg.maxUses, 7500);
  assert.equal(devCfg.connectionTimeoutMillis, 5000);
  assert.equal(devCfg.idleTimeoutMillis, 30000);
  assert.equal(devCfg.query_timeout, 10000);
  assert.equal(devCfg.statement_timeout, 10000);
  assert.equal(devCfg.idle_in_transaction_session_timeout, 15000);
  assert.equal(devCfg.ssl, false);

  // Production defaults to verified TLS unless explicitly disabled
  const prodCfg = buildPostgresPoolConfig(
    'postgresql://saferoam:pass@db.internal:5432/saferoam_identity',
    {
      NODE_ENV: 'production',
      DB_POOL_MAX: '25',
      DB_POOL_MIN: '5',
      DB_POOL_MAX_USES: '0',
      DB_CONNECT_TIMEOUT_MS: '3000',
      DB_IDLE_TIMEOUT_MS: '45000',
      DB_QUERY_TIMEOUT_MS: '8000',
      DB_STATEMENT_TIMEOUT_MS: '9000',
      DB_IDLE_IN_TX_TIMEOUT_MS: '12000',
    }
  );
  assert.equal(prodCfg.max, 25);
  assert.equal(prodCfg.min, 5);
  assert.equal('maxUses' in prodCfg, false);
  assert.equal(prodCfg.connectionTimeoutMillis, 3000);
  assert.equal(prodCfg.idleTimeoutMillis, 45000);
  assert.equal(prodCfg.query_timeout, 8000);
  assert.equal(prodCfg.statement_timeout, 9000);
  assert.equal(prodCfg.idle_in_transaction_session_timeout, 12000);
  assert.deepEqual(prodCfg.ssl, { rejectUnauthorized: true });

  // Custom CA bundle and sslmode stripping prevent pg-connection-string from overriding PoolConfig.ssl
  const pem = '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----';
  const caCfg = buildPostgresPoolConfig(
    'postgresql://saferoam:pass@db.internal:5432/saferoam?sslmode=require&options=-c%20search_path%3Dtest',
    {
      NODE_ENV: 'development',
      DB_SSL_CA_BASE64: Buffer.from(pem, 'utf8').toString('base64'),
      DB_SSL_REJECT_UNAUTHORIZED: 'false',
    }
  );
  assert.deepEqual(caCfg.ssl, { rejectUnauthorized: false, ca: pem });
  assert.equal(caCfg.connectionString?.includes('sslmode='), false);
  assert.equal(caCfg.connectionString?.includes('options='), true);

  // Explicit DB_SSL=false overrides NODE_ENV=production and URL sslmode=require
  const sslDisabled = buildPostgresPoolConfig(
    'postgresql://saferoam:pass@db.internal:5432/saferoam?sslmode=require',
    { NODE_ENV: 'production', DB_SSL: 'false' }
  );
  assert.equal(sslDisabled.ssl, false);
  assert.equal(sslDisabled.connectionString?.includes('sslmode='), false);

  // Validation errors on malformed URIs and out-of-range parameters
  assert.throws(() => buildPostgresPoolConfig('', {}), /DATABASE_URL is required/);
  assert.throws(() => buildPostgresPoolConfig('not-a-uri', {}), /valid PostgreSQL connection URI/);
  assert.throws(
    () => buildPostgresPoolConfig('http://127.0.0.1:5432/saferoam', {}),
    /postgres:\/\/ or postgresql:\/\//
  );
  assert.throws(
    () => buildPostgresPoolConfig('postgresql://u:p@127.0.0.1:5432/db', { DB_POOL_MAX: '0' }),
    /DB_POOL_MAX/
  );
  assert.throws(
    () =>
      buildPostgresPoolConfig('postgresql://u:p@127.0.0.1:5432/db', {
        DB_POOL_MAX: '4',
        DB_POOL_MIN: '5',
      }),
    /DB_POOL_MIN/
  );
  assert.throws(
    () => buildPostgresPoolConfig('postgresql://u:p@127.0.0.1:5432/db', { DB_SSL: 'maybe' }),
    /DB_SSL/
  );
});

test('Unit: createPostgresExecutor loads bundled pg driver and closes cleanly', async () => {
  const db = await createPostgresExecutor('postgresql://saferoam:pass@127.0.0.1:5432/saferoam?sslmode=disable', {
    applicationName: 'unit-test-pool',
    max: 2,
    min: 0,
  });
  assert.equal(typeof db.query, 'function');
  assert.equal(typeof db.withTransaction, 'function');
  assert.equal(typeof db.ping, 'function');
  await db.close();
});

test('Unit: MfaSecretCipher encrypts TOTP secrets at rest with AES-256-GCM and userId AAD binding', () => {
  const masterKey = crypto.randomBytes(32);
  const cipher = new MfaSecretCipher(masterKey, 'k2026');
  const secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
  const userId = '11111111-1111-4111-8111-111111111111';
  const otherUserId = '22222222-2222-4222-8222-222222222222';

  const enc1 = cipher.encrypt(secret, userId);
  const enc2 = cipher.encrypt(secret, userId);
  assert.equal(MfaSecretCipher.isEncryptedEnvelope(enc1), true);
  assert.equal(enc1.startsWith('enc:v1:k2026:'), true);
  assert.equal(enc1.includes(secret), false);
  assert.notEqual(enc1, enc2); // Random IV per encryption
  assert.equal(cipher.decrypt(enc1, userId), secret);

  // Moving encrypted blob to a different user row must fail AAD authentication
  assert.throws(() => cipher.decrypt(enc1, otherUserId));

  // Tampering with ciphertext must fail GCM authentication
  const parts = enc1.split(':');
  parts[5] = Buffer.from('corrupted-ciphertext').toString('base64');
  assert.throws(() => cipher.decrypt(parts.join(':'), userId));

  // Plaintext or malformed strings must never silently pass decrypt
  assert.throws(() => cipher.decrypt(secret, userId), /not a valid encrypted envelope/);

  // Key resolution validation
  assert.deepEqual(
    resolveMfaEncryptionKey(undefined, {
      NODE_ENV: 'production',
      DATA_ENCRYPTION_KEY_BASE64: masterKey.toString('base64'),
    }),
    masterKey
  );
  assert.throws(
    () => resolveMfaEncryptionKey(undefined, { NODE_ENV: 'production' }),
    /Missing required encryption key DATA_ENCRYPTION_KEY_BASE64/
  );
  assert.throws(
    () =>
      resolveMfaEncryptionKey(undefined, {
        NODE_ENV: 'development',
        DATA_ENCRYPTION_KEY_BASE64: Buffer.from('too-short').toString('base64'),
      }),
    /exactly 32 bytes/
  );
});

test('Unit: PostgresIdentityRepository aligns with migration 002 and enforces encrypted MFA & duress_salt', async () => {
  assert.deepEqual(
    IDENTITY_MIGRATIONS.map((m) => m.version),
    [
      '001_init_identity_schema',
      '002_add_role_mfa_and_duress_salt',
      '003_add_outbox_retry_and_dlq',
      '004_add_admin_roles_and_suspension',
      '005_add_session_revoked_before_and_mfa_step',
      '006_account_verification_sessions_prefs_deletion',
      '007_refresh_token_rotations',
    ]
  );

  const db = createFakeSqlExecutor();
  const repo = new PostgresIdentityRepository(db);
  const cipher = new MfaSecretCipher(crypto.randomBytes(32), 'test-k1');
  const userId = '33333333-3333-4333-8333-333333333333';
  const encryptedSecret = cipher.encrypt('JBSWY3DPEHPK3PXP', userId);

  await repo.createUser({
    id: userId,
    name: 'Admin User',
    email: 'admin@example.com',
    phone: '+919800000000',
    role: 'admin',
    salt: 'primary-salt',
    passwordHash: 'primary-hash',
    duressSalt: 'duress-salt-1',
    duressHash: 'duress-hash-1',
    mfaEnabled: false,
    mfaSecret: null,
    mfaRecoveryCodeHashes: [],
    fcmToken: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  const insertCall = db.executedSql.at(-1);
  assert.ok(insertCall.sql.includes('role'));
  assert.ok(insertCall.sql.includes('duress_salt'));
  assert.ok(insertCall.sql.includes('mfa_enabled'));
  assert.ok(insertCall.sql.includes('mfa_secret'));
  assert.ok(insertCall.sql.includes('mfa_recovery_hashes'));
  assert.equal(insertCall.params[4], 'admin');
  assert.equal(insertCall.params[7], 'duress-salt-1');

  // updateDuressPassword must persist duress_salt and reject missing salt when hash is non-null
  await assert.rejects(() => repo.updateDuressPassword(userId, 'new-duress-hash', null), /duressSalt is required/);
  await repo.updateDuressPassword(userId, 'new-duress-hash', 'new-duress-salt');
  assert.ok(db.executedSql.at(-1).sql.includes('duress_salt = $3'));
  assert.deepEqual(db.executedSql.at(-1).params, [userId, 'new-duress-hash', 'new-duress-salt']);

  await repo.updateDuressPassword(userId, null, null);
  assert.ok(db.executedSql.at(-1).sql.includes('duress_hash = NULL, duress_salt = NULL'));

  // updateUserPasswords preserves duress_salt on password rotation and clears it on reset
  await repo.updateUserPasswords(userId, 'rotated-salt', 'rotated-hash', undefined, 'preserved-duress-salt');
  assert.ok(db.executedSql.at(-1).sql.includes('COALESCE($4, duress_salt, salt)'));
  assert.equal(db.executedSql.at(-1).params[3], 'preserved-duress-salt');

  await repo.updateUserPasswords(userId, 'reset-salt', 'reset-hash', null, null);
  assert.ok(db.executedSql.at(-1).sql.includes('duress_hash = $4, duress_salt = $5'));
  assert.equal(db.executedSql.at(-1).params[3], null);
  assert.equal(db.executedSql.at(-1).params[4], null);

  // updateMfaConfig rejects plaintext secrets and accepts encrypted envelopes with ::jsonb
  await assert.rejects(
    () =>
      repo.updateMfaConfig(userId, {
        mfaEnabled: true,
        mfaSecret: 'JBSWY3DPEHPK3PXP',
        mfaRecoveryCodeHashes: [],
      }),
    /Refusing to persist unencrypted MFA secret/
  );
  await repo.updateMfaConfig(userId, {
    mfaEnabled: true,
    mfaSecret: encryptedSecret,
    mfaRecoveryCodeHashes: ['hash-1'],
  });
  assert.ok(db.executedSql.at(-1).sql.includes('mfa_recovery_hashes = $4::jsonb'));
  assert.equal(db.executedSql.at(-1).params[2], encryptedSecret);
});

test('Unit: Secret & AES-256 key resolvers fail fast on missing, short, placeholder, or badly encoded values and allow generated keys only in NODE_ENV=test', () => {
  const validKey = crypto.randomBytes(32);
  const validKeyB64 = validKey.toString('base64');
  const validSecret = 'a'.repeat(32);

  // Explicit test mode check
  assert.equal(isExplicitTestMode({ NODE_ENV: 'test' }), true);
  assert.equal(isExplicitTestMode({ NODE_ENV: 'development' }), false);
  assert.equal(isExplicitTestMode({ NODE_ENV: 'production' }), false);
  assert.equal(isExplicitTestMode({}), false);

  // Missing required secrets fail in unset, development, and production modes
  for (const env of [{}, { NODE_ENV: 'development' }, { NODE_ENV: 'production' }]) {
    assert.throws(
      () => resolveRequiredSecret('JWT_SIGNING_SECRET', { env }),
      /Missing required secret JWT_SIGNING_SECRET/
    );
    assert.throws(
      () => resolveInternalServiceSecret(undefined, env),
      /Missing required secret INTERNAL_SERVICE_TOKEN/
    );
    assert.throws(
      () => resolveAes256KeyBase64('DATA_ENCRYPTION_KEY_BASE64', { env }),
      /Missing required encryption key DATA_ENCRYPTION_KEY_BASE64/
    );
  }

  // Short, placeholder, and badly encoded secrets fail even when NODE_ENV=test
  assert.throws(
    () => resolveRequiredSecret('JWT_SIGNING_SECRET', { env: { NODE_ENV: 'test', JWT_SIGNING_SECRET: 'too-short' } }),
    /too short/
  );
  assert.throws(
    () =>
      resolveRequiredSecret('JWT_SIGNING_SECRET', {
        env: { NODE_ENV: 'test', JWT_SIGNING_SECRET: 'REPLACE_WITH_32_PLUS_CHAR_JWT_SECRET' },
      }),
    /placeholder/
  );
  assert.throws(
    () =>
      resolveAes256KeyBase64('DATA_ENCRYPTION_KEY_BASE64', {
        env: { NODE_ENV: 'test', DATA_ENCRYPTION_KEY_BASE64: 'REPLACE_WITH_32_BYTE_BASE64_KEY' },
      }),
    /placeholder/
  );
  assert.throws(
    () =>
      resolveAes256KeyBase64('DATA_ENCRYPTION_KEY_BASE64', {
        env: { NODE_ENV: 'test', DATA_ENCRYPTION_KEY_BASE64: '!!!not-valid-base64!!!' },
      }),
    /canonical base64/
  );
  assert.throws(
    () =>
      resolveAes256KeyBase64('DATA_ENCRYPTION_KEY_BASE64', {
        env: { NODE_ENV: 'test', DATA_ENCRYPTION_KEY_BASE64: crypto.randomBytes(16).toString('base64') },
      }),
    /exactly 32 bytes/
  );

  // Non-canonical trailing padding bits in base64 must be rejected
  const nonCanonicalB64 = `${validKeyB64.slice(0, -2)}B=`;
  assert.throws(
    () =>
      resolveAes256KeyBase64('DATA_ENCRYPTION_KEY_BASE64', {
        env: { NODE_ENV: 'development', DATA_ENCRYPTION_KEY_BASE64: nonCanonicalB64 },
      }),
    /invalid base64 encoding|canonical base64/
  );

  // Valid values succeed in production
  assert.equal(
    resolveRequiredSecret('JWT_SIGNING_SECRET', {
      env: { NODE_ENV: 'production', JWT_SIGNING_SECRET: validSecret },
    }),
    validSecret
  );
  assert.deepEqual(
    resolveAes256KeyBase64('DATA_ENCRYPTION_KEY_BASE64', {
      env: { NODE_ENV: 'production', DATA_ENCRYPTION_KEY_BASE64: validKeyB64 },
    }),
    validKey
  );

  // Generated keys are allowed ONLY in explicit NODE_ENV=test when unset
  const generatedSecret = resolveRequiredSecret('JWT_SIGNING_SECRET', { env: { NODE_ENV: 'test' } });
  assert.ok(generatedSecret.length >= 32);
  const generatedKey = resolveAes256KeyBase64('DATA_ENCRYPTION_KEY_BASE64', { env: { NODE_ENV: 'test' } });
  assert.equal(generatedKey.length, 32);

  // Cipher constructors also enforce 32-byte key length
  assert.throws(() => new CoordinateCipher(Buffer.alloc(16)), /32-byte AES-256 key/);
  assert.throws(() => new VaultCipher(Buffer.alloc(16)), /32-byte AES-256 key/);
});

test('Unit: Every misconfigured Node service refuses to start with a clear error message', () => {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const validToken = 'valid-internal-token-with-at-least-32-chars!';
  const validJwt = 'valid-jwt-signing-secret-at-least-32-chars!!';

  const runService = (relEntrypoint, extraEnv) => {
    const cleanEnv = {
      PATH: process.env.PATH ?? '',
      NODE_ENV: 'development',
      PORT: '0',
      ...extraEnv,
    };
    return spawnSync(process.execPath, [path.join(repoRoot, relEntrypoint)], {
      cwd: repoRoot,
      env: cleanEnv,
      encoding: 'utf8',
      timeout: 5_000,
    });
  };

  const cases = [
    {
      label: 'api-gateway missing JWT_SIGNING_SECRET',
      entry: 'services/api-gateway/dist/index.js',
      env: { INTERNAL_SERVICE_TOKEN: validToken },
      expectError: /Missing required secret JWT_SIGNING_SECRET/,
    },
    {
      label: 'api-gateway short JWT_SIGNING_SECRET',
      entry: 'services/api-gateway/dist/index.js',
      env: { JWT_SIGNING_SECRET: 'short', INTERNAL_SERVICE_TOKEN: validToken },
      expectError: /Secret JWT_SIGNING_SECRET is too short/,
    },
    {
      label: 'identity-service placeholder JWT_SIGNING_SECRET',
      entry: 'services/identity-service/dist/index.js',
      env: {
        JWT_SIGNING_SECRET: 'REPLACE_WITH_32_PLUS_CHAR_JWT_SECRET',
        INTERNAL_SERVICE_TOKEN: validToken,
        DATA_ENCRYPTION_KEY_BASE64: crypto.randomBytes(32).toString('base64'),
      },
      expectError: /placeholder/,
    },
    {
      label: 'identity-service missing DATA_ENCRYPTION_KEY_BASE64',
      entry: 'services/identity-service/dist/index.js',
      env: { JWT_SIGNING_SECRET: validJwt, INTERNAL_SERVICE_TOKEN: validToken },
      expectError: /Missing required encryption key DATA_ENCRYPTION_KEY_BASE64/,
    },
    {
      label: 'journey-service badly encoded DATA_ENCRYPTION_KEY_BASE64',
      entry: 'services/journey-service/dist/index.js',
      env: { DATA_ENCRYPTION_KEY_BASE64: 'not*valid*base64', INTERNAL_SERVICE_TOKEN: validToken },
      expectError: /canonical base64/,
    },
    {
      label: 'evidence-service undersized DATA_ENCRYPTION_KEY_BASE64',
      entry: 'services/evidence-service/dist/index.js',
      env: {
        DATA_ENCRYPTION_KEY_BASE64: crypto.randomBytes(16).toString('base64'),
        INTERNAL_SERVICE_TOKEN: validToken,
      },
      expectError: /must decode to exactly 32 bytes/,
    },
    {
      label: 'alerting-service missing INTERNAL_SERVICE_TOKEN',
      entry: 'services/alerting-service/dist/index.js',
      env: {},
      expectError: /Missing required secret INTERNAL_SERVICE_TOKEN/,
    },
    {
      label: 'community-service missing INTERNAL_SERVICE_TOKEN',
      entry: 'services/community-service/dist/index.js',
      env: {},
      expectError: /Missing required secret INTERNAL_SERVICE_TOKEN/,
    },
    {
      label: 'operations-service short INTERNAL_SERVICE_TOKEN',
      entry: 'services/operations-service/dist/index.js',
      env: { INTERNAL_SERVICE_TOKEN: 'tiny-secret' },
      expectError: /Secret INTERNAL_SERVICE_TOKEN is too short/,
    },
  ];

  for (const c of cases) {
    const res = runService(c.entry, c.env);
    assert.equal(
      res.status,
      1,
      `${c.label}: expected exit code 1, got ${res.status} (stderr: ${res.stderr})`
    );
    assert.match(
      res.stderr,
      c.expectError,
      `${c.label}: stderr did not match expected error message (got: ${res.stderr})`
    );
  }
});

test('Unit: OutboxRelayWorker enforces exponential backoff and invokes onDeadLetter on exhaustion', async () => {
  assert.equal(toDeadLetterTopic(KAFKA_TOPICS.ANOMALY_CREATED), 'anomaly.created.dlq');

  const outbox = new InMemoryOutbox();
  outbox.enqueue(
    'journey-service',
    KAFKA_TOPICS.ANOMALY_CREATED,
    'anomaly.created',
    'session',
    'sess-1',
    { anomalyId: crypto.randomUUID(), userId: 'u-1', alertType: 'manual_sos' },
    'sos:sess-1:1'
  );

  const deadLetters = [];
  const worker = new OutboxRelayWorker(
    outbox,
    {
      async publish() {
        throw new Error('Broker unreachable');
      },
    },
    {
      maxAttempts: 2,
      baseBackoffMs: 40,
      maxBackoffMs: 100,
      onDeadLetter: (rec, reason) => {
        deadLetters.push({ id: rec.id, attempts: rec.attempts, reason });
      },
    }
  );

  const pass1 = await worker.flushOnce();
  assert.deepEqual(pass1, { published: 0, failed: 1 });
  assert.equal(outbox.listPending().length, 0, 'record should wait for backoff window before retry');

  // Immediate flush during backoff must not re-attempt
  const duringBackoff = await worker.flushOnce();
  assert.deepEqual(duringBackoff, { published: 0, failed: 0 });

  await new Promise((r) => setTimeout(r, 55));
  const pass2 = await worker.flushOnce();
  assert.deepEqual(pass2, { published: 0, failed: 1 });
  assert.equal(outbox.failedCount(), 1);
  assert.equal(deadLetters.length, 1);
  assert.equal(deadLetters[0].attempts, 2);
  assert.equal(deadLetters[0].reason, 'Broker unreachable');
  assert.equal(worker.getStats().deadLetteredTotal, 1);
});

test('Unit: AlertingApplicationService.handleAnomalyCreatedEvent classifies poison vs transient errors and is idempotent', async () => {
  const repo = new InMemoryAlertRepository();
  const outbox = new InMemoryOutbox();
  const service = new AlertingApplicationService(repo, outbox);

  // Poison: wrong eventType
  await assert.rejects(
    () =>
      service.handleAnomalyCreatedEvent({
        eventId: crypto.randomUUID(),
        eventType: 'journey.started',
        schemaVersion: '1.0',
        sourceService: 'journey-service',
        occurredAt: new Date().toISOString(),
        idempotencyKey: 'bad-type',
        partitionKey: 's1',
        payload: {},
      }),
    PoisonEventError
  );

  // Poison: invalid UUID anomalyId
  await assert.rejects(
    () =>
      service.handleAnomalyCreatedEvent({
        eventId: crypto.randomUUID(),
        eventType: 'anomaly.created',
        schemaVersion: '1.0',
        sourceService: 'journey-service',
        occurredAt: new Date().toISOString(),
        idempotencyKey: 'bad-uuid',
        partitionKey: 's1',
        payload: { anomalyId: 'not-a-uuid', userId: 'u-1', alertType: 'manual_sos' },
      }),
    PoisonEventError
  );

  // Valid event creates alert with matching anomalyId and deduplicates on replay
  const expectedAlertId = crypto.randomUUID();
  const validEnvelope = {
    eventId: crypto.randomUUID(),
    eventType: 'anomaly.created',
    schemaVersion: '1.0',
    sourceService: 'journey-service',
    occurredAt: new Date().toISOString(),
    idempotencyKey: 'sos:valid:1',
    partitionKey: 's1',
    payload: {
      anomalyId: expectedAlertId,
      sessionId: 'sess-1',
      userId: 'user-1',
      alertType: 'manual_sos',
      severity: 'critical',
      lastLat: 12.97,
      lastLng: 77.59,
    },
  };

  const first = await service.handleAnomalyCreatedEvent(validEnvelope);
  assert.deepEqual(first, { alertId: expectedAlertId, deduplicated: false });

  const replay = await service.handleAnomalyCreatedEvent(validEnvelope);
  assert.deepEqual(replay, { alertId: expectedAlertId, deduplicated: true });
  assert.equal((await repo.listByUser('user-1')).length, 1);

  // Transient: DB failure throws TransientEventError (so offset stays uncommitted)
  const brokenService = new AlertingApplicationService(
    {
      ...repo,
      findByIdempotencyKey: async () => {
        throw new Error('ECONNRESET');
      },
      createIdempotent: async () => {
        throw new Error('ECONNRESET');
      },
    },
    outbox
  );
  await assert.rejects(
    () => brokenService.handleAnomalyCreatedEvent({ ...validEnvelope, idempotencyKey: 'sos:transient:1' }),
    TransientEventError
  );
});




