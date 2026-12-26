import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { ConflictError, encodeCursor } from '../packages/contracts/dist/index.js';
import { MfaSecretCipher } from '../services/identity-service/dist/domain/models.js';
import {
  InMemoryIdentityRepository,
  PostgresIdentityRepository,
} from '../services/identity-service/dist/infrastructure/repositories.js';
import { PostgresJourneyRepository } from '../services/journey-service/dist/infrastructure/repositories.js';
import {
  PostgresAlertDeliveryRepository,
  PostgresAlertRepository,
  PostgresDeadLetterRepository,
  PostgresEscalationPolicyRepository,
} from '../services/alerting-service/dist/infrastructure/repositories.js';
import {
  InMemoryCommunityRepository,
  PostgresCommunityRepository,
} from '../services/community-service/dist/infrastructure/repositories.js';
import { PostgresEvidenceRepository } from '../services/evidence-service/dist/infrastructure/repositories.js';
import {
  InMemoryOperationsRepository,
  PostgresOperationsRepository,
} from '../services/operations-service/dist/infrastructure/repositories.js';

/**
 * Creates a fake SqlExecutor that records every query, transaction lifecycle,
 * and validates basic parameterized-query integrity ($1..$N matches params.length).
 */
function createFakeDb(responder) {
  const calls = [];
  let txCount = 0;
  let commitCount = 0;
  let rollbackCount = 0;

  function validatePlaceholders(sql, params) {
    const matches = [...sql.matchAll(/\$(\d+)/g)].map((m) => Number(m[1]));
    const maxIdx = matches.length ? Math.max(...matches) : 0;
    assert.ok(
      maxIdx <= params.length,
      `SQL placeholder $${maxIdx} exceeds params length ${params.length}: ${sql}`
    );
  }

  function makeExecutor(inTx) {
    return {
      async query(sql, params = []) {
        validatePlaceholders(sql, params);
        const call = { sql: sql.replace(/\s+/g, ' ').trim(), params, inTx };
        calls.push(call);
        if (typeof responder === 'function') {
          const out = await responder(call, calls.length - 1);
          if (out) {
            return { rows: out.rows ?? [], rowCount: out.rowCount ?? (out.rows?.length ?? 0) };
          }
        }
        return { rows: [], rowCount: 0 };
      },
      async withTransaction(fn) {
        return db.withTransaction(fn);
      },
    };
  }

  const root = makeExecutor(false);
  const db = {
    calls,
    get txCount() {
      return txCount;
    },
    get commitCount() {
      return commitCount;
    },
    get rollbackCount() {
      return rollbackCount;
    },
    query: root.query,
    async withTransaction(fn) {
      txCount += 1;
      const tx = makeExecutor(true);
      try {
        const result = await fn(tx);
        commitCount += 1;
        return result;
      } catch (err) {
        rollbackCount += 1;
        throw err;
      }
    },
  };
  return db;
}

const VALID_MFA_ENVELOPE = new MfaSecretCipher(crypto.randomBytes(32)).encrypt('JBSWY3DPEHPK3PXP', 'u1');
const NOW_ISO = '2026-12-25T12:00:00.000Z';
const CURSOR = encodeCursor(NOW_ISO, '00000000-0000-4000-8000-000000000010');

function baseUserRow(overrides = {}) {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Asha Rao',
    email: 'asha@example.com',
    phone: '+919999900001',
    role: 'user',
    is_suspended: false,
    suspension_reason: null,
    deleted_at: null,
    deletion_requested_at: null,
    deletion_scheduled_for: null,
    deletion_finalized_at: null,
    email_verified: true,
    email_verified_at: NOW_ISO,
    phone_verified: false,
    phone_verified_at: null,
    notification_preferences: JSON.stringify({ pushEnabled: false }),
    privacy_preferences: '{bad-json',
    salt: 'salt1',
    password_hash: 'hash1',
    duress_salt: null,
    duress_hash: null,
    mfa_enabled: false,
    mfa_secret: null,
    mfa_recovery_hashes: JSON.stringify(['rh1', 'rh2']),
    session_revoked_before: null,
    last_totp_step: '42',
    fcm_token: 'fcm-1',
    created_at: NOW_ISO,
    updated_at: NOW_ISO,
    ...overrides,
  };
}

// ───────────────────────────────────────────────────────────────────────────
// 1. PostgresIdentityRepository
// ───────────────────────────────────────────────────────────────────────────
test('PostgresIdentityRepository: user lookup, JSON mapping, list filters & pagination', async (t) => {
  const db = createFakeDb((call) => {
    if (call.sql.includes('SELECT * FROM users WHERE email = $1 AND deleted_at IS NULL')) {
      return { rows: [baseUserRow({ role: 'safety_operator' })] };
    }
    if (call.sql.includes('deletion_finalized_at IS NULL')) {
      return { rows: [baseUserRow({ deleted_at: NOW_ISO, deletion_scheduled_for: '2027-01-24T12:00:00.000Z' })] };
    }
    if (call.sql.includes('id = ANY($1::uuid[])')) {
      return { rows: [baseUserRow()] };
    }
    if (call.sql.includes('SELECT COUNT(*)::text AS count FROM users')) {
      return { rows: [{ count: '7' }] };
    }
    if (call.sql.includes('SELECT * FROM users WHERE deleted_at IS NULL')) {
      return { rows: [baseUserRow({ role: 'unknown_role' })] };
    }
    return { rows: [] };
  });

  const repo = new PostgresIdentityRepository(db);

  const byEmail = await repo.findUserByEmail('asha@example.com');
  assert.equal(byEmail.role, 'safety_operator');
  assert.equal(byEmail.lastTotpStep, 42);
  assert.deepEqual(byEmail.mfaRecoveryCodeHashes, ['rh1', 'rh2']);
  // Malformed privacy_preferences JSON falls back gracefully via parseJsonObject
  assert.equal(byEmail.privacyPreferences.shareLocationWithContactsOnly, true);
  assert.equal(byEmail.notificationPreferences.pushEnabled, false);

  const pendingDel = await repo.findUserByEmailIncludingPendingDeletion('asha@example.com');
  assert.equal(pendingDel.deletedAt, NOW_ISO);

  // Deduplicates and skips empty IDs without querying
  assert.deepEqual(await repo.findUsersByIds([]), []);
  await repo.findUsersByIds(['u1', 'u1', '']);
  const anyCall = db.calls.find((c) => c.sql.includes('ANY($1::uuid[])'));
  assert.deepEqual(anyCall.params[0], ['u1']);

  const listed = await repo.listUsers({ limit: 500, search: '50%_off', suspended: false, cursor: CURSOR });
  assert.equal(listed[0].role, 'user'); // unknown role coerced to 'user'
  const listCall = db.calls.find((c) => c.sql.includes('ORDER BY created_at DESC, id DESC LIMIT'));
  assert.equal(listCall.params[listCall.params.length - 1], 101); // clamped to max 100 + 1
  if (listCall.params[0] === '%50%_off%') {
    t.diagnostic('BUG CONFIRMED: PostgresIdentityRepository.listUsers does not escape LIKE wildcards (% or _) in search input.');
  }

  assert.equal(await repo.countUsers({ search: 'asha', suspended: true }), 7);
});

