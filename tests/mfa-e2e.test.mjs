import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

process.env.SAFEROAM_LOG_SILENT = 'true';

import {
  generateTotpCode,
  signGatewayIdentityHeaders,
} from '../packages/contracts/dist/index.js';
import { createApiGatewayApp } from '../services/api-gateway/dist/app.js';
import { createIdentityApp } from '../services/identity-service/dist/app.js';
import { InMemoryIdentityRepository } from '../services/identity-service/dist/infrastructure/repositories.js';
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

function makeHarness() {
  const signingSecret = 'mfa-e2e-jwt-signing-secret-32chars!';
  const internalAuthSecret = 'mfa-e2e-internal-auth-secret-32ch!';
  const mfaEncryptionKey = crypto.randomBytes(32);
  const identityRepo = new InMemoryIdentityRepository();

  const identity = createIdentityApp({
    port: 0,
    signingSecret,
    internalAuthSecret,
    mfaEncryptionKey,
    repository: identityRepo,
  });
  const operations = createOperationsApp({
    port: 0,
    internalAuthSecret,
  });

  return { signingSecret, internalAuthSecret, identityRepo, identity, operations };
}

async function startHarness(t) {
  const { signingSecret, internalAuthSecret, identityRepo, identity, operations } = makeHarness();
  const [idPort, opPort] = await Promise.all([identity.listen(0), operations.listen(0)]);
  const gateway = createApiGatewayApp({
    port: 0,
    signingSecret,
    internalAuthSecret,
    allowedOrigins: ['http://localhost:3000'],
    upstreams: {
      identity: `http://127.0.0.1:${idPort}`,
      operations: `http://127.0.0.1:${opPort}`,
    },
  });
  const gwPort = await gateway.listen(0);
  const gwBase = `http://127.0.0.1:${gwPort}/api/v1`;
  const opBase = `http://127.0.0.1:${opPort}`;

  t.after(async () => {
    await Promise.all([gateway.stop(), identity.stop(), operations.stop()]);
  });

  const csrfRes = await jsonFetch(`${gwBase}/auth/csrf`);
  assert.equal(csrfRes.status, 200);
  const csrfToken = csrfRes.body.data.csrfToken;
  assert.ok(csrfToken);

  const authHeaders = (accessCookie = '') => {
    const cookies = [`sr_csrf=${csrfToken}`];
    if (accessCookie) cookies.push(`sr_access=${encodeURIComponent(accessCookie)}`);
    return {
      'content-type': 'application/json',
      'x-csrf-token': csrfToken,
      cookie: cookies.join('; '),
    };
  };

  return {
    gwBase,
    opBase,
    csrfToken,
    internalAuthSecret,
    identityRepo,
    authHeaders,
  };
}

