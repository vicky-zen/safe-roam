import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { ml_kem1024, ml_kem768 } from '@noble/post-quantum/ml-kem.js';

process.env.SAFEROAM_LOG_SILENT = 'true';

import { signSessionToken } from '../packages/contracts/dist/index.js';
import { createApiGatewayApp } from '../services/api-gateway/dist/app.js';
import { createEvidenceApp } from '../services/evidence-service/dist/app.js';
import {
  PQC_AES_KEY_INFO,
  PQC_DEFAULT_EVIDENCE_AAD,
  PQC_KEY_CONFIRM_INFO,
  PqcKeyWrapCipher,
  pendingKeyAad,
  sessionKeyAad,
} from '../services/evidence-service/dist/domain/pqc.js';
import { PostgresPqcKeyStore } from '../services/evidence-service/dist/infrastructure/pqc-key-store.js';
import { EVIDENCE_MIGRATIONS } from '../services/evidence-service/dist/infrastructure/migrations.js';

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

function clientEncapsulateAndDerive(mode, publicKeyBase64, keyId) {
  const kem = mode === 'ML-KEM-1024+AES-256-GCM' ? ml_kem1024 : ml_kem768;
  const pubKey = new Uint8Array(Buffer.from(publicKeyBase64, 'base64'));
  const { cipherText, sharedSecret } = kem.encapsulate(pubKey);
  const ikm = Buffer.from(sharedSecret);
  const salt = Buffer.from(keyId, 'utf8');
  const aesKey = Buffer.from(
    crypto.hkdfSync('sha256', ikm, salt, Buffer.from(PQC_AES_KEY_INFO, 'utf8'), 32)
  );
  const confirmationMac = Buffer.from(
    crypto.hkdfSync('sha256', ikm, salt, Buffer.from(PQC_KEY_CONFIRM_INFO, 'utf8'), 32)
  );
  sharedSecret.fill(0);
  return {
    cipherTextBase64: Buffer.from(cipherText).toString('base64'),
    confirmationMac: confirmationMac.toString('base64'),
    aesKey,
  };
}

function clientEncryptEnvelope(aesKey, mode, keyId, plaintext, aad = PQC_DEFAULT_EVIDENCE_AAD) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', aesKey, iv, { authTagLength: 16 });
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    alg: mode,
    keyId,
    iv: iv.toString('base64'),
    ct: Buffer.concat([ct, tag]).toString('base64'),
  };
}

async function startHarness(t, options = {}) {
  const signingSecret = 'pqc-e2e-jwt-signing-secret-32chars!';
  const internalAuthSecret = 'pqc-e2e-internal-auth-secret-32ch!';
  const vaultKey = crypto.randomBytes(32);

  let currentTime = options.initialNowMs ?? Date.now();
  const now = () => currentTime;
  const advanceMs = (ms) => {
    currentTime += ms;
  };

  const evidence = createEvidenceApp({
    port: 0,
    internalAuthSecret,
    vaultKey,
    now,
    requirePqc: options.requirePqc ?? false,
    pqcPendingKeyTtlSeconds: options.pqcPendingKeyTtlSeconds ?? 300,
    pqcSessionKeyTtlSeconds: options.pqcSessionKeyTtlSeconds ?? 3600,
    autoStartCleanupWorker: false,
  });
  const evPort = await evidence.listen(0);
  const evBase = `http://127.0.0.1:${evPort}`;

  const gateway = createApiGatewayApp({
    port: 0,
    signingSecret,
    internalAuthSecret,
    allowedOrigins: ['http://localhost:3000'],
    upstreams: {
      evidence: evBase,
    },
  });
  const gwPort = await gateway.listen(0);
  const gwBase = `http://127.0.0.1:${gwPort}/api/v1`;

  t.after(async () => {
    await Promise.all([gateway.stop(), evidence.stop()]);
  });

  const csrfRes = await jsonFetch(`${gwBase}/auth/csrf`);
  assert.equal(csrfRes.status, 200);
  const csrfToken = csrfRes.body.data.csrfToken;

  const mintUserCookie = (userId) =>
    signSessionToken(
      {
        sub: userId,
        email: `${userId}@example.com`,
        name: userId,
        role: 'user',
        isAdmin: false,
        isDuress: false,
        mfaVerified: false,
        jti: crypto.randomUUID(),
      },
      signingSecret,
      900
    );

  const authHeaders = (userId = null) => {
    const cookies = [`sr_csrf=${csrfToken}`];
    if (userId) {
      cookies.push(`sr_access=${encodeURIComponent(mintUserCookie(userId))}`);
    }
    return {
      'content-type': 'application/json',
      'x-csrf-token': csrfToken,
      cookie: cookies.join('; '),
    };
  };

  const internalHeaders = () => ({
    'content-type': 'application/json',
    'x-saferoam-internal-token': internalAuthSecret,
  });

  return { gwBase, evBase, vaultKey, authHeaders, internalHeaders, advanceMs, evidence };
}