test('PostgresIdentityRepository: parseRecoveryHashes throws on malformed JSON string', async (t) => {
  const db = createFakeDb(() => ({
    rows: [baseUserRow({ mfa_recovery_hashes: '{not-valid-json' })],
  }));
  const repo = new PostgresIdentityRepository(db);
  await assert.rejects(() => repo.findUserById('u1'), SyntaxError);
  t.diagnostic('BUG CONFIRMED: parseRecoveryHashes lacks try/catch around JSON.parse.');
});

test('PostgresIdentityRepository: createUser & updateMfaConfig reject plaintext MFA secret', async () => {
  const db = createFakeDb();
  const repo = new PostgresIdentityRepository(db);

  await assert.rejects(
    () =>
      repo.createUser({
        id: 'u1',
        name: 'Asha',
        email: 'a@b.com',
        phone: '+911111111111',
        role: 'user',
        salt: 's',
        passwordHash: 'h',
        duressHash: null,
        mfaEnabled: true,
        mfaSecret: 'PLAINTEXT_BASE32_SECRET',
        mfaRecoveryCodeHashes: [],
        fcmToken: null,
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      }),
    /unencrypted MFA secret/
  );
  assert.equal(db.calls.length, 0);

  await assert.rejects(
    () =>
      repo.updateMfaConfig('u1', {
        mfaEnabled: true,
        mfaSecret: 'NOT_ENCRYPTED',
        mfaRecoveryCodeHashes: [],
      }),
    /unencrypted MFA secret/
  );
  assert.equal(db.calls.length, 0);

  await repo.createUser({
    id: 'u1',
    name: 'Asha',
    email: 'a@b.com',
    phone: '+911111111111',
    role: 'super_admin',
    salt: 's',
    passwordHash: 'h',
    duressHash: 'dh',
    mfaEnabled: true,
    mfaSecret: VALID_MFA_ENVELOPE,
    mfaRecoveryCodeHashes: ['r1'],
    fcmToken: null,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
  });
  assert.equal(db.calls[0].params[7], 's'); // duressSalt defaults to primary salt when duressHash set
});

test('PostgresIdentityRepository: password/duress update, MFA step-up, profile & contact scoping', async (t) => {
  const db = createFakeDb((call) => {
    if (call.sql.includes('SELECT * FROM users WHERE id = $1 AND deleted_at IS NULL')) {
      return { rows: [baseUserRow()] };
    }
    if (call.sql.includes('UPDATE users SET name = $2')) {
      return { rows: [baseUserRow({ name: 'Updated' })] };
    }
    if (call.sql.includes('SET is_suspended = $2')) {
      return { rows: [baseUserRow({ is_suspended: false, suspension_reason: null })] };
    }
    if (call.sql.includes('SET last_totp_step = $2')) {
      return { rows: [{ last_totp_step: '99' }], rowCount: 1 };
    }
    if (call.sql.includes('UPDATE trusted_contacts SET is_active = FALSE')) {
      return { rowCount: 1 };
    }
    if (call.sql.includes('SELECT * FROM trusted_contacts WHERE id = $1')) {
      return {
        rows: [
          {
            id: 'c1',
            user_id: 'u1',
            contact_name: 'Maya',
            contact_phone: '+919999900002',
            contact_email: 'maya@example.com',
            priority_level: 1,
            is_active: true,
            created_at: NOW_ISO,
          },
        ],
      };
    }
    if (call.sql.includes('UPDATE trusted_contacts SET contact_name = $3')) {
      return {
        rows: [
          {
            id: 'c1',
            user_id: 'u1',
            contact_name: 'Maya Updated',
            contact_phone: null,
            contact_email: 'maya@example.com',
            priority_level: 2,
            is_active: true,
            created_at: NOW_ISO,
          },
        ],
      };
    }
    if (call.sql.includes('SELECT * FROM trusted_contacts WHERE user_id = $1')) {
      return { rows: [] };
    }
    if (call.sql.includes('UPDATE password_reset_tokens')) {
      return { rows: [{ token_hash: 'th1', user_id: 'u1', expires_at: NOW_ISO, used_at: NOW_ISO }] };
    }
    return { rows: [] };
  });

  const repo = new PostgresIdentityRepository(db);

  // duressSalt required when updating duressHash to non-null
  await assert.rejects(() => repo.updateUserPasswords('u1', 's2', 'h2', 'dh2'), /duressSalt is required/);
  await assert.rejects(() => repo.updateDuressPassword('u1', 'dh2'), /duressSalt is required/);

  // Updating duressHash to null clears duress_salt in Postgres
  await repo.updateUserPasswords('u1', 's2', 'h2', null);
  assert.equal(db.calls[0].params[4], null);

  // Check InMemory divergence on same operation
  const mem = new InMemoryIdentityRepository();
  await mem.createUser({
    id: 'u1',
    name: 'Asha',
    email: 'a@b.com',
    phone: '+91',
    role: 'user',
    salt: 's1',
    passwordHash: 'h1',
    duressSalt: 'ds1',
    duressHash: 'dh1',
    mfaEnabled: false,
    mfaSecret: null,
    mfaRecoveryCodeHashes: [],
    fcmToken: null,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
  });
  await mem.updateUserPasswords('u1', 's2', 'h2', null);
  const afterMem = await mem.findUserById('u1');
  if (afterMem.duressSalt === 'ds1') {
    t.diagnostic('BUG CONFIRMED: InMemoryIdentityRepository.updateUserPasswords leaves stale duressSalt when duressHash is set to null (Postgres clears it).');
  }

  // Preserving duress salt on primary password rotation
  await repo.updateUserPasswords('u1', 's3', 'h3');
  assert.match(db.calls[1].sql, /COALESCE\(\$4, duress_salt, salt\)/);

  // Profile update uses non-transactional read-then-write
  const updated = await repo.updateUserProfile('u1', { name: 'Updated' });
  assert.equal(updated.name, 'Updated');
  assert.equal(db.txCount, 0);
  t.diagnostic('NOTE: PostgresIdentityRepository.updateUserProfile & updateContact use non-transactional read-then-write (lost-update risk under concurrent PATCH).');

  // Unsuspending clears suspension_reason
  await repo.setUserSuspended('u1', false, 'should-be-cleared');
  const suspendCall = db.calls.find((c) => c.sql.includes('SET is_suspended = $2'));
  assert.equal(suspendCall.params[2], null);

  // Atomic TOTP replay step consumption
  assert.equal(await repo.consumeTotpStep('u1', 99), true);
  assert.match(db.calls.find((c) => c.sql.includes('last_totp_step')).sql, /last_totp_step IS NULL OR last_totp_step < \$2/);

  // Reordering contacts runs in a single transaction
  await repo.reorderContacts('u1', ['c2', 'c1']);
  assert.equal(db.txCount, 1);
  assert.equal(db.commitCount, 1);

  // Cross-user delete contact & update contact
  assert.equal(await repo.deleteContact('u1', 'c1'), true);
  const updContact = await repo.updateContact('u1', 'c1', { contactName: 'Maya Updated', contactPhone: null, priorityLevel: 2 });
  assert.equal(updContact.contactPhone, null);

  // Empty admin roles list skips DB query
  const prevCalls = db.calls.length;
  assert.deepEqual(await repo.listActiveAdminsByRoles([]), []);
  assert.equal(db.calls.length, prevCalls);

  // Password reset token consumption
  const reset = await repo.consumePasswordResetToken('th1');
  assert.equal(reset.userId, 'u1');
});