test('MFA E2E: enrollment, login challenge, recovery codes, and disable with re-authentication', async (t) => {
  const { gwBase, authHeaders } = await startHarness(t);

  // Register and sign in as a regular user
  const reg = await jsonFetch(`${gwBase}/auth/register`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({
      name: 'Meera Patel',
      email: 'meera@example.com',
      phone: '+919822222222',
      password: 'PrimaryPassword9!',
      termsAccepted: true,
      privacyAccepted: true,
    }),
  });
  assert.equal(reg.status, 201);

  const login1 = await jsonFetch(`${gwBase}/auth/login`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ email: 'meera@example.com', password: 'PrimaryPassword9!' }),
  });
  assert.equal(login1.status, 200);
  assert.equal(login1.body.data.user.mfaEnabled, false);
  const preMfaCookie = extractCookieValue(login1.headers.get('set-cookie'), 'sr_access');
  assert.ok(preMfaCookie);

  // Start MFA enrollment
  const enroll = await jsonFetch(`${gwBase}/auth/mfa/enroll`, {
    method: 'POST',
    headers: authHeaders(preMfaCookie),
  });
  assert.equal(enroll.status, 200);
  const { secret, otpauthUri, recoveryCodes } = enroll.body.data;
  assert.ok(secret && typeof secret === 'string');
  assert.ok(otpauthUri.startsWith('otpauth://totp/SafeRoam:'));
  assert.equal(recoveryCodes.length, 8);

  // Before confirmation, password-only login must still work
  const loginBeforeConfirm = await jsonFetch(`${gwBase}/auth/login`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ email: 'meera@example.com', password: 'PrimaryPassword9!' }),
  });
  assert.equal(loginBeforeConfirm.status, 200);
  assert.equal(loginBeforeConfirm.body.data.user.mfaEnabled, false);

  // Wrong TOTP code during confirmation must be rejected (400)
  const wrongTotp = generateTotpCode(secret) === '000000' ? '111111' : '000000';
  const badConfirm = await jsonFetch(`${gwBase}/auth/mfa/confirm`, {
    method: 'POST',
    headers: authHeaders(preMfaCookie),
    body: JSON.stringify({ totpCode: wrongTotp }),
  });
  assert.equal(badConfirm.status, 400);

  // Confirm with valid TOTP code -> rotates session cookie, returns no raw JWT in body
  const goodConfirm = await jsonFetch(`${gwBase}/auth/mfa/confirm`, {
    method: 'POST',
    headers: authHeaders(preMfaCookie),
    body: JSON.stringify({ totpCode: generateTotpCode(secret) }),
  });
  assert.equal(goodConfirm.status, 200);
  assert.equal(goodConfirm.body.data.mfaEnabled, true);
  assert.equal(goodConfirm.body.data.mfaRecoveryCodesRemaining, 8);
  assert.equal(goodConfirm.body.data.token, undefined);

  const postMfaCookie = extractCookieValue(goodConfirm.headers.get('set-cookie'), 'sr_access');
  assert.ok(postMfaCookie && postMfaCookie !== preMfaCookie);

  // Old pre-MFA session cookie must be revoked
  const oldRefresh = await jsonFetch(`${gwBase}/auth/refresh`, {
    method: 'POST',
    headers: authHeaders(preMfaCookie),
  });
  assert.equal(oldRefresh.status, 401);

  // Re-enrolling while MFA is already enabled must return 409 Conflict
  const reEnroll = await jsonFetch(`${gwBase}/auth/mfa/enroll`, {
    method: 'POST',
    headers: authHeaders(postMfaCookie),
  });
  assert.equal(reEnroll.status, 409);

  // Login challenge: omitting MFA code returns 401 MFA_REQUIRED and does not trigger lockout
  for (let i = 0; i < 6; i += 1) {
    const challenge = await jsonFetch(`${gwBase}/auth/login`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ email: 'meera@example.com', password: 'PrimaryPassword9!' }),
    });
    assert.equal(challenge.status, 401);
    assert.equal(challenge.body.code, 'MFA_REQUIRED');
    assert.equal(challenge.body.details?.mfaRequired, true);
  }

  // Login with invalid TOTP code returns 401 UNAUTHORIZED
  const badMfaLogin = await jsonFetch(`${gwBase}/auth/login`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({
      email: 'meera@example.com',
      password: 'PrimaryPassword9!',
      totpCode: wrongTotp,
    }),
  });
  assert.equal(badMfaLogin.status, 401);
  assert.equal(badMfaLogin.body.code, 'UNAUTHORIZED');

  // Login with valid TOTP code succeeds
  const totpLogin = await jsonFetch(`${gwBase}/auth/login`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({
      email: 'meera@example.com',
      password: 'PrimaryPassword9!',
      totpCode: generateTotpCode(secret),
    }),
  });
  assert.equal(totpLogin.status, 200);
  assert.equal(totpLogin.body.data.user.mfaEnabled, true);
  assert.equal(totpLogin.body.data.user.mfaRecoveryCodesRemaining, 8);
  const totpSessionCookie = extractCookieValue(totpLogin.headers.get('set-cookie'), 'sr_access');
  assert.ok(totpSessionCookie);

  // Recovery code #1 works once and decrements remaining count to 7
  const rec1 = recoveryCodes[0];
  const recLogin1 = await jsonFetch(`${gwBase}/auth/login`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({
      email: 'meera@example.com',
      password: 'PrimaryPassword9!',
      recoveryCode: rec1,
    }),
  });
  assert.equal(recLogin1.status, 200);
  assert.equal(recLogin1.body.data.user.mfaRecoveryCodesRemaining, 7);

  // Replaying recovery code #1 must fail
  const recReplay = await jsonFetch(`${gwBase}/auth/login`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({
      email: 'meera@example.com',
      password: 'PrimaryPassword9!',
      recoveryCode: rec1,
    }),
  });
  assert.equal(recReplay.status, 401);

  // Lowercase recovery code #2 is normalized and succeeds once, remaining count becomes 6
  const rec2Lower = recoveryCodes[1].toLowerCase();
  const recLogin2 = await jsonFetch(`${gwBase}/auth/login`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({
      email: 'meera@example.com',
      password: 'PrimaryPassword9!',
      recoveryCode: rec2Lower,
    }),
  });
  assert.equal(recLogin2.status, 200);
  assert.equal(recLogin2.body.data.user.mfaRecoveryCodesRemaining, 6);

  // Disable MFA requires BOTH currentPassword AND valid TOTP or unused recovery code
  const disableWrongPassword = await jsonFetch(`${gwBase}/auth/mfa/disable`, {
    method: 'POST',
    headers: authHeaders(totpSessionCookie),
    body: JSON.stringify({
      currentPassword: 'WrongPassword1!',
      totpCode: generateTotpCode(secret),
    }),
  });
  assert.equal(disableWrongPassword.status, 401);

  const disableMissingCode = await jsonFetch(`${gwBase}/auth/mfa/disable`, {
    method: 'POST',
    headers: authHeaders(totpSessionCookie),
    body: JSON.stringify({ currentPassword: 'PrimaryPassword9!' }),
  });
  assert.equal(disableMissingCode.status, 400);

  const disableWrongTotp = await jsonFetch(`${gwBase}/auth/mfa/disable`, {
    method: 'POST',
    headers: authHeaders(totpSessionCookie),
    body: JSON.stringify({
      currentPassword: 'PrimaryPassword9!',
      totpCode: wrongTotp,
    }),
  });
  assert.equal(disableWrongTotp.status, 400);

  const disableWrongRecovery = await jsonFetch(`${gwBase}/auth/mfa/disable`, {
    method: 'POST',
    headers: authHeaders(totpSessionCookie),
    body: JSON.stringify({
      currentPassword: 'PrimaryPassword9!',
      recoveryCode: 'FFFF-FFFF',
    }),
  });
  assert.equal(disableWrongRecovery.status, 400);

  // Valid password + valid TOTP disables MFA and rotates cookie
  const disableOk = await jsonFetch(`${gwBase}/auth/mfa/disable`, {
    method: 'POST',
    headers: authHeaders(totpSessionCookie),
    body: JSON.stringify({
      currentPassword: 'PrimaryPassword9!',
      totpCode: generateTotpCode(secret),
    }),
  });
  assert.equal(disableOk.status, 200);
  assert.equal(disableOk.body.data.mfaEnabled, false);
  const disabledCookie = extractCookieValue(disableOk.headers.get('set-cookie'), 'sr_access');
  assert.ok(disabledCookie && disabledCookie !== totpSessionCookie);

  // Password-only login works again after disable
  const loginAfterDisable = await jsonFetch(`${gwBase}/auth/login`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ email: 'meera@example.com', password: 'PrimaryPassword9!' }),
  });
  assert.equal(loginAfterDisable.status, 200);
  assert.equal(loginAfterDisable.body.data.user.mfaEnabled, false);

  // Re-enroll and confirm disable with an unused recovery code also works
  const enroll2 = await jsonFetch(`${gwBase}/auth/mfa/enroll`, {
    method: 'POST',
    headers: authHeaders(disabledCookie),
  });
  assert.equal(enroll2.status, 200);

  const confirm2 = await jsonFetch(`${gwBase}/auth/mfa/confirm`, {
    method: 'POST',
    headers: authHeaders(disabledCookie),
    body: JSON.stringify({ totpCode: generateTotpCode(enroll2.body.data.secret) }),
  });
  assert.equal(confirm2.status, 200);
  const cookie2 = extractCookieValue(confirm2.headers.get('set-cookie'), 'sr_access');

  const disableWithRecovery = await jsonFetch(`${gwBase}/auth/mfa/disable`, {
    method: 'POST',
    headers: authHeaders(cookie2),
    body: JSON.stringify({
      currentPassword: 'PrimaryPassword9!',
      recoveryCode: enroll2.body.data.recoveryCodes[0],
    }),
  });
  assert.equal(disableWithRecovery.status, 200);
  assert.equal(disableWithRecovery.body.data.mfaEnabled, false);
});