test('ML-KEM E2E round trip: ML-KEM-768 and ML-KEM-1024 handshake, decapsulation, sealed evidence storage, and retrieval', async (t) => {
  const { gwBase, authHeaders } = await startHarness(t);
  const userId = crypto.randomUUID();

  // Check PQC status endpoint advertises both FIPS 203 parameter sets
  const statusRes = await jsonFetch(`${gwBase}/crypto/pqc-status`);
  assert.equal(statusRes.status, 200);
  assert.ok(statusRes.body.data.activeGenerationId.startsWith('gen_'));
  assert.equal(statusRes.body.data.supportedModes.length, 2);

  for (const [mode, expectedPkBytes, expectedAlg] of [
    ['ML-KEM-768+AES-256-GCM', 1184, 'ML-KEM-768'],
    ['ML-KEM-1024+AES-256-GCM', 1568, 'ML-KEM-1024'],
  ]) {
    // 1. Client requests ephemeral server ML-KEM public key bound to userId
    const keyRes = await jsonFetch(`${gwBase}/crypto/pqc-key?mode=${encodeURIComponent(mode)}`, {
      headers: authHeaders(userId),
    });
    assert.equal(keyRes.status, 200);
    assert.equal(keyRes.headers.get('x-saferoam-cipher'), mode);
    const issued = keyRes.body.data;
    assert.match(issued.keyId, /^pqc_[0-9a-f]{32}$/);
    assert.equal(keyRes.headers.get('x-saferoam-pqc-key-id'), issued.keyId);
    assert.equal(issued.algorithm, expectedAlg);
    assert.equal(Buffer.from(issued.publicKeyBase64, 'base64').length, expectedPkBytes);

    // 2. Client encapsulates shared secret and derives HKDF-SHA-256 AES key + confirmation MAC
    const { cipherTextBase64, confirmationMac, aesKey } = clientEncapsulateAndDerive(
      mode,
      issued.publicKeyBase64,
      issued.keyId
    );

    // 3. Server decapsulates, verifies confirmation MAC in constant time, destroys private key
    const hsRes = await jsonFetch(`${gwBase}/crypto/pqc-handshake`, {
      method: 'POST',
      headers: authHeaders(userId),
      body: JSON.stringify({
        keyId: issued.keyId,
        mode,
        cipherTextBase64,
        confirmationMac,
      }),
    });
    assert.equal(hsRes.status, 200);
    assert.equal(hsRes.body.data.verified, true);
    assert.equal(hsRes.body.data.keyId, issued.keyId);
    assert.equal(hsRes.body.data.mode, mode);
    assert.equal(hsRes.body.data.fingerprint, issued.fingerprint);

    // 4. Client encrypts evidence note with derived AES-256-GCM key and submits envelope
    const secretNote = `Verified ${expectedAlg} note: cab plate KA-01-XY-9876 at 22:14 IST`;
    const pqcEnvelope = clientEncryptEnvelope(aesKey, mode, issued.keyId, secretNote);
    const storeRes = await jsonFetch(`${gwBase}/evidence`, {
      method: 'POST',
      headers: authHeaders(userId),
      body: JSON.stringify({
        type: 'text',
        title: `PQC ${expectedAlg} note`,
        pqcEnvelope,
      }),
    });
    assert.equal(storeRes.status, 201);
    assert.equal(storeRes.body.data.pqcVerified, true);
    assert.equal(storeRes.body.data.pqcKeyId, issued.keyId);
    assert.equal(storeRes.body.data.cipherMode, mode);

    // 5. Listed evidence decrypts byte-identical and preserves verified PQC metadata
    const listRes = await jsonFetch(`${gwBase}/evidence`, {
      headers: authHeaders(userId),
    });
    assert.equal(listRes.status, 200);
    const stored = listRes.body.data.find((e) => e.id === storeRes.body.data.id);
    assert.ok(stored);
    assert.equal(stored.content, secretNote);
    assert.equal(stored.pqcVerified, true);
    assert.equal(stored.pqcKeyId, issued.keyId);
    assert.equal(stored.cipherMode, mode);
  }
});