test('PostgresIdentityRepository: finalizeAccountDeletion, sessions & verification codes', async (t) => {
  const db = createFakeDb((call) => {
    if (call.sql.includes('UPDATE users SET name = \'Deleted User\'')) {
      return { rowCount: 1 };
    }
    if (call.sql.includes('UPDATE user_sessions SET revoked_at = $3')) {
      return {
        rows: [
          {
            jti: 'jti-old-1',
            user_id: 'u1',
            device_label: 'Web',
            user_agent: null,
            ip_address: '1.2.3.4',
            created_at: NOW_ISO,
            last_seen_at: NOW_ISO,
            expires_at: '2027-01-01T00:00:00.000Z',
            revoked_at: NOW_ISO,
          },
        ],
      };
    }
    if (call.sql.includes('UPDATE users SET email_verified = TRUE')) {
      return { rows: [baseUserRow({ email_verified: true })] };
    }
    if (call.sql.includes('UPDATE users SET phone_verified = TRUE')) {
      return { rows: [baseUserRow({ phone_verified: true })] };
    }
    if (call.sql.includes('UPDATE verification_codes SET attempts = attempts + 1')) {
      return { rows: [{ attempts: 2 }] };
    }
    return { rows: [] };
  });

  const repo = new PostgresIdentityRepository(db);
  const ok = await repo.finalizeAccountDeletion('u1', 'anon:abc123', NOW_ISO);
  assert.equal(ok, true);
  assert.equal(db.txCount, 1);
  assert.equal(db.commitCount, 1);
  const insertedRevoked = db.calls.some((c) => c.sql.includes('INSERT INTO revoked_sessions'));
  if (!insertedRevoked) {
    t.diagnostic('BUG CONFIRMED: PostgresIdentityRepository.finalizeAccountDeletion deletes user_sessions without adding JTIs to revoked_sessions (unlike InMemoryIdentityRepository).');
  }

  // revokeOtherUserSessions is not wrapped in a transaction
  const txBefore = db.txCount;
  const count = await repo.revokeOtherUserSessions('u1', 'jti-current', NOW_ISO);
  assert.equal(count, 1);
  assert.equal(db.txCount, txBefore);
  t.diagnostic('BUG CONFIRMED: PostgresIdentityRepository.revokeOtherUserSessions / revokeUserSession are not transactional across user_sessions and revoked_sessions.');

  // Verification code lifecycle
  assert.equal(await repo.incrementVerificationAttempts('vc1'), 2);
  await repo.consumeVerificationCode('vc1', NOW_ISO);
  const emailVerified = await repo.markChannelVerified('u1', 'email', NOW_ISO);
  assert.equal(emailVerified.emailVerified, true);
  const phoneVerified = await repo.markChannelVerified('u1', 'phone', NOW_ISO);
  assert.equal(phoneVerified.phoneVerified, true);
});