test('MFA E2E: server rejects admin without MFA, blocks header spoofing and duress admin, and forbids admin MFA disable', async (t) => {
  const { gwBase, opBase, internalAuthSecret, identityRepo, authHeaders } = await startHarness(t);

  // Register an account with a duress password, then promote to admin in the repository
  const reg = await jsonFetch(`${gwBase}/auth/register`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({
      name: 'Ops Admin',
      email: 'ops.admin@example.com',
      phone: '+919833333333',
      password: 'AdminStrongPassword9!',
      duressPassword: 'AdminCovertDuress9!',
      termsAccepted: true,
      privacyAccepted: true,
    }),
  });
  assert.equal(reg.status, 201);
  const adminUser = await identityRepo.findUserById(reg.body.data.id);
  assert.ok(adminUser);
  adminUser.role = 'admin';

  // Admin login without MFA flags mfaEnrollmentRequired: true
  const adminLoginNoMfa = await jsonFetch(`${gwBase}/auth/login`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({
      email: 'ops.admin@example.com',
      password: 'AdminStrongPassword9!',
    }),
  });
  assert.equal(adminLoginNoMfa.status, 200);
  assert.equal(adminLoginNoMfa.body.data.user.role, 'admin');
  assert.equal(adminLoginNoMfa.body.data.user.mfaEnabled, false);
  assert.equal(adminLoginNoMfa.body.data.user.mfaEnrollmentRequired, true);
  const adminNoMfaCookie = extractCookieValue(adminLoginNoMfa.headers.get('set-cookie'), 'sr_access');
  assert.ok(adminNoMfaCookie);

  // All /admin/* endpoints must reject the admin session without MFA (403 MFA_REQUIRED)
  for (const adminPath of [
    '/admin/dashboard',
    '/admin/audit-logs',
    '/admin/feature-flags',
    '/admin/webhooks',
  ]) {
    const blocked = await jsonFetch(`${gwBase}${adminPath}`, {
      headers: {
        cookie: `sr_access=${encodeURIComponent(adminNoMfaCookie)}`,
      },
    });
    assert.equal(blocked.status, 403, `${adminPath} must reject admin without MFA`);
    assert.equal(blocked.body.code, 'MFA_REQUIRED', `${adminPath} must return MFA_REQUIRED code`);
  }

  // Spoofing x-saferoam-mfa-verified: true at the API Gateway must be stripped and rejected
  const spoofedGateway = await jsonFetch(`${gwBase}/admin/dashboard`, {
    headers: {
      cookie: `sr_access=${encodeURIComponent(adminNoMfaCookie)}`,
      'x-saferoam-mfa-verified': 'true',
    },
  });
  assert.equal(spoofedGateway.status, 403);
  assert.equal(spoofedGateway.body.code, 'MFA_REQUIRED');

  // Defense-in-depth: operations-service rejects direct HMAC-signed admin without mfaVerified
  const directSignedNoMfa = await jsonFetch(`${opBase}/admin/dashboard`, {
    headers: {
      'x-saferoam-internal-token': internalAuthSecret,
      ...signGatewayIdentityHeaders(
        { userId: adminUser.id, isAdmin: true, isDuress: false, mfaVerified: false },
        internalAuthSecret
      ),
    },
  });
  assert.equal(directSignedNoMfa.status, 403);
  assert.equal(directSignedNoMfa.body.code, 'MFA_REQUIRED');

  // Tampering x-saferoam-mfa-verified on an HMAC-signed payload must fail signature verification
  const tamperedHeaders = {
    'x-saferoam-internal-token': internalAuthSecret,
    ...signGatewayIdentityHeaders(
      { userId: adminUser.id, isAdmin: true, isDuress: false, mfaVerified: false },
      internalAuthSecret
    ),
    'x-saferoam-mfa-verified': 'true',
  };
  const tamperedRes = await jsonFetch(`${opBase}/admin/dashboard`, { headers: tamperedHeaders });
  assert.equal(tamperedRes.status, 403);
  assert.equal(tamperedRes.body.code, 'FORBIDDEN');

  // Admin enrolls & confirms MFA -> rotated cookie grants access to /admin/dashboard
  const enroll = await jsonFetch(`${gwBase}/auth/mfa/enroll`, {
    method: 'POST',
    headers: authHeaders(adminNoMfaCookie),
  });
  assert.equal(enroll.status, 200);

  const confirm = await jsonFetch(`${gwBase}/auth/mfa/confirm`, {
    method: 'POST',
    headers: authHeaders(adminNoMfaCookie),
    body: JSON.stringify({ totpCode: generateTotpCode(enroll.body.data.secret) }),
  });
  assert.equal(confirm.status, 200);
  const adminMfaCookie = extractCookieValue(confirm.headers.get('set-cookie'), 'sr_access');
  assert.ok(adminMfaCookie && adminMfaCookie !== adminNoMfaCookie);

  const adminOk = await jsonFetch(`${gwBase}/admin/dashboard`, {
    headers: { cookie: `sr_access=${encodeURIComponent(adminMfaCookie)}` },
  });
  assert.equal(adminOk.status, 200);

  // Admin cannot disable MFA even with valid password and TOTP
  const adminDisableDenied = await jsonFetch(`${gwBase}/auth/mfa/disable`, {
    method: 'POST',
    headers: authHeaders(adminMfaCookie),
    body: JSON.stringify({
      currentPassword: 'AdminStrongPassword9!',
      totpCode: generateTotpCode(enroll.body.data.secret),
    }),
  });
  assert.equal(adminDisableDenied.status, 403);

  // Covert duress login for an admin bypasses MFA prompt (no tip-off) but stays blocked from /admin/*
  const adminDuress = await jsonFetch(`${gwBase}/auth/login`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({
      email: 'ops.admin@example.com',
      password: 'AdminCovertDuress9!',
    }),
  });
  assert.equal(adminDuress.status, 200);
  const duressCookie = extractCookieValue(adminDuress.headers.get('set-cookie'), 'sr_access');
  assert.ok(duressCookie);

  const duressAdminBlocked = await jsonFetch(`${gwBase}/admin/dashboard`, {
    headers: { cookie: `sr_access=${encodeURIComponent(duressCookie)}` },
  });
  assert.equal(duressAdminBlocked.status, 403);
  assert.equal(duressAdminBlocked.body.code, 'MFA_REQUIRED');
});

