import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';

import {
  InMemoryOutbox,
  KAFKA_TOPICS,
  MigrationRunner,
  OutboxRelayWorker,
  computeMigrationChecksum,
} from '../packages/contracts/dist/index.js';
import {
  assertStrongPassword,
  derivePasswordHash,
  timingSafePasswordMatch,
} from '../services/identity-service/dist/domain/models.js';
import { CoordinateCipher } from '../services/journey-service/dist/domain/models.js';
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