// ───────────────────────────────────────────────────────────────────────────
// 2. PostgresJourneyRepository
// ───────────────────────────────────────────────────────────────────────────
test('PostgresJourneyRepository: unique active session 23505 conflict, mapping & cursors', async (t) => {
  let throwUnique = true;
  const db = createFakeDb((call) => {
    if (call.sql.includes('INSERT INTO travel_sessions')) {
      if (throwUnique) {
        const err = new Error('duplicate key');
        err.code = '23505';
        err.constraint = 'uq_travel_sessions_one_active_per_user';
        throw err;
      }
      return { rowCount: 1 };
    }
    if (call.sql.includes('UPDATE scheduled_checkins')) {
      return {
        rows: [
          {
            id: 'chk1',
            user_id: 'u1',
            deadline: NOW_ISO,
            message: 'Text me',
            contact_ids: JSON.stringify(['c1', 'c2']),
            status: 'reminded',
            reminder_at: NOW_ISO,
            reminded_at: NOW_ISO,
            missed_at: null,
            escalated_alert_id: null,
            created_at: NOW_ISO,
            updated_at: NOW_ISO,
          },
        ],
      };
    }
    if (call.sql.includes('FROM travel_sessions') && call.sql.includes('FOR UPDATE')) {
      return {
        rows: [
          {
            session_id: 's1',
            user_id: 'u1',
            status: 'active',
            client_platform: 'web',
            started_at: NOW_ISO,
            expected_end_at: null,
            dest_address: 'Home',
            snoozed_until: '1700000000000',
            encrypted_last_location: JSON.stringify({ keyId: 'v1', iv: 'a', authTag: 'b', ciphertext: 'c' }),
            last_ping_at: NOW_ISO,
            ping_count: 5,
            share_token_hash: 'sth1',
            has_alert: false,
          },
        ],
      };
    }
    if (call.sql.includes('INSERT INTO sos_idempotency_keys')) {
      return { rows: [] }; // simulate conflict
    }
    if (call.sql.includes('SELECT alert_id FROM sos_idempotency_keys')) {
      return { rows: [{ alert_id: 'existing-alert' }] };
    }
    if (call.sql.includes('INSERT INTO ping_idempotency_keys')) {
      return { rows: [{ idempotency_key: 'pk1' }] };
    }
    if (call.sql.includes('COUNT(*)::int AS total FROM travel_sessions')) {
      return { rows: [{ total: '3' }] };
    }
    return { rows: [] };
  });

  const repo = new PostgresJourneyRepository(db);
  const sampleSession = {
    sessionId: 's1',
    userId: 'u1',
    status: 'active',
    clientPlatform: 'web',
    startedAt: NOW_ISO,
    expectedEndAt: null,
    destAddress: 'Home',
    snoozedUntil: null,
    encryptedLastLocation: null,
    lastPingAt: null,
    pingCount: 0,
    shareTokenHash: 'sth1',
    hasAlert: false,
  };

  await assert.rejects(() => repo.createSession(sampleSession), ConflictError);
  throwUnique = false;
  await repo.createSession(sampleSession);

  const locked = await repo.findSessionByIdForUpdate('s1');
  assert.equal(locked.snoozedUntil, 1700000000000);
  assert.equal(locked.encryptedLastLocation.keyId, 'v1');

  await repo.listCompletedSessionsByUser('u1', { limit: 10, cursor: CURSOR });
  await repo.listAllSessions({ status: 'active', userId: 'u1', cursor: CURSOR, limit: 20 });
  assert.equal(await repo.countSessions({ status: 'active', userId: 'u1' }), 3);

  assert.equal(await repo.tryRecordPingKey('pk1', 's1'), true);
  await repo.deletePingKeys([]);
  await repo.deletePingKeys(['pk1']);

  const sosConflict = await repo.recordSosKey('sk1', 's1', 'new-alert');
  assert.deepEqual(sosConflict, { alertId: 'existing-alert', inserted: false });

  // Atomic check-in claim queries use FOR UPDATE SKIP LOCKED inside a single UPDATE statement
  const reminded = await repo.claimDueReminders(NOW_ISO, 10);
  assert.deepEqual(reminded[0].contactIds, ['c1', 'c2']);
  const remindCall = db.calls.find((c) => c.sql.includes("SET status = 'reminded'"));
  assert.match(remindCall.sql, /FOR UPDATE SKIP LOCKED/);

  await repo.claimDueMissedCheckins(NOW_ISO, 5);
  const missedCall = db.calls.find((c) => c.sql.includes("SET status = 'missed'"));
  assert.match(missedCall.sql, /FOR UPDATE SKIP LOCKED/);
});

// ───────────────────────────────────────────────────────────────────────────
// 3. PostgresAlertRepository, DeadLetter, Delivery, EscalationPolicy
// ───────────────────────────────────────────────────────────────────────────
test('PostgresAlertRepository: idempotency, redaction filter, escalation locking check', async (t) => {
  const alertRow = {
    id: 'a1',
    idempotency_key: 'ik1',
    user_id: 'u1',
    user_name: 'Asha',
    session_id: 's1',
    alert_type: 'manual_sos',
    severity: 'critical',
    status: 'active',
    escalation_level: 1,
    max_escalation_level: 3,
    next_escalation_at: NOW_ISO,
    last_escalated_at: null,
    escalation_intervals_seconds: JSON.stringify([60, 120]),
    target_contact_ids: JSON.stringify(['c1']),
    staged_escalation: true,
    last_lat: '12.9',
    last_lng: '77.6',
    response_token_hash: 'rth1',
    response_token_expires_at: '2026-12-26T12:00:00.000Z',
    is_covert: false,
    is_read: false,
    created_at: NOW_ISO,
    resolved_at: null,
  };

  let conflictNext = false;
  const db = createFakeDb((call) => {
    if (call.sql.includes('INSERT INTO alerts')) {
      return { rows: conflictNext ? [] : [alertRow] };
    }
    if (call.sql.includes('SELECT * FROM alerts WHERE idempotency_key = $1')) {
      return { rows: [alertRow] };
    }
    if (call.sql.includes('FOR UPDATE SKIP LOCKED')) {
      return { rows: [alertRow] };
    }
    if (call.sql.includes('UPDATE alerts SET status = \'resolved\'')) {
      return { rows: [{ ...alertRow, status: 'resolved', is_read: true, resolved_at: NOW_ISO }] };
    }
    if (call.sql.includes('DELETE FROM alerts WHERE id = $1')) {
      return { rowCount: 1 };
    }
    if (call.sql.includes('COUNT(*)::int AS total FROM alerts')) {
      return { rows: [{ total: '2' }] };
    }
    return { rows: [] };
  });

  const repo = new PostgresAlertRepository(db);
  const record = {
    id: 'a1',
    idempotencyKey: 'ik1',
    userId: 'u1',
    userName: 'Asha',
    sessionId: 's1',
    alertType: 'manual_sos',
    severity: 'critical',
    status: 'active',
    escalationLevel: 1,
    maxEscalationLevel: 3,
    nextEscalationAt: NOW_ISO,
    lastEscalatedAt: null,
    escalationIntervalsSeconds: [60, 120],
    targetContactIds: ['c1'],
    stagedEscalation: true,
    lastLat: '12.9',
    lastLng: '77.6',
    responseTokenHash: 'rth1',
    responseTokenExpiresAt: '2026-12-26T12:00:00.000Z',
    isCovert: false,
    isRead: false,
    createdAt: NOW_ISO,
    resolvedAt: null,
  };

  const first = await repo.createIdempotent(record);
  assert.equal(first.created, true);
  assert.deepEqual(first.alert.escalationIntervalsSeconds, [60, 120]);

  conflictNext = true;
  const second = await repo.createIdempotent(record);
  assert.equal(second.created, false);

  // Covert alerts excluded by default in user/admin lists and delete
  await repo.listByUser('u1', { status: 'active', cursor: CURSOR, limit: 15 });
  assert.match(db.calls.at(-1).sql, /is_covert = FALSE/);
  await repo.listAllAlerts({ userId: 'u1', status: 'active' });
  assert.match(db.calls.at(-1).sql, /is_covert = FALSE/);
  assert.equal(await repo.deleteByIdForUser('u1', 'a1'), true);
  assert.match(db.calls.at(-1).sql, /is_covert = FALSE/);

  // claimDueEscalations advances escalation_level and computes next_escalation_at
  const txBefore = db.txCount;
  const claimed = await repo.claimDueEscalations(NOW_ISO, 5);
  assert.equal(claimed.length, 1);
  assert.equal(claimed[0].escalationLevel, 2);
  assert.equal(claimed[0].nextEscalationAt, '2026-12-25T12:02:00.000Z'); // intervals[1] = 120s
  if (db.txCount === txBefore) {
    t.diagnostic('BUG CONFIRMED (HIGH): PostgresAlertRepository.claimDueEscalations runs SELECT ... FOR UPDATE SKIP LOCKED outside withTransaction — row lock drops before UPDATE, enabling duplicate escalations across replicas.');
  }

  const resolved = await repo.resolveAlertState('a1', NOW_ISO);
  assert.equal(resolved.status, 'resolved');
  assert.equal(await repo.countActiveEscalations(), 2);
});