test('MFA PWA wiring: local QR canvas rendering, MFA_REQUIRED challenge, recovery toggle, and re-auth disable', () => {
  const root = process.cwd();
  const card = fs.readFileSync(path.join(root, 'apps/web-client/src/components/MfaSettingsCard.tsx'), 'utf8');
  const api = fs.readFileSync(path.join(root, 'apps/web-client/src/lib/api.ts'), 'utf8');
  const app = [
    fs.readFileSync(path.join(root, 'apps/web-client/src/features/auth/AuthView.tsx'), 'utf8'),
    fs.readFileSync(path.join(root, 'apps/web-client/src/features/settings/SettingsView.tsx'), 'utf8'),
  ].join('\n');

  // Local QR rendering only (no external QR image service or raw HTML injection)
  assert.match(card, /import QRCode from 'qrcode'/);
  assert.match(card, /QRCode\.toCanvas\(/);
  assert.doesNotMatch(card, /dangerouslySetInnerHTML/);
  assert.doesNotMatch(card, /chart\.googleapis\.com|api\.qrserver\.com/i);
  assert.match(card, /\/auth\/mfa\/enroll/);
  assert.match(card, /\/auth\/mfa\/confirm/);
  assert.match(card, /\/auth\/mfa\/disable/);

  // API client surfaces structured error code/details and passes MFA proof on login
  assert.match(api, /code\?: string/);
  assert.match(api, /details\?: Record<string, unknown>/);
  assert.match(api, /totpCode\?: string/);
  assert.match(api, /recoveryCode\?: string/);

  // App handles MFA_REQUIRED challenge with authenticator/recovery toggle and mounts MfaSettingsCard
  assert.match(app, /MFA_REQUIRED/);
  assert.match(app, /mfaRequired/);
  assert.match(app, /MfaSettingsCard/);
  assert.match(app, /Authenticator code/);
  assert.match(app, /Recovery code/);
});
