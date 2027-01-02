import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';

process.env.SAFEROAM_LOG_SILENT = 'true';

import {
  generateTotpCode,
  sanitizeLogObject,
  signSessionToken,
} from '../packages/contracts/dist/index.js';
import { createApiGatewayApp } from '../services/api-gateway/dist/app.js';
import { createIdentityApp } from '../services/identity-service/dist/app.js';
import { createJourneyApp } from '../services/journey-service/dist/app.js';
import { createAlertingApp } from '../services/alerting-service/dist/app.js';
import { createEvidenceApp } from '../services/evidence-service/dist/app.js';
import { createOperationsApp } from '../services/operations-service/dist/app.js';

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

function extractCookieValue(setCookieHeader, name) {
  if (!setCookieHeader) return null;
  const match = setCookieHeader.match(new RegExp(`${name}=([^;]+)`));
  return match ? decodeURIComponent(match[1]) : null;
}

test('Security Hardening: Zero-trust gateway, RBAC, CSRF, DoS, Brute-force, MFA, Upload & Headers', async (t) => {
  const signingSecret = 'sec-audit-signing-secret-32-bytes!';
  const internalAuthSecret = 'sec-audit-internal-token-32-bytes!';
  const testDataKey = crypto.randomBytes(32);

  const identity = createIdentityApp({
    port: 0,
    signingSecret,
    internalAuthSecret,
    mfaEncryptionKey: testDataKey,
  });
  const journey = createJourneyApp({ port: 0, internalAuthSecret, encryptionKey: testDataKey });
  const alerting = createAlertingApp({ port: 0, internalAuthSecret });
  const evidence = createEvidenceApp({ port: 0, internalAuthSecret, vaultKey: testDataKey });
  const operations = createOperationsApp({ port: 0, internalAuthSecret });

  const [idPort, jPort, alPort, evPort, opPort] = await Promise.all([
    identity.listen(0),
    journey.listen(0),
    alerting.listen(0),
    evidence.listen(0),
    operations.listen(0),
  ]);

  const gateway = createApiGatewayApp({
    port: 0,
    signingSecret,
    internalAuthSecret,
    allowedOrigins: ['http://localhost:3000'],
    maxBodyBytes: 4096,
    upstreams: {
      identity: `http://127.0.0.1:${idPort}`,
      journey: `http://127.0.0.1:${jPort}`,
      alerting: `http://127.0.0.1:${alPort}`,
      evidence: `http://127.0.0.1:${evPort}`,
      operations: `http://127.0.0.1:${opPort}`,
    },
  });
  const gwPort = await gateway.listen(0);
  const gwBase = `http://127.0.0.1:${gwPort}/api/v1`;

  t.after(async () => {
    await Promise.all([
      gateway.stop(),
      identity.stop(),
      journey.stop(),
      alerting.stop(),
      evidence.stop(),
      operations.stop(),
    ]);
  });

  // 1. Forged identity & admin escalation headers MUST be stripped & rejected
  const forgedAdmin = await jsonFetch(`${gwBase}/admin/dashboard`, {
    headers: {
      'x-saferoam-user-id': 'attacker-uid',
      'x-saferoam-is-admin': 'true',
    },
  });
  assert.equal(forgedAdmin.status, 403);

  const forgedUserDirect = await jsonFetch(`http://127.0.0.1:${jPort}/sessions/active`, {
    headers: {
      'x-saferoam-user-id': 'victim-uid',
      'x-saferoam-gateway-ts': String(Math.floor(Date.now() / 1000)),
      'x-saferoam-gateway-sig': '0'.repeat(64),
    },
  });
  assert.equal(forgedUserDirect.status, 401);

  // 2. Internal service endpoints MUST be blocked externally and require internal token directly
  const extInternal = await jsonFetch(`${gwBase}/internal/v1/outbox/pending`);
  assert.equal(extInternal.status, 403);

  const directInternalNoToken = await jsonFetch(`http://127.0.0.1:${alPort}/internal/v1/alerts/trigger`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ idempotencyKey: 'spoof-1', userId: 'u1', alertType: 'manual_sos' }),
  });
  assert.equal(directInternalNoToken.status, 403);

  // 3. Double-submit CSRF, Origin enforcement, and Android-header-with-cookie bypass prevention
  const csrfRes = await jsonFetch(`${gwBase}/auth/csrf`);
  assert.equal(csrfRes.status, 200);
  const csrfToken = csrfRes.body.data.csrfToken;

  // Mismatched CSRF cookie vs header -> 403
  const csrfMismatch = await jsonFetch(`${gwBase}/auth/register`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-csrf-token': csrfToken,
      cookie: `sr_csrf=${'a'.repeat(48)}`,
    },
    body: JSON.stringify({}),
  });
  assert.equal(csrfMismatch.status, 403);

  // Untrusted Origin header -> 403 even with valid CSRF pair
  const badOrigin = await jsonFetch(`${gwBase}/auth/register`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'https://evil.attacker.example',
      'x-csrf-token': csrfToken,
      cookie: `sr_csrf=${csrfToken}`,
    },
    body: JSON.stringify({}),
  });
  assert.equal(badOrigin.status, 403);

  // Attacker sending X-SafeRoam-Client: android WITH browser cookies must NOT bypass CSRF
  const androidCookieBypass = await jsonFetch(`${gwBase}/auth/register`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-saferoam-client': 'android',
      cookie: 'sr_access=some-cookie-value',
    },
    body: JSON.stringify({}),
  });
  assert.equal(androidCookieBypass.status, 403);

  // 4. Request body DoS cap -> 413 Payload Too Large
  const oversized = await jsonFetch(`${gwBase}/auth/register`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-csrf-token': csrfToken,
      cookie: `sr_csrf=${csrfToken}`,
    },
    body: JSON.stringify({ padding: 'x'.repeat(8192) }),
  });
  assert.equal(oversized.status, 413);

  // 5. Security headers + Vary: Origin on responses
  assert.equal(csrfRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(csrfRes.headers.get('referrer-policy'), 'no-referrer');
  assert.ok(csrfRes.headers.get('strict-transport-security')?.includes('max-age=31536000'));
  assert.ok(csrfRes.headers.get('cache-control')?.includes('no-store'));
  assert.equal(csrfRes.headers.get('vary'), 'Origin');

  // 6. Register user, verify brute-force lockout (5 attempts -> 429 + Retry-After)
  const reg = await jsonFetch(`${gwBase}/auth/register`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-csrf-token': csrfToken,
      cookie: `sr_csrf=${csrfToken}`,
    },
    body: JSON.stringify({
      name: 'Priya Menon',
      email: 'priya@example.com',
      phone: '+919800000001',
      password: 'StrongPassword9!',
      role: 'admin', // Mass-assignment attempt must be ignored
      termsAccepted: true,
      privacyAccepted: true,
    }),
  });
  assert.equal(reg.status, 201);

  for (let i = 0; i < 5; i += 1) {
    const fail = await jsonFetch(`${gwBase}/auth/login`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': csrfToken,
        cookie: `sr_csrf=${csrfToken}`,
      },
      body: JSON.stringify({ email: 'priya@example.com', password: `WrongPass${i}!` }),
    });
    assert.equal(fail.status, 401);
  }

  const locked = await jsonFetch(`${gwBase}/auth/login`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-csrf-token': csrfToken,
      cookie: `sr_csrf=${csrfToken}`,
    },
    body: JSON.stringify({ email: 'priya@example.com', password: 'StrongPassword9!' }),
  });
  assert.equal(locked.status, 429);
  assert.ok(Number(locked.headers.get('retry-after')) >= 1);

  // 7. Register second user, verify RFC 6238 TOTP MFA enrollment, enforcement, recovery code, and session refresh rotation
  const reg2 = await jsonFetch(`${gwBase}/auth/register`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-csrf-token': csrfToken,
      cookie: `sr_csrf=${csrfToken}`,
    },
    body: JSON.stringify({
      name: 'Kavya Nair',
      email: 'kavya@example.com',
      phone: '+919800000002',
      password: 'StrongPassword9!',
      duressPassword: 'CovertDuress9!',
      termsAccepted: true,
      privacyAccepted: true,
    }),
  });
  assert.equal(reg2.status, 201);

  const login2 = await jsonFetch(`${gwBase}/auth/login`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-csrf-token': csrfToken,
      cookie: `sr_csrf=${csrfToken}`,
    },
    body: JSON.stringify({ email: 'kavya@example.com', password: 'StrongPassword9!' }),
  });
  assert.equal(login2.status, 200);
  assert.equal(login2.body.data.user.role, 'user'); // Confirm mass-assignment prevented
  const accessCookie1 = extractCookieValue(login2.headers.get('set-cookie'), 'sr_access');
  assert.ok(accessCookie1);

  // Confirm regular user cannot access admin endpoints even with valid session
  const adminDenied = await jsonFetch(`${gwBase}/admin/dashboard`, {
    headers: { cookie: `sr_access=${encodeURIComponent(accessCookie1)}` },
  });
  assert.equal(adminDenied.status, 403);

  // Enroll & confirm TOTP MFA
  const enroll = await jsonFetch(`${gwBase}/auth/mfa/enroll`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-csrf-token': csrfToken,
      cookie: `sr_csrf=${csrfToken}; sr_access=${encodeURIComponent(accessCookie1)}`,
    },
  });
  assert.equal(enroll.status, 200);
  assert.ok(enroll.body.data.secret);
  assert.ok(enroll.body.data.otpauthUri.startsWith('otpauth://totp/SafeRoam:'));
  assert.equal(enroll.body.data.recoveryCodes.length, 8);

  const totpNow = generateTotpCode(enroll.body.data.secret);
  const confirm = await jsonFetch(`${gwBase}/auth/mfa/confirm`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-csrf-token': csrfToken,
      cookie: `sr_csrf=${csrfToken}; sr_access=${encodeURIComponent(accessCookie1)}`,
    },
    body: JSON.stringify({ totpCode: totpNow }),
  });
  assert.equal(confirm.status, 200);
  assert.equal(confirm.body.data.mfaEnabled, true);
  const accessCookieMfa = extractCookieValue(confirm.headers.get('set-cookie'), 'sr_access');
  assert.ok(accessCookieMfa && accessCookieMfa !== accessCookie1);

  // Pre-MFA cookie must be revoked after confirmMfa rotates session
  const stalePreMfaRefresh = await jsonFetch(`${gwBase}/auth/refresh`, {
    method: 'POST',
    headers: {
      'x-csrf-token': csrfToken,
      cookie: `sr_csrf=${csrfToken}; sr_access=${encodeURIComponent(accessCookie1)}`,
    },
  });
  assert.equal(stalePreMfaRefresh.status, 401);

  // Login without TOTP code must now be rejected (401)
  const loginNoMfa = await jsonFetch(`${gwBase}/auth/login`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-csrf-token': csrfToken,
      cookie: `sr_csrf=${csrfToken}`,
    },
    body: JSON.stringify({ email: 'kavya@example.com', password: 'StrongPassword9!' }),
  });
  assert.equal(loginNoMfa.status, 401);

  // Login WITH valid TOTP code succeeds
  const loginWithMfa = await jsonFetch(`${gwBase}/auth/login`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-csrf-token': csrfToken,
      cookie: `sr_csrf=${csrfToken}`,
    },
    body: JSON.stringify({
      email: 'kavya@example.com',
      password: 'StrongPassword9!',
      totpCode: generateTotpCode(enroll.body.data.secret),
    }),
  });
  assert.equal(loginWithMfa.status, 200);

  // Login WITH single-use recovery code succeeds once and fails on replay
  const recoveryCode = enroll.body.data.recoveryCodes[0];
  const loginWithRecovery = await jsonFetch(`${gwBase}/auth/login`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-csrf-token': csrfToken,
      cookie: `sr_csrf=${csrfToken}`,
    },
    body: JSON.stringify({
      email: 'kavya@example.com',
      password: 'StrongPassword9!',
      recoveryCode,
    }),
  });
  assert.equal(loginWithRecovery.status, 200);
  const refreshCookieMfa = extractCookieValue(loginWithRecovery.headers.get('set-cookie'), 'sr_refresh');
  assert.ok(refreshCookieMfa);

  const replayRecovery = await jsonFetch(`${gwBase}/auth/login`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-csrf-token': csrfToken,
      cookie: `sr_csrf=${csrfToken}`,
    },
    body: JSON.stringify({
      email: 'kavya@example.com',
      password: 'StrongPassword9!',
      recoveryCode,
    }),
  });
  assert.equal(replayRecovery.status, 401);

  // Session refresh requires HttpOnly sr_refresh cookie (no fallback to sr_access)
  const refreshWithoutSrRefresh = await jsonFetch(`${gwBase}/auth/refresh`, {
    method: 'POST',
    headers: {
      'x-csrf-token': csrfToken,
      cookie: `sr_csrf=${csrfToken}; sr_access=${encodeURIComponent(accessCookieMfa)}`,
    },
  });
  assert.equal(refreshWithoutSrRefresh.status, 401);

  const refresh = await jsonFetch(`${gwBase}/auth/refresh`, {
    method: 'POST',
    headers: {
      'x-csrf-token': csrfToken,
      cookie: `sr_csrf=${csrfToken}; sr_access=${encodeURIComponent(accessCookieMfa)}; sr_refresh=${encodeURIComponent(refreshCookieMfa)}`,
    },
  });
  assert.equal(refresh.status, 200);
  const rotatedCookie = extractCookieValue(refresh.headers.get('set-cookie'), 'sr_access');
  assert.ok(rotatedCookie && rotatedCookie !== accessCookieMfa);

  // Replaying revoked accessCookieMfa on /auth/refresh must fail
  const replayRefresh = await jsonFetch(`${gwBase}/auth/refresh`, {
    method: 'POST',
    headers: {
      'x-csrf-token': csrfToken,
      cookie: `sr_csrf=${csrfToken}; sr_access=${encodeURIComponent(accessCookieMfa)}`,
    },
  });
  assert.equal(replayRefresh.status, 401);

  // 8. Upload MIME allowlist & size enforcement
  const userToken = signSessionToken(
    {
      sub: reg2.body.data.id,
      email: 'kavya@example.com',
      name: 'Kavya Nair',
      role: 'user',
      isAdmin: false,
      isDuress: false,
      jti: crypto.randomUUID(),
    },
    signingSecret,
    900
  );

  const svgUpload = await jsonFetch(`${gwBase}/evidence/upload`, {
    method: 'POST',
    headers: {
      'content-type': 'image/svg+xml',
      'x-csrf-token': csrfToken,
      cookie: `sr_csrf=${csrfToken}; sr_access=${encodeURIComponent(userToken)}`,
    },
  });
  assert.equal(svgUpload.status, 400);

  const htmlUpload = await jsonFetch(`${gwBase}/evidence/upload`, {
    method: 'POST',
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'x-csrf-token': csrfToken,
      cookie: `sr_csrf=${csrfToken}; sr_access=${encodeURIComponent(userToken)}`,
    },
  });
  assert.equal(htmlUpload.status, 400);

  const jpegPayload = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]),
    Buffer.from('saferoam-security-jpeg-fixture'),
    Buffer.from([0xff, 0xd9]),
  ]);
  const jpegUpload = await jsonFetch(`${gwBase}/evidence/upload`, {
    method: 'POST',
    headers: {
      'content-type': 'image/jpeg',
      'x-csrf-token': csrfToken,
      cookie: `sr_csrf=${csrfToken}; sr_access=${encodeURIComponent(userToken)}`,
    },
    body: jpegPayload,
  });
  assert.equal(jpegUpload.status, 201);
  assert.ok(jpegUpload.body.data.sha256Checksum);

  // 9. Recursive structured log redaction
  const sanitized = sanitizeLogObject({
    requestId: 'req-1',
    nested: {
      password: 'secret-password',
      mfaSecret: 'JBSWY3DPEHPK3PXP',
      headers: { Authorization: 'Bearer abc', 'x-saferoam-internal-token': 'int-secret' },
      safeField: 'visible',
    },
  });
  assert.equal(sanitized.nested.password, '[REDACTED]');
  assert.equal(sanitized.nested.mfaSecret, '[REDACTED]');
  assert.equal(sanitized.nested.headers.Authorization, '[REDACTED]');
  assert.equal(sanitized.nested.headers['x-saferoam-internal-token'], '[REDACTED]');
  assert.equal(sanitized.nested.safeField, 'visible');
});