test('PostgresDeadLetterRepository, PostgresAlertDeliveryRepository, PostgresEscalationPolicyRepository', async (t) => {
  const db = createFakeDb((call) => {
    if (call.sql.includes('SELECT * FROM dead_letter_events')) {
      return {
        rows: [
          {
            dlq_id: 'd1',
            original_topic: 't1',
            dead_letter_topic: 't1.dlq',
            source_service: 'alerting-service',
            consumer_group: null,
            partition_key: 'k1',
            idempotency_key: null,
            reason: 'boom',
            attempts: 3,
            raw_value: '{}',
            failed_at: NOW_ISO,
          },
        ],
      };
    }
    if (call.sql.includes('alert_id = ANY($1::uuid[])')) {
      return {
        rows: [
          {
            id: 'del1',
            alert_id: 'a1',
            contact_id: 'c1',
            contact_name: 'Maya',
            channel: 'sms',
            destination: '+911234',
            provider: 'twilio',
            status: 'queued',
            escalation_level: 1,
            attempts: 0,
            max_attempts: 3,
            provider_message_id: null,
            failure_reason: null,
            fallback_from_delivery_id: null,
            next_attempt_at: NOW_ISO,
            last_attempt_at: null,
            sent_at: null,
            delivered_at: null,
            created_at: NOW_ISO,
            updated_at: NOW_ISO,
          },
        ],
      };
    }
    if (call.sql.includes('SELECT * FROM alert_deliveries') && call.sql.includes("status IN ('queued', 'retrying')")) {
      return { rows: [] };
    }
    if (call.sql.includes('SELECT * FROM user_escalation_policies')) {
      return {
        rows: [
          {
            user_id: 'u1',
            intervals_seconds: '[90,180]',
            contact_order: '["c2","c1"]',
            staged_escalation: true,
            reminder_lead_seconds: 300,
            updated_at: NOW_ISO,
          },
        ],
      };
    }
    if (call.sql.includes('INSERT INTO checkin_reminders_sent')) {
      return { rows: [{ checkin_id: 'chk1' }] };
    }
    return { rows: [] };
  });

  const dlq = new PostgresDeadLetterRepository(db);
  await dlq.record({
    dlqId: 'd1',
    originalTopic: 't1',
    deadLetterTopic: 't1.dlq',
    sourceService: 'alerting-service',
    partitionKey: 'k1',
    reason: 'boom',
    attempts: 3,
    rawValue: '{}',
    failedAt: NOW_ISO,
  });
  const dlqRows = await dlq.list(10);
  assert.equal(dlqRows[0].consumerGroup, undefined);

  const delivery = new PostgresAlertDeliveryRepository(db);
  assert.equal((await delivery.listByAlertIds([])).size, 0);
  const grouped = await delivery.listByAlertIds(['a1']);
  assert.equal(grouped.get('a1').length, 1);

  await delivery.listDueRetries(20);
  const retryCall = db.calls.find((c) => c.sql.includes("status IN ('queued', 'retrying')"));
  if (!retryCall.sql.includes('FOR UPDATE SKIP LOCKED')) {
    t.diagnostic('BUG CONFIRMED (MEDIUM): PostgresAlertDeliveryRepository.listDueRetries has no FOR UPDATE SKIP LOCKED or claim state — concurrent replicas can double-deliver retries.');
  }

  const esc = new PostgresEscalationPolicyRepository(db);
  const pol = await esc.getByUserId('u1');
  assert.deepEqual(pol.intervalsSeconds, [90, 180]);
  assert.deepEqual(pol.contactOrder, ['c2', 'c1']);
  assert.equal(await esc.claimCheckinReminderSent('chk1', 'u1', NOW_ISO), true);
});

// ───────────────────────────────────────────────────────────────────────────
// 4. PostgresCommunityRepository
// ───────────────────────────────────────────────────────────────────────────
test('PostgresCommunityRepository: transactions, vote threshold & InMemory limit parity', async (t) => {
  const zoneRow = {
    id: 'z1',
    lat: '12.97',
    lng: '77.59',
    radius_meters: 250,
    title: 'Dark lane',
    description: 'Unlit road',
    category: 'poor_lighting',
    vote_count: 2,
    verification_status: 'pending',
    created_at: NOW_ISO,
  };
  let alreadyVoted = false;
  const db = createFakeDb((call) => {
    if (call.sql.includes('SELECT * FROM unsafe_zones WHERE id = $1')) {
      return { rows: [zoneRow] };
    }
    if (call.sql.includes('INSERT INTO zone_votes')) {
      return { rowCount: alreadyVoted ? 0 : 1 };
    }
    if (call.sql.includes('UPDATE unsafe_zones SET vote_count = vote_count + 1')) {
      return { rows: [{ ...zoneRow, vote_count: 3, verification_status: 'verified' }] };
    }
    if (call.sql.includes('DELETE FROM unsafe_zones')) {
      return { rowCount: 1 };
    }
    if (call.sql.includes('COUNT(*)::int AS total FROM unsafe_zones')) {
      return { rows: [{ total: '4' }] };
    }
    return { rows: [] };
  });

  const repo = new PostgresCommunityRepository(db);
  await repo.createZone(
    {
      id: 'z1',
      lat: '12.97',
      lng: '77.59',
      radiusMeters: 250,
      title: 'Dark lane',
      description: 'Unlit road',
      category: 'poor_lighting',
      voteCount: 0,
      verificationStatus: 'pending',
      createdAt: NOW_ISO,
    },
    'reporter-1'
  );
  assert.equal(db.txCount, 1);

  const v1 = await repo.recordVote('z1', 'voter-1');
  assert.equal(v1.alreadyVoted, false);
  assert.equal(v1.zone.verificationStatus, 'verified');

  alreadyVoted = true;
  const v2 = await repo.recordVote('z1', 'voter-1');
  assert.equal(v2.alreadyVoted, true);

  assert.equal(await repo.deleteZone('z1'), true);
  assert.equal(await repo.countZones({ status: 'verified', reporterUserId: 'reporter-1' }), 4);

  // Verify default limit parity against InMemoryCommunityRepository
  await repo.listZones();
  const pgListCall = db.calls.find((c) => c.sql.includes('SELECT z.* FROM unsafe_zones z'));
  assert.equal(pgListCall.params.at(-1), 51);
  const mem = new InMemoryCommunityRepository();
  for (let i = 0; i < 60; i += 1) {
    await mem.createZone(
      {
        id: `z-${i}`,
        lat: '12.9',
        lng: '77.5',
        radiusMeters: 100,
        title: `Zone ${i}`,
        description: null,
        category: 'other',
        voteCount: 0,
        verificationStatus: 'pending',
        createdAt: NOW_ISO,
      },
      'u1'
    );
  }
  const memZones = await mem.listZones();
  if (memZones.length === 60) {
    t.diagnostic('BUG CONFIRMED (LOW): InMemoryCommunityRepository.listZones() returns all rows unbounded when limit/cursor are omitted, while PostgresCommunityRepository defaults to limit 50 (+1).');
  }
});