test('ML-KEM failure cases: replay, MAC mismatch, bad ciphertext, cross-user isolation, tamper, expiry, rotation, and no-downgrade enforcement', async (t) => {
  const { gwBase, evBase, authHeaders, internalHeaders, advanceMs } = await startHarness(t, {
    requirePqc: true,
    pqcPendingKeyTtlSeconds: 60,
    pqcSessionKeyTtlSeconds: 120,
  });
  const alice = crypto.randomUUID();
  const bob = crypto.randomUUID();

  // 1. requirePqc rejects plaintext text evidence with 403 PQC_REQUIRED (no silent downgrade)
  const plainRejected = await jsonFetch(`${gwBase}/evidence`, {
    method: 'POST',
    headers: authHeaders(alice),
    body: JSON.stringify({ type: 'text', title: 'Plain', content: 'Should be rejected' }),
  });
  assert.equal(plainRejected.status, 403);
  assert.equal(plainRejected.body.code, 'PQC_REQUIRED');

  // 2. Truncated/wrong-length ciphertext rejected before KEM decapsulation
  const k1 = (
    await jsonFetch(`${gwBase}/crypto/pqc-key?mode=ML-KEM-768%2BAES-256-GCM`, {
      headers: authHeaders(alice),
    })
  ).body.data;
  const badCt = await jsonFetch(`${gwBase}/crypto/pqc-handshake`, {
    method: 'POST',
    headers: authHeaders(alice),
    body: JSON.stringify({
      keyId: k1.keyId,
      mode: 'ML-KEM-768+AES-256-GCM',
      cipherTextBase64: Buffer.alloc(120, 0xaa).toString('base64'),
      confirmationMac: crypto.randomBytes(32).toString('base64'),
    }),
  });
  assert.equal(badCt.status, 400);

  // 3. Wrong confirmation MAC fails (403) and destroys the pending key (cannot replay)
  const k2 = (
    await jsonFetch(`${gwBase}/crypto/pqc-key?mode=ML-KEM-768%2BAES-256-GCM`, {
      headers: authHeaders(alice),
    })
  ).body.data;
  const enc2 = clientEncapsulateAndDerive('ML-KEM-768+AES-256-GCM', k2.publicKeyBase64, k2.keyId);
  const badMac = await jsonFetch(`${gwBase}/crypto/pqc-handshake`, {
    method: 'POST',
    headers: authHeaders(alice),
    body: JSON.stringify({
      keyId: k2.keyId,
      mode: 'ML-KEM-768+AES-256-GCM',
      cipherTextBase64: enc2.cipherTextBase64,
      confirmationMac: crypto.randomBytes(32).toString('base64'),
    }),
  });
  assert.equal(badMac.status, 403);

  const replayAfterBadMac = await jsonFetch(`${gwBase}/crypto/pqc-handshake`, {
    method: 'POST',
    headers: authHeaders(alice),
    body: JSON.stringify({
      keyId: k2.keyId,
      mode: 'ML-KEM-768+AES-256-GCM',
      cipherTextBase64: enc2.cipherTextBase64,
      confirmationMac: enc2.confirmationMac,
    }),
  });
  assert.equal(replayAfterBadMac.status, 400);

  // 4. Cross-user handshake rejected (403) WITHOUT destroying Alice's pending key
  const k3 = (
    await jsonFetch(`${gwBase}/crypto/pqc-key?mode=ML-KEM-768%2BAES-256-GCM`, {
      headers: authHeaders(alice),
    })
  ).body.data;
  const enc3 = clientEncapsulateAndDerive('ML-KEM-768+AES-256-GCM', k3.publicKeyBase64, k3.keyId);

  const bobStealHs = await jsonFetch(`${gwBase}/crypto/pqc-handshake`, {
    method: 'POST',
    headers: authHeaders(bob),
    body: JSON.stringify({
      keyId: k3.keyId,
      mode: 'ML-KEM-768+AES-256-GCM',
      cipherTextBase64: enc3.cipherTextBase64,
      confirmationMac: enc3.confirmationMac,
    }),
  });
  assert.equal(bobStealHs.status, 403);

  // Mode mismatch rejected (400) without consuming Alice's key
  const modeMismatch = await jsonFetch(`${gwBase}/crypto/pqc-handshake`, {
    method: 'POST',
    headers: authHeaders(alice),
    body: JSON.stringify({
      keyId: k3.keyId,
      mode: 'ML-KEM-1024+AES-256-GCM',
      cipherTextBase64: enc3.cipherTextBase64,
      confirmationMac: enc3.confirmationMac,
    }),
  });
  assert.equal(modeMismatch.status, 400);

  // Alice can still complete her handshake cleanly
  const aliceHs = await jsonFetch(`${gwBase}/crypto/pqc-handshake`, {
    method: 'POST',
    headers: authHeaders(alice),
    body: JSON.stringify({
      keyId: k3.keyId,
      mode: 'ML-KEM-768+AES-256-GCM',
      cipherTextBase64: enc3.cipherTextBase64,
      confirmationMac: enc3.confirmationMac,
    }),
  });
  assert.equal(aliceHs.status, 200);

  // Replay of successful handshake is rejected (400)
  const replayHs = await jsonFetch(`${gwBase}/crypto/pqc-handshake`, {
    method: 'POST',
    headers: authHeaders(alice),
    body: JSON.stringify({
      keyId: k3.keyId,
      mode: 'ML-KEM-768+AES-256-GCM',
      cipherTextBase64: enc3.cipherTextBase64,
      confirmationMac: enc3.confirmationMac,
    }),
  });
  assert.equal(replayHs.status, 400);

  // 5. Cross-user envelope use rejected (403)
  const validEnv = clientEncryptEnvelope(enc3.aesKey, 'ML-KEM-768+AES-256-GCM', k3.keyId, 'Alice private');
  const bobEnv = await jsonFetch(`${gwBase}/evidence`, {
    method: 'POST',
    headers: authHeaders(bob),
    body: JSON.stringify({ type: 'text', title: 'Hijack', pqcEnvelope: validEnv }),
  });
  assert.equal(bobEnv.status, 403);

  // 6. Tampered ciphertext rejected (403), NEVER falling back to supplied plaintext content
  const ctBuf = Buffer.from(validEnv.ct, 'base64');
  ctBuf[0] ^= 0xff;
  const tampered = await jsonFetch(`${gwBase}/evidence`, {
    method: 'POST',
    headers: authHeaders(alice),
    body: JSON.stringify({
      type: 'text',
      title: 'Tampered',
      content: 'Plaintext fallback attempt',
      pqcEnvelope: { ...validEnv, ct: ctBuf.toString('base64') },
    }),
  });
  assert.equal(tampered.status, 403);

  // 7. Pre-login anonymous handshake key rejected on authenticated evidence upload (403)
  const anonKey = (await jsonFetch(`${gwBase}/crypto/pqc-key?mode=ML-KEM-768%2BAES-256-GCM`)).body.data;
  const anonEnc = clientEncapsulateAndDerive('ML-KEM-768+AES-256-GCM', anonKey.publicKeyBase64, anonKey.keyId);
  const anonHs = await jsonFetch(`${gwBase}/crypto/pqc-handshake`, {
    method: 'POST',
    headers: authHeaders(null),
    body: JSON.stringify({
      keyId: anonKey.keyId,
      mode: 'ML-KEM-768+AES-256-GCM',
      cipherTextBase64: anonEnc.cipherTextBase64,
      confirmationMac: anonEnc.confirmationMac,
    }),
  });
  assert.equal(anonHs.status, 200);
  const anonEnv = clientEncryptEnvelope(anonEnc.aesKey, 'ML-KEM-768+AES-256-GCM', anonKey.keyId, 'anon');
  const anonStore = await jsonFetch(`${gwBase}/evidence`, {
    method: 'POST',
    headers: authHeaders(alice),
    body: JSON.stringify({ type: 'text', title: 'Anon key', pqcEnvelope: anonEnv }),
  });
  assert.equal(anonStore.status, 403);

  // 8. Global key rotation advances generationId and invalidates old active session keys
  const bobKey = (
    await jsonFetch(`${gwBase}/crypto/pqc-key?mode=ML-KEM-768%2BAES-256-GCM`, {
      headers: authHeaders(bob),
    })
  ).body.data;
  const bobEnc = clientEncapsulateAndDerive('ML-KEM-768+AES-256-GCM', bobKey.publicKeyBase64, bobKey.keyId);
  assert.equal(
    (
      await jsonFetch(`${gwBase}/crypto/pqc-handshake`, {
        method: 'POST',
        headers: authHeaders(bob),
        body: JSON.stringify({
          keyId: bobKey.keyId,
          mode: 'ML-KEM-768+AES-256-GCM',
          cipherTextBase64: bobEnc.cipherTextBase64,
          confirmationMac: bobEnc.confirmationMac,
        }),
      })
    ).status,
    200
  );

  // Alice rotating her own keys revokes Alice's session without revoking Bob's
  const aliceRotate = await jsonFetch(`${gwBase}/crypto/pqc-keys/rotate`, {
    method: 'POST',
    headers: authHeaders(alice),
    body: JSON.stringify({ reason: 'device_check' }),
  });
  assert.equal(aliceRotate.status, 200);
  assert.equal(aliceRotate.body.data.revokedSessions, 1);

  const aliceAfterSelfRotate = await jsonFetch(`${gwBase}/evidence`, {
    method: 'POST',
    headers: authHeaders(alice),
    body: JSON.stringify({ type: 'text', title: 'Stale', pqcEnvelope: validEnv }),
  });
  assert.equal(aliceAfterSelfRotate.status, 403);

  const bobStillValid = await jsonFetch(`${gwBase}/evidence`, {
    method: 'POST',
    headers: authHeaders(bob),
    body: JSON.stringify({
      type: 'text',
      title: 'Bob OK',
      pqcEnvelope: clientEncryptEnvelope(bobEnc.aesKey, 'ML-KEM-768+AES-256-GCM', bobKey.keyId, 'Bob secret'),
    }),
  });
  assert.equal(bobStillValid.status, 201);

  // Internal server-wide rotation revokes Bob's session and bumps generationId
  const preGen = (await jsonFetch(`${gwBase}/crypto/pqc-status`)).body.data.activeGenerationId;
  const globalRotate = await jsonFetch(`${evBase}/internal/v1/crypto/pqc-keys/rotate`, {
    method: 'POST',
    headers: internalHeaders(),
    body: JSON.stringify({ reason: 'scheduled_rotation', revokeActiveSessions: true }),
  });
  assert.equal(globalRotate.status, 200);
  assert.notEqual(globalRotate.body.data.generation.generationId, preGen);
  assert.ok(globalRotate.body.data.revokedSessionKeys >= 1);

  const bobAfterGlobalRotate = await jsonFetch(`${gwBase}/evidence`, {
    method: 'POST',
    headers: authHeaders(bob),
    body: JSON.stringify({
      type: 'text',
      title: 'Bob Stale',
      pqcEnvelope: clientEncryptEnvelope(bobEnc.aesKey, 'ML-KEM-768+AES-256-GCM', bobKey.keyId, 'Bob stale'),
    }),
  });
  assert.equal(bobAfterGlobalRotate.status, 403);

  // 9. Expired pending key & expired session key return 410 Gone (controlled clock)
  const expKey = (
    await jsonFetch(`${gwBase}/crypto/pqc-key?mode=ML-KEM-768%2BAES-256-GCM`, {
      headers: authHeaders(alice),
    })
  ).body.data;
  const expEnc = clientEncapsulateAndDerive('ML-KEM-768+AES-256-GCM', expKey.publicKeyBase64, expKey.keyId);
  advanceMs(61_000);
  const expHs = await jsonFetch(`${gwBase}/crypto/pqc-handshake`, {
    method: 'POST',
    headers: authHeaders(alice),
    body: JSON.stringify({
      keyId: expKey.keyId,
      mode: 'ML-KEM-768+AES-256-GCM',
      cipherTextBase64: expEnc.cipherTextBase64,
      confirmationMac: expEnc.confirmationMac,
    }),
  });
  assert.equal(expHs.status, 410);

  const sKey = (
    await jsonFetch(`${gwBase}/crypto/pqc-key?mode=ML-KEM-768%2BAES-256-GCM`, {
      headers: authHeaders(alice),
    })
  ).body.data;
  const sEnc = clientEncapsulateAndDerive('ML-KEM-768+AES-256-GCM', sKey.publicKeyBase64, sKey.keyId);
  assert.equal(
    (
      await jsonFetch(`${gwBase}/crypto/pqc-handshake`, {
        method: 'POST',
        headers: authHeaders(alice),
        body: JSON.stringify({
          keyId: sKey.keyId,
          mode: 'ML-KEM-768+AES-256-GCM',
          cipherTextBase64: sEnc.cipherTextBase64,
          confirmationMac: sEnc.confirmationMac,
        }),
      })
    ).status,
    200
  );
  advanceMs(121_000);
  const expSessionRes = await jsonFetch(`${gwBase}/evidence`, {
    method: 'POST',
    headers: authHeaders(alice),
    body: JSON.stringify({
      type: 'text',
      title: 'Expired',
      pqcEnvelope: clientEncryptEnvelope(sEnc.aesKey, 'ML-KEM-768+AES-256-GCM', sKey.keyId, 'Late'),
    }),
  });
  assert.equal(expSessionRes.status, 410);

  // 10. Expired key cleanup removes purged pending/session keys
  const cleanupRes = await jsonFetch(`${evBase}/internal/v1/crypto/pqc-keys/cleanup`, {
    method: 'POST',
    headers: internalHeaders(),
  });
  assert.equal(cleanupRes.status, 200);
  assert.ok(cleanupRes.body.data.expiredSessionsDeleted >= 1);
});