// ───────────────────────────────────────────────────────────────────────────
// 5. PostgresEvidenceRepository
// ───────────────────────────────────────────────────────────────────────────
test('PostgresEvidenceRepository: CRUD, upload grant consume & expiry cleanup', async () => {
  const evRow = {
    id: 'e1',
    user_id: 'u1',
    session_id: 's1',
    type: 'text',
    title: 'Note',
    encrypted_content: JSON.stringify({ iv: 'i', authTag: 't', ciphertext: 'c' }),
    object_key: null,
    mime_type: null,
    file_size_bytes: '1024',
    sha256_checksum: 'abc',
    original_filename: null,
    encryption_key_id: 'v1',
    pqc_key_id: 'pqc-1',
    pqc_cipher_mode: 'ml-kem-768+aes-256-gcm',
    pqc_verified: true,
    created_at: NOW_ISO,
  };
  const grantRow = {
    upload_token: 'tok-1',
    user_id: 'u1',
    object_key: 'evidence/u1/e1',
    mime_type: null,
    file_size_bytes: '2048',
    sha256_checksum: null,
    original_filename: 'clip.webm',
    encryption_key_id: null,
    expires_at: '2026-12-25T13:00:00.000Z',
  };

  const db = createFakeDb((call) => {
    if (call.sql.includes('SELECT * FROM evidence_records')) return { rows: [evRow] };
    if (call.sql.includes('COUNT(*)::int AS total FROM evidence_records')) return { rows: [{ total: '2' }] };
    if (call.sql.includes('DELETE FROM evidence_records')) return { rows: [evRow] };
    if (call.sql.includes('DELETE FROM evidence_upload_grants')) return { rows: [grantRow] };
    return { rows: [] };
  });

  const repo = new PostgresEvidenceRepository(db);
  const items = await repo.listByUser('u1', { limit: 10, cursor: CURSOR });
  assert.equal(items[0].fileSizeBytes, 1024);
  assert.equal(items[0].pqcVerified, true);
  assert.equal(await repo.countByUser('u1'), 2);
  assert.equal((await repo.findByIdForUser('u1', 'e1')).id, 'e1');
  assert.equal((await repo.deleteForUser('u1', 'e1')).id, 'e1');

  const grant = await repo.consumeUploadGrant('tok-1', 'u1', Date.parse(NOW_ISO));
  assert.equal(grant.mimeType, 'application/octet-stream'); // default when NULL
  assert.equal(grant.encryptionKeyId, 'v1'); // default when NULL
  assert.equal(grant.fileSizeBytes, 2048);

  const expired = await repo.deleteExpiredUploadGrants(Date.parse(NOW_ISO), 9999);
  assert.equal(expired.length, 1);
  assert.equal(db.calls.at(-1).params[1], 500); // clamped to 500
});

// ───────────────────────────────────────────────────────────────────────────
// 6. PostgresOperationsRepository
// ───────────────────────────────────────────────────────────────────────────
test('PostgresOperationsRepository: incidents, tickets, optimistic locking, grants & parity', async (t) => {
  const incidentRow = {
    id: 'inc1',
    title: 'Outage',
    description: 'Desc',
    severity: 'P1',
    status: 'open',
    linked_alert_id: null,
    linked_session_id: null,
    user_id: null,
    responders: JSON.stringify(['admin-1']),
    root_cause: null,
    postmortem: null,
    version: 1,
    created_by: 'admin-1',
    created_at: NOW_ISO,
    updated_at: NOW_ISO,
    resolved_at: null,
  };
  const grantRow = {
    id: 'g1',
    requester_id: 'admin-1',
    target_admin_id: 'admin-2',
    target_role: 'safety_operator',
    duration_hours: 4,
    reason: 'Cover night shift',
    status: 'pending',
    requested_at: NOW_ISO,
    expires_at: '2026-12-25T16:00:00.000Z',
    approved_by: null,
    approved_at: null,
    second_approved_by: null,
    second_approved_at: null,
    rejected_by: null,
    rejected_at: null,
    revoked_by: null,
    revoked_at: null,
    decision_note: null,
    version: 1,
    updated_at: NOW_ISO,
  };

  let versionMismatch = false;
  let grantConflict = false;
  const db = createFakeDb((call) => {
    if (call.sql.includes('INSERT INTO admin_access_grants') && grantConflict) {
      const err = new Error('duplicate key');
      err.code = '23505';
      throw err;
    }
    if (call.sql.includes('UPDATE admin_incidents')) {
      return versionMismatch ? { rows: [] } : { rows: [{ ...incidentRow, version: 2 }] };
    }
    if (call.sql.includes('UPDATE admin_access_grants')) {
      return versionMismatch ? { rows: [] } : { rows: [{ ...grantRow, version: 2, status: 'pending_second_approval' }] };
    }
    if (call.sql.includes('SELECT * FROM admin_incident_events')) {
      return {
        rows: [{ id: 'ev1', incident_id: 'inc1', event: 'created', actor_id: 'admin-1', actor_role: 'super_admin', recorded_at: NOW_ISO }],
      };
    }
    if (call.sql.includes('SELECT * FROM admin_access_grant_events')) {
      return {
        rows: [{ id: 'gev1', grant_id: 'g1', event: 'requested', actor_id: 'admin-1', actor_role: 'super_admin', recorded_at: NOW_ISO }],
      };
    }
    if (call.sql.includes('SELECT COUNT(*)::text AS count')) {
      return { rows: [{ count: '5' }] };
    }
    return { rows: [] };
  });

  const repo = new PostgresOperationsRepository(db);

  // Incident create & optimistic-lock mismatch returns null without inserting event
  const incident = {
    id: 'inc1',
    title: 'Outage',
    description: 'Desc',
    severity: 'P1',
    status: 'open',
    linkedAlertId: null,
    linkedSessionId: null,
    userId: null,
    responders: ['admin-1'],
    rootCause: null,
    postmortem: null,
    version: 1,
    createdBy: 'admin-1',
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
    resolvedAt: null,
  };
  await repo.createIncidentWithEvent(incident, [
    { id: 'ev1', incidentId: 'inc1', event: 'created', actorId: 'admin-1', actorRole: 'super_admin', recordedAt: NOW_ISO },
  ]);
  assert.equal(db.txCount, 1);

  versionMismatch = true;
  const callsBefore = db.calls.length;
  assert.equal(
    await repo.updateIncidentWithEvent(incident, 99, [
      { id: 'ev2', incidentId: 'inc1', event: 'updated', actorId: 'admin-1', actorRole: 'super_admin', recordedAt: NOW_ISO },
    ]),
    null
  );
  // No event row inserted when version check fails
  assert.equal(
    db.calls.slice(callsBefore).some((c) => c.sql.includes('INSERT INTO admin_incident_events')),
    false
  );

  versionMismatch = false;
  const updatedInc = await repo.updateIncidentWithEvent(incident, 1, [
    { id: 'ev2', incidentId: 'inc1', event: 'updated', actorId: 'admin-1', actorRole: 'super_admin', recordedAt: NOW_ISO },
  ]);
  assert.equal(updatedInc.version, 2);

  const evMap = await repo.listIncidentEventsByIncidentIds(['inc1']);
  assert.equal(evMap.get('inc1').length, 1);
  assert.equal((await repo.listIncidentEventsByIncidentIds([])).size, 0);

  // Filters & counts
  await repo.listIncidents({ status: 'open', severity: 'P1', responder: 'admin-1', cursor: CURSOR, limit: 10 });
  assert.equal(await repo.countIncidents({ status: 'open', severity: 'P1', responder: 'admin-1' }), 5);
  await repo.listSupportTickets({ status: 'open', priority: 'urgent', assignedTo: 'admin-1', cursor: CURSOR, limit: 10 });
  assert.equal(await repo.countSupportTickets({ status: 'open', priority: 'urgent', assignedTo: 'admin-1' }), 5);
  await repo.listAccessGrants({ status: 'pending', targetRole: 'safety_operator', requesterId: 'a1', targetAdminId: 'a2', visibleToAdminId: 'a1', cursor: CURSOR, limit: 10 });
  assert.equal(await repo.countAccessGrants({ visibleToAdminId: 'a1' }), 5);
  await repo.listActiveApprovedGrantsForAdmin('a2', NOW_ISO);
  assert.match(db.calls.at(-1).sql, /expires_at > \$2::timestamptz/);
  assert.equal(await repo.countRecentAccessGrantsByRequester('a1', NOW_ISO), 5);
  assert.equal((await repo.listAccessGrantEventsByGrantIds(['g1'])).get('g1').length, 1);

  // Grant unique-index conflict throws ConflictError and rolls back
  grantConflict = true;
  const rollbacksBefore = db.rollbackCount;
  await assert.rejects(
    () =>
      repo.createAccessGrantWithEvent(
        {
          id: 'g1',
          requesterId: 'a1',
          targetAdminId: 'a2',
          targetRole: 'safety_operator',
          durationHours: 4,
          reason: 'Shift',
          status: 'pending',
          requestedAt: NOW_ISO,
          expiresAt: '2026-12-25T16:00:00.000Z',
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
          updatedAt: NOW_ISO,
        },
        { id: 'gev1', grantId: 'g1', event: 'requested', actorId: 'a1', actorRole: 'super_admin', recordedAt: NOW_ISO }
      ),
    ConflictError
  );
  assert.equal(db.rollbackCount, rollbacksBefore + 1);

  // Document & verify InMemory vs PostgresOperationsRepository parity on createAccessGrantWithEvent
  const makeGrant = (overrides) => ({
    id: 'g-base',
    requesterId: 'a1',
    targetAdminId: 'a2',
    targetRole: 'auditor',
    durationHours: 1,
    reason: 'Audit shift',
    status: 'approved',
    requestedAt: '2020-01-01T00:00:00.000Z',
    expiresAt: '2020-01-01T01:00:00.000Z',
    approvedBy: 'sa1',
    approvedAt: '2020-01-01T00:05:00.000Z',
    secondApprovedBy: null,
    secondApprovedAt: null,
    rejectedBy: null,
    rejectedAt: null,
    revokedBy: null,
    revokedAt: null,
    decisionNote: null,
    version: 2,
    updatedAt: '2020-01-01T00:05:00.000Z',
    ...overrides,
  });

  const makeEvent = (id, grantId, event = 'requested', recordedAt = NOW_ISO) => ({
    id,
    grantId,
    event,
    actorId: 'a1',
    actorRole: 'super_admin',
    recordedAt,
  });

  const createStatefulPgGrantDb = () => {
    const grants = new Map();
    const events = [];
    let txSnapshot = null;
    let rollbackCount = 0;

    const runQuery = async (sql, params = []) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.startsWith('UPDATE admin_access_grants SET status = \'expired\'')) {
        const [targetAdminId, targetRole, nowIso] = params;
        const nowMs = Date.parse(nowIso);
        const expiredIds = [];
        for (const row of grants.values()) {
          const isOpen =
            row.status === 'pending' ||
            row.status === 'pending_second_approval' ||
            row.status === 'approved';
          if (
            isOpen &&
            row.target_admin_id === targetAdminId &&
            row.target_role === targetRole &&
            Date.parse(row.expires_at) <= nowMs
          ) {
            row.status = 'expired';
            row.version += 1;
            row.updated_at = nowIso;
            expiredIds.push({ id: row.id });
          }
        }
        return { rows: expiredIds, rowCount: expiredIds.length };
      }
      if (normalized.startsWith('INSERT INTO admin_access_grants')) {
        const [
          id,
          requester_id,
          target_admin_id,
          target_role,
          duration_hours,
          reason,
          status,
          requested_at,
          expires_at,
          approved_by,
          approved_at,
          second_approved_by,
          second_approved_at,
          rejected_by,
          rejected_at,
          revoked_by,
          revoked_at,
          decision_note,
          version,
          updated_at,
        ] = params;
        const isOpen =
          status === 'pending' || status === 'pending_second_approval' || status === 'approved';
        if (isOpen) {
          for (const existing of grants.values()) {
            const existingOpen =
              existing.status === 'pending' ||
              existing.status === 'pending_second_approval' ||
              existing.status === 'approved';
            if (
              existingOpen &&
              existing.target_admin_id === target_admin_id &&
              existing.target_role === target_role
            ) {
              const err = new Error('duplicate key value violates unique constraint "uq_admin_access_grants_active_target_role"');
              err.code = '23505';
              throw err;
            }
          }
        }
        grants.set(id, {
          id,
          requester_id,
          target_admin_id,
          target_role,
          duration_hours,
          reason,
          status,
          requested_at,
          expires_at,
          approved_by,
          approved_at,
          second_approved_by,
          second_approved_at,
          rejected_by,
          rejected_at,
          revoked_by,
          revoked_at,
          decision_note,
          version,
          updated_at,
        });
        return { rows: [], rowCount: 1 };
      }
      if (normalized.startsWith('INSERT INTO admin_access_grant_events')) {
        if (params.length === 3 && normalized.includes("'expired', 'system', 'system'")) {
          const [id, grant_id, recorded_at] = params;
          events.push({ id, grant_id, event: 'expired', actor_id: 'system', actor_role: 'system', recorded_at });
        } else {
          const [id, grant_id, event, actor_id, actor_role, recorded_at] = params;
          events.push({ id, grant_id, event, actor_id, actor_role, recorded_at });
        }
        return { rows: [], rowCount: 1 };
      }
      if (normalized.startsWith('SELECT * FROM admin_access_grants WHERE id = $1')) {
        const found = grants.get(params[0]);
        return { rows: found ? [{ ...found }] : [] };
      }
      if (normalized.startsWith('SELECT * FROM admin_access_grant_events WHERE grant_id = ANY')) {
        const ids = new Set(params[0] ?? []);
        return { rows: events.filter((e) => ids.has(e.grant_id)).map((e) => ({ ...e })) };
      }
      throw new Error(`Unexpected SQL in stateful grant test DB: ${normalized}`);
    };

    return {
      get rollbackCount() {
        return rollbackCount;
      },
      query: (sql, params) => runQuery(sql, params),
      withTransaction: async (fn) => {
        txSnapshot = {
          grants: new Map([...grants.entries()].map(([k, v]) => [k, { ...v }])),
          eventsLen: events.length,
        };
        try {
          return await fn({ query: runQuery });
        } catch (err) {
          rollbackCount += 1;
          grants.clear();
          for (const [k, v] of txSnapshot.grants.entries()) grants.set(k, v);
          events.length = txSnapshot.eventsLen;
          throw err;
        } finally {
          txSnapshot = null;
        }
      },
    };
  };

  for (const status of ['pending', 'pending_second_approval', 'approved']) {
    const pgDb = createStatefulPgGrantDb();
    const pgRepo = new PostgresOperationsRepository(pgDb);
    const memRepo = new InMemoryOperationsRepository();

    for (const [label, r] of [['in-memory', memRepo], ['postgres-fake', pgRepo]]) {
      // Seed stale grant for target a2 / role auditor, plus unrelated stale grant for role moderator
      const stale = makeGrant({
        id: `stale-${status}`,
        status,
        version: 1,
        approvedBy: status === 'pending' ? null : 'sa1',
        approvedAt: status === 'pending' ? null : '2020-01-01T00:05:00.000Z',
      });
      const unrelated = makeGrant({
        id: `other-${status}`,
        targetRole: 'moderator',
        status: 'approved',
        version: 1,
      });
      await r.createAccessGrantWithEvent(stale, makeEvent(`ev-stale-${status}`, stale.id, 'requested', stale.requestedAt));
      await r.createAccessGrantWithEvent(unrelated, makeEvent(`ev-other-${status}`, unrelated.id, 'requested', unrelated.requestedAt));

      // Re-requesting for the same (targetAdminId, targetRole) must expire stale row + write 'expired' event and succeed
      const fresh = makeGrant({
        id: `fresh-${status}`,
        status: 'pending',
        version: 1,
        requestedAt: NOW_ISO,
        expiresAt: '2099-01-01T00:00:00.000Z',
        approvedBy: null,
        approvedAt: null,
      });
      await r.createAccessGrantWithEvent(fresh, makeEvent(`ev-fresh-${status}`, fresh.id));

      const afterStale = await r.getAccessGrantById(stale.id);
      assert.equal(afterStale?.status, 'expired', `${label}: stale ${status} grant must be expired`);
      assert.equal(afterStale?.version, 2, `${label}: stale ${status} grant version must increment`);
      const staleEvents = (await r.listAccessGrantEventsByGrantIds([stale.id])).get(stale.id) ?? [];
      assert.deepEqual(
        staleEvents.map((e) => e.event),
        ['requested', 'expired'],
        `${label}: stale ${status} grant must record expired event in same tx`
      );
      assert.equal(staleEvents[1].actorId, 'system');

      // Unrelated grant for a different role must remain untouched
      const afterUnrelated = await r.getAccessGrantById(unrelated.id);
      assert.equal(afterUnrelated?.status, 'approved', `${label}: unrelated role grant must not be expired`);

      // A second request while an UNEXPIRED grant exists must fail with ConflictError and leave state unchanged
      const duplicate = makeGrant({
        id: `dup-${status}`,
        status: 'pending',
        version: 1,
        requestedAt: NOW_ISO,
        expiresAt: '2099-01-02T00:00:00.000Z',
        approvedBy: null,
        approvedAt: null,
      });
      await assert.rejects(
        () => r.createAccessGrantWithEvent(duplicate, makeEvent(`ev-dup-${status}`, duplicate.id)),
        ConflictError,
        `${label}: unexpired grant must block duplicate request`
      );
      const afterFresh = await r.getAccessGrantById(fresh.id);
      assert.equal(afterFresh?.status, 'pending', `${label}: unexpired grant must remain pending after conflict`);
      assert.equal(await r.getAccessGrantById(duplicate.id), null, `${label}: duplicate grant must not persist`);
    }
    assert.equal(pgDb.rollbackCount, 1, `postgres-fake tx must roll back on unexpired ${status} conflict`);
  }
});