test('ML-KEM storage & PWA integrity: keys encrypted at rest with AAD binding, atomic wipe SQL, and honest UI status', async () => {
  const masterKey = crypto.randomBytes(32);
  const wrapCipher = new PqcKeyWrapCipher(masterKey, 'k-v1');
  const rawSk = crypto.randomBytes(64);
  const wrapped = wrapCipher.wrap(rawSk, pendingKeyAad('pqc_abc', 'ML-KEM-768+AES-256-GCM', 'u1'));
  assert.equal(wrapped.version, 1);
  assert.notEqual(wrapped.ciphertext, rawSk.toString('base64'));
  assert.deepEqual(
    wrapCipher.unwrap(wrapped, pendingKeyAad('pqc_abc', 'ML-KEM-768+AES-256-GCM', 'u1')),
    rawSk
  );
  // AAD binding prevents moving encrypted key to another user
  assert.throws(() =>
    wrapCipher.unwrap(wrapped, pendingKeyAad('pqc_abc', 'ML-KEM-768+AES-256-GCM', 'u2'))
  );
  assert.throws(() =>
    wrapCipher.unwrap(wrapped, sessionKeyAad('pqc_abc', 'ML-KEM-768+AES-256-GCM', 'u1'))
  );

  // Verify PostgresPqcKeyStore emits parameterized owner-bound atomic wipe query
  const captured = [];
  const fakeDb = {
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
  const pgStore = new PostgresPqcKeyStore(fakeDb);
  await pgStore.consumePendingKey('pqc_0123456789abcdef', crypto.randomUUID(), Date.now());
  assert.match(captured[0].text, /encrypted_secret_key = NULL/i);
  assert.match(captured[0].text, /owner_user_id IS NOT DISTINCT FROM \$3::uuid/i);
  assert.equal(captured[0].params.length, 3);

  // Verify migration 004 defines all 3 PQC tables and evidence PQC columns
  const m004 = EVIDENCE_MIGRATIONS.find((m) => m.version === '004_add_pqc_key_management');
  assert.ok(m004);
  assert.match(m004.upSql, /CREATE TABLE IF NOT EXISTS pqc_key_generations/i);
  assert.match(m004.upSql, /CREATE TABLE IF NOT EXISTS pqc_kem_keys/i);
  assert.match(m004.upSql, /CREATE TABLE IF NOT EXISTS pqc_session_keys/i);
  assert.match(m004.upSql, /ADD COLUMN IF NOT EXISTS pqc_verified BOOLEAN NOT NULL DEFAULT FALSE/i);

  // Verify PWA refuses silent downgrade and gates "Quantum Encrypted" badge on verified handshake
  const root = process.cwd();
  const badge = fs.readFileSync(path.join(root, 'apps/web-client/src/components/QuantumCipherBadge.tsx'), 'utf8');
  const qCrypto = fs.readFileSync(path.join(root, 'apps/web-client/src/lib/quantumCrypto.ts'), 'utf8');
  const appTsx = fs.readFileSync(path.join(root, 'apps/web-client/src/features/vault/ToolsView.tsx'), 'utf8');

  assert.match(badge, /Quantum Encrypted/);
  assert.match(badge, /Not Quantum-Safe/);
  assert.match(badge, /pqc\.status === 'active' && Boolean\(pqc\.keyId\) && Boolean\(pqc\.establishedAt\)/);
  assert.match(qCrypto, /Not quantum-encrypted \(handshake failed\)/);
  assert.match(qCrypto, /export function resetPqcSession/);
  assert.doesNotMatch(appTsx, /entry\.cipherMode \?\? pqc\.mode/);
  assert.match(appTsx, /entry\.pqcVerified && entry\.cipherMode/);
  assert.match(appTsx, /if \(!pqcEnvelope\)/);
});
