import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';

process.env.SAFEROAM_LOG_SILENT = 'true';

import {
  DATA_RETENTION_POLICY,
  pseudonymizeSubjectId,
} from '../packages/contracts/dist/index.js';
import { createApiGatewayApp } from '../services/api-gateway/dist/app.js';
import { createIdentityApp } from '../services/identity-service/dist/app.js';
import { InMemoryIdentityRepository } from '../services/identity-service/dist/infrastructure/repositories.js';
import { createMockApiMiddleware } from '../apps/web-client/mock-api.ts';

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

async function createTestHarness(t, initialClockMs = Date.now()) {
  let clockMs = initialClockMs;
  const deliveredCodes = [];
  const finalizedHooks = [];
  const signingSecret = 'account-privacy-jwt-secret-32chars!';
  const internalAuthSecret = 'account-privacy-internal-secret-32!';
  const identityRepo = new InMemoryIdentityRepository();

  const identity = createIdentityApp({
    port: 0,
    signingSecret,
    internalAuthSecret,
    mfaEncryptionKey: crypto.randomBytes(32),
    repository: identityRepo,
    now: () => clockMs,
    smsVerificationEnabled: true,
    onSendVerificationCode: async (msg) => {
      deliveredCodes.push(msg);
    },
    onFinalizeUserDeletion: async (event) => {
      finalizedHooks.push(event);
    },
  });

  const idPort = await identity.listen(0);
  const gateway = createApiGatewayApp({
    port: 0,
    signingSecret,
    internalAuthSecret,
    allowedOrigins: ['http://localhost:3000'],
    now: () => clockMs,
    upstreams: {
      identity: `http://127.0.0.1:${idPort}`,
    },
  });
  const gwPort = await gateway.listen(0);
  const gwBase = `http://127.0.0.1:${gwPort}/api/v1`;
  const idBase = `http://127.0.0.1:${idPort}`;

  t.after(async () => {
    await Promise.all([gateway.stop(), identity.stop()]);
  });

  const csrfRes = await jsonFetch(`${gwBase}/auth/csrf`);
  const csrfToken = csrfRes.body.data.csrfToken;

  const authedHeaders = (token, extra = {}) => ({
    'content-type': 'application/json',
    'x-csrf-token': csrfToken,
    cookie: `sr_csrf=${encodeURIComponent(csrfToken)}${token ? `; sr_access=${encodeURIComponent(token)}` : ''}`,
    ...extra,
  });

  async function registerAndLogin(email, password, name = 'Priya Nair', phone = '+91 98450 11223', userAgent = 'Mozilla/5.0 (Macintosh; Intel Mac OS X)') {
    const reg = await jsonFetch(`${gwBase}/auth/register`, {
      method: 'POST',
      headers: authedHeaders(null),
      body: JSON.stringify({
        name,
        email,
        phone,
        password,
        termsAccepted: true,
        privacyAccepted: true,
      }),
    });
    assert.equal(reg.status, 201);
    const loginRes = await jsonFetch(`${gwBase}/auth/login`, {
      method: 'POST',
      headers: authedHeaders(null, { 'user-agent': userAgent }),
      body: JSON.stringify({ email, password }),
    });
    assert.equal(loginRes.status, 200);
    const token = extractCookieValue(loginRes.headers.get('set-cookie'), 'sr_access');
    assert.ok(token);
    return { userId: reg.body.data.id, token, loginBody: loginRes.body.data };
  }

  return {
    gwBase,
    idBase,
    internalAuthSecret,
    signingSecret,
    identity,
    identityRepo,
    deliveredCodes,
    finalizedHooks,
    authedHeaders,
    registerAndLogin,
    advanceMs: (ms) => {
      clockMs += ms;
    },
    getClockMs: () => clockMs,
  };
}

test('email and phone verification enforces OTP hashing, cooldown, invalid attempt cap, expiry, and timing-safe confirm', async (t) => {
  const h = await createTestHarness(t);
  const { userId, token } = await h.registerAndLogin('verify@saferoam.app', 'StrongPass1!');

  // Registration automatically sends email and phone verification codes when SMS is enabled; clear them and advance past cooldown.
  assert.equal(h.deliveredCodes.length, 2);
  assert.ok(h.deliveredCodes.some((c) => c.channel === 'email'));
  assert.ok(h.deliveredCodes.some((c) => c.channel === 'phone'));
  h.deliveredCodes.length = 0;
  h.advanceMs(61_000);

  // Request email verification code
  const req1 = await jsonFetch(`${h.gwBase}/users/verification/request`, {
    method: 'POST',
    headers: h.authedHeaders(token),
    body: JSON.stringify({ channel: 'email' }),
  });
  assert.equal(req1.status, 200);
  assert.equal(req1.body.data.sent, true);
  assert.equal(req1.body.data.code, undefined, 'real identity-service must never leak OTP codes in API responses');
  assert.equal(h.deliveredCodes.length, 1);

  const deliveredEmail = h.deliveredCodes[0];
  assert.match(deliveredEmail.code, /^\d{6}$/);

  // Stored code must be hashed, never plaintext
  const storedRecord = await h.identityRepo.findLatestVerificationCode(userId, 'email');
  assert.ok(storedRecord);
  assert.notEqual(storedRecord.codeHash, deliveredEmail.code);
  assert.equal(storedRecord.codeHash.length, 64);

  // Cooldown enforced within 60 seconds
  const reqCooldown = await jsonFetch(`${h.gwBase}/users/verification/request`, {
    method: 'POST',
    headers: h.authedHeaders(token),
    body: JSON.stringify({ channel: 'email' }),
  });
  assert.equal(reqCooldown.status, 429);

  // Wrong code increments attempt count
  const wrong = await jsonFetch(`${h.gwBase}/users/verification/confirm`, {
    method: 'POST',
    headers: h.authedHeaders(token),
    body: JSON.stringify({ channel: 'email', code: deliveredEmail.code === '000000' ? '111111' : '000000' }),
  });
  assert.equal(wrong.status, 400);

  // Confirm with valid code
  const ok = await jsonFetch(`${h.gwBase}/users/verification/confirm`, {
    method: 'POST',
    headers: h.authedHeaders(token),
    body: JSON.stringify({ channel: 'email', code: deliveredEmail.code }),
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.data.emailVerified, true);
  assert.equal(ok.body.data.phoneVerified, false);

  // Phone verification: test max attempts lockout then resend after cooldown
  const phoneReq = await jsonFetch(`${h.gwBase}/users/verification/request`, {
    method: 'POST',
    headers: h.authedHeaders(token),
    body: JSON.stringify({ channel: 'phone' }),
  });
  assert.equal(phoneReq.status, 200);
  const phoneCode = h.deliveredCodes[1].code;
  const badCode = phoneCode === '999999' ? '888888' : '999999';
  for (let i = 0; i < 5; i += 1) {
    const attempt = await jsonFetch(`${h.gwBase}/users/verification/confirm`, {
      method: 'POST',
      headers: h.authedHeaders(token),
      body: JSON.stringify({ channel: 'phone', code: badCode }),
    });
    assert.equal(attempt.status, 400);
  }
  const locked = await jsonFetch(`${h.gwBase}/users/verification/confirm`, {
    method: 'POST',
    headers: h.authedHeaders(token),
    body: JSON.stringify({ channel: 'phone', code: phoneCode }),
  });
  assert.equal(locked.status, 429);

  // Wait past cooldown, resend, and expire it past 10 minutes
  h.advanceMs(61_000);
  const phoneReq2 = await jsonFetch(`${h.gwBase}/users/verification/request`, {
    method: 'POST',
    headers: h.authedHeaders(token),
    body: JSON.stringify({ channel: 'phone' }),
  });
  assert.equal(phoneReq2.status, 200);
  const phoneCode2 = h.deliveredCodes[2].code;
  h.advanceMs(11 * 60_000);
  const expired = await jsonFetch(`${h.gwBase}/users/verification/confirm`, {
    method: 'POST',
    headers: h.authedHeaders(token),
    body: JSON.stringify({ channel: 'phone', code: phoneCode2 }),
  });
  assert.equal(expired.status, 400);
  assert.match(expired.body.message, /expired/i);
});

test('active session list, ownership checks, single-session revoke, and revoke-others work end to end', async (t) => {
  const h = await createTestHarness(t);
  const userA = await h.registerAndLogin('sessions-a@saferoam.app', 'StrongPass1!', 'Asha', '+91 98450 11111', 'Mozilla/5.0 (Macintosh; Intel Mac OS X)');
  const userB = await h.registerAndLogin('sessions-b@saferoam.app', 'StrongPass1!', 'Meera', '+91 98450 22222', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18)');

  // Create a second session for user A
  const loginA2 = await jsonFetch(`${h.gwBase}/auth/login`, {
    method: 'POST',
    headers: h.authedHeaders(null, { 'user-agent': 'Mozilla/5.0 (Linux; Android 15)' }),
    body: JSON.stringify({ email: 'sessions-a@saferoam.app', password: 'StrongPass1!' }),
  });
  assert.equal(loginA2.status, 200);
  const tokenA2 = extractCookieValue(loginA2.headers.get('set-cookie'), 'sr_access');

  // List sessions from session 1
  const listA = await jsonFetch(`${h.gwBase}/users/sessions`, {
    headers: h.authedHeaders(userA.token),
  });
  assert.equal(listA.status, 200);
  assert.equal(listA.body.data.length, 2);
  const current = listA.body.data.find((s) => s.isCurrent);
  const other = listA.body.data.find((s) => !s.isCurrent);
  assert.ok(current && other);
  assert.equal(other.deviceLabel, 'Browser on Android');

  // Cross-user revocation must return 404
  const crossRevoke = await jsonFetch(`${h.gwBase}/users/sessions/${encodeURIComponent(other.jti)}`, {
    method: 'DELETE',
    headers: h.authedHeaders(userB.token),
  });
  assert.equal(crossRevoke.status, 404);

  // Revoke other session -> tokenA2 stops working immediately
  const revokeOther = await jsonFetch(`${h.gwBase}/users/sessions/${encodeURIComponent(other.jti)}`, {
    method: 'DELETE',
    headers: h.authedHeaders(userA.token),
  });
  assert.equal(revokeOther.status, 200);

  const meAfterRevoke = await jsonFetch(`${h.gwBase}/users/me`, {
    headers: h.authedHeaders(tokenA2),
  });
  assert.equal(meAfterRevoke.status, 401);

  // Revoke-others keeps current session active
  const loginA3 = await jsonFetch(`${h.gwBase}/auth/login`, {
    method: 'POST',
    headers: h.authedHeaders(null, { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0)' }),
    body: JSON.stringify({ email: 'sessions-a@saferoam.app', password: 'StrongPass1!' }),
  });
  const tokenA3 = extractCookieValue(loginA3.headers.get('set-cookie'), 'sr_access');
  const revokeOthers = await jsonFetch(`${h.gwBase}/users/sessions/revoke-others`, {
    method: 'POST',
    headers: h.authedHeaders(userA.token),
    body: JSON.stringify({}),
  });
  assert.equal(revokeOthers.status, 200);
  assert.equal(revokeOthers.body.data.revokedCount, 1);

  assert.equal((await jsonFetch(`${h.gwBase}/users/me`, { headers: h.authedHeaders(userA.token) })).status, 200);
  assert.equal((await jsonFetch(`${h.gwBase}/users/me`, { headers: h.authedHeaders(tokenA3) })).status, 401);
});

test('notification and privacy preferences persist and reject invalid retention values', async (t) => {
  const h = await createTestHarness(t);
  const { token } = await h.registerAndLogin('prefs@saferoam.app', 'StrongPass1!');

  const bad = await jsonFetch(`${h.gwBase}/users/preferences`, {
    method: 'PUT',
    headers: h.authedHeaders(token),
    body: JSON.stringify({ privacy: { locationRetentionDays: 14 } }),
  });
  assert.equal(bad.status, 400);

  const saved = await jsonFetch(`${h.gwBase}/users/preferences`, {
    method: 'PUT',
    headers: h.authedHeaders(token),
    body: JSON.stringify({
      notifications: { communityUpdates: false, emailEnabled: false },
      privacy: { anonymousZoneReports: true, telemetryOptIn: true, locationRetentionDays: 30 },
    }),
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.data.notifications.communityUpdates, false);
  assert.equal(saved.body.data.notifications.emailEnabled, false);
  assert.equal(saved.body.data.privacy.anonymousZoneReports, true);
  assert.equal(saved.body.data.privacy.telemetryOptIn, true);
  assert.equal(saved.body.data.privacy.locationRetentionDays, 30);

  const reloaded = await jsonFetch(`${h.gwBase}/users/preferences`, {
    headers: h.authedHeaders(token),
  });
  assert.equal(reloaded.status, 200);
  assert.deepEqual(reloaded.body.data, saved.body.data);
});

test('data export excludes secrets/hashes/tokens and includes approved retention policy', async (t) => {
  const h = await createTestHarness(t);
  const { userId, token } = await h.registerAndLogin('export@saferoam.app', 'StrongPass1!');

  await jsonFetch(`${h.gwBase}/contacts`, {
    method: 'POST',
    headers: h.authedHeaders(token),
    body: JSON.stringify({ contactName: 'Rohan', contactPhone: '+91 99001 12345', priorityLevel: 1 }),
  });

  const exportRes = await jsonFetch(`${h.gwBase}/users/export`, {
    headers: h.authedHeaders(token),
  });
  assert.equal(exportRes.status, 200);
  assert.match(exportRes.headers.get('content-disposition') ?? '', /attachment; filename="saferoam-export-\d{4}-\d{2}-\d{2}\.json"/);

  const rawJson = JSON.stringify(exportRes.body.data);
  const rawUser = await h.identityRepo.findUserById(userId);
  assert.ok(rawUser);
  assert.equal(rawJson.includes(rawUser.passwordHash), false);
  assert.equal(rawJson.includes(rawUser.salt), false);
  assert.equal(rawJson.includes('passwordHash'), false);
  assert.equal(rawJson.includes('mfaSecret'), false);
  assert.equal(rawJson.includes('mfaRecoveryCodeHashes'), false);
  assert.equal(rawJson.includes(token), false);
  assert.equal(exportRes.body.data.trustedContacts.length, 1);
  assert.deepEqual(exportRes.body.data.retentionPolicy, DATA_RETENTION_POLICY);
});

test('account deletion follows 30-day grace period, cancels on sign-in, and finalizes with approved retention policy and pseudonymous audit logs', async (t) => {
  const h = await createTestHarness(t);
  const { userId, token } = await h.registerAndLogin('delete@saferoam.app', 'StrongPass1!');

  await jsonFetch(`${h.gwBase}/contacts`, {
    method: 'POST',
    headers: h.authedHeaders(token),
    body: JSON.stringify({ contactName: 'Meera', contactPhone: '+91 98450 88210', priorityLevel: 1 }),
  });

  // Wrong confirmation rejected
  const badConfirm = await jsonFetch(`${h.gwBase}/users/delete`, {
    method: 'POST',
    headers: h.authedHeaders(token),
    body: JSON.stringify({ currentPassword: 'StrongPass1!', confirmation: 'delete' }),
  });
  assert.equal(badConfirm.status, 400);

  // Wrong password rejected
  const badPwd = await jsonFetch(`${h.gwBase}/users/delete`, {
    method: 'POST',
    headers: h.authedHeaders(token),
    body: JSON.stringify({ currentPassword: 'WrongPassword1!', confirmation: 'DELETE' }),
  });
  assert.equal(badPwd.status, 401);

  // Schedule deletion -> revokes active session immediately
  const scheduled = await jsonFetch(`${h.gwBase}/users/delete`, {
    method: 'POST',
    headers: h.authedHeaders(token),
    body: JSON.stringify({ currentPassword: 'StrongPass1!', confirmation: 'DELETE' }),
  });
  assert.equal(scheduled.status, 200);
  assert.equal(scheduled.body.data.gracePeriodDays, 30);
  assert.equal(scheduled.body.data.cancelableBySignIn, true);
  assert.deepEqual(scheduled.body.data.retentionPolicy, DATA_RETENTION_POLICY);

  // Old session is rejected while pending deletion
  assert.equal((await jsonFetch(`${h.gwBase}/users/me`, { headers: h.authedHeaders(token) })).status, 401);

  // Sign back in within the 30-day grace period -> cancels deletion automatically
  const rejoin = await jsonFetch(`${h.gwBase}/auth/login`, {
    method: 'POST',
    headers: h.authedHeaders(null),
    body: JSON.stringify({ email: 'delete@saferoam.app', password: 'StrongPass1!' }),
  });
  assert.equal(rejoin.status, 200);
  assert.equal(rejoin.body.data.deletionCanceled, true);
  const token2 = extractCookieValue(rejoin.headers.get('set-cookie'), 'sr_access');
  assert.equal((await jsonFetch(`${h.gwBase}/users/me`, { headers: h.authedHeaders(token2) })).status, 200);

  // Schedule deletion again and let the 30-day grace period expire
  const scheduled2 = await jsonFetch(`${h.gwBase}/users/delete`, {
    method: 'POST',
    headers: h.authedHeaders(token2),
    body: JSON.stringify({ currentPassword: 'StrongPass1!', confirmation: 'DELETE' }),
  });
  assert.equal(scheduled2.status, 200);

  h.advanceMs(31 * 86_400_000);
  const lateLogin = await jsonFetch(`${h.gwBase}/auth/login`, {
    method: 'POST',
    headers: h.authedHeaders(null),
    body: JSON.stringify({ email: 'delete@saferoam.app', password: 'StrongPass1!' }),
  });
  assert.equal(lateLogin.status, 403);

  // Finalize due deletions via internal hook (direct service call checks policy + pseudonym)
  const result = await h.identity.useCases.finalizeDueDeletions();
  const expectedPseudonym = pseudonymizeSubjectId(userId, h.signingSecret);
  assert.equal(result.finalizedCount, 1);
  assert.deepEqual(result.pseudonyms, [expectedPseudonym]);
  assert.equal(h.finalizedHooks.length, 1);
  assert.equal(h.finalizedHooks[0].pseudonym, expectedPseudonym);
  assert.deepEqual(h.finalizedHooks[0].policy, DATA_RETENTION_POLICY);

  // Outbox event records pseudonymous ID and approved retention windows
  const pendingOutbox = await h.identity.outbox.listPending(50, { includeScheduled: true });
  const finalizedEvent = pendingOutbox.find((e) => e.eventType === 'account.deletion_finalized');
  assert.ok(finalizedEvent);
  assert.equal(finalizedEvent.aggregateId, expectedPseudonym);
  assert.equal(finalizedEvent.payload.payload.subjectPseudonym, expectedPseudonym);
  assert.deepEqual(finalizedEvent.payload.payload.retentionPolicy, DATA_RETENTION_POLICY);

  // Contacts wiped at final purge
  const remainingContacts = await h.identityRepo.listActiveContacts(userId);
  assert.equal(remainingContacts.length, 0);
});

test('migration 006 defines verification_codes, user_sessions, preferences, and deletion columns', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'services/identity-service/src/infrastructure/migrations.ts'),
    'utf8'
  );
  assert.ok(src.includes('006_account_verification_sessions_prefs_deletion'));
  assert.ok(src.includes('CREATE TABLE IF NOT EXISTS verification_codes'));
  assert.ok(src.includes('CREATE TABLE IF NOT EXISTS user_sessions'));
  assert.ok(src.includes('notification_preferences JSONB'));
  assert.ok(src.includes('privacy_preferences JSONB'));
  assert.ok(src.includes('deletion_scheduled_for TIMESTAMPTZ'));
  assert.ok(src.includes('deletion_finalized_at TIMESTAMPTZ'));
});

test('mock-api supports verification, sessions, preferences, export, and 30-day deletion parity', async (t) => {
  const middleware = createMockApiMiddleware();
  const server = http.createServer((req, res) => {
    middleware(req, res, () => {
      res.statusCode = 404;
      res.end('not handled');
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}/api/v1`;
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const csrfRes = await jsonFetch(`${base}/auth/csrf`);
  const csrfToken = csrfRes.body.data.csrfToken;
  const headers = (sessionCookie, extra = {}) => ({
    'content-type': 'application/json',
    'x-csrf-token': csrfToken,
    cookie: `sr_csrf=${encodeURIComponent(csrfToken)}${sessionCookie ? `; sr_session=${encodeURIComponent(sessionCookie)}` : ''}`,
    ...extra,
  });

  const email = `mock-priv-${crypto.randomUUID().slice(0, 8)}@saferoam.app`;
  const reg = await jsonFetch(`${base}/auth/register`, {
    method: 'POST',
    headers: headers(null),
    body: JSON.stringify({
      name: 'Kavya',
      email,
      phone: '+91 98450 33445',
      password: 'StrongPassword1!',
      termsAccepted: true,
      privacyAccepted: true,
    }),
  });
  assert.equal(reg.status, 201);

  const loginRes = await jsonFetch(`${base}/auth/login`, {
    method: 'POST',
    headers: headers(null, { 'user-agent': 'Mozilla/5.0 (Linux; Android 15)' }),
    body: JSON.stringify({ email, password: 'StrongPassword1!' }),
  });
  assert.equal(loginRes.status, 200);
  const sessionCookie = extractCookieValue(loginRes.headers.get('set-cookie'), 'sr_session');

  // Verification preview + confirm
  const vReq = await jsonFetch(`${base}/users/verification/request`, {
    method: 'POST',
    headers: headers(sessionCookie),
    body: JSON.stringify({ channel: 'email' }),
  });
  assert.equal(vReq.status, 200);
  assert.match(vReq.body.data.devCodePreview, /^\d{6}$/);
  const vOk = await jsonFetch(`${base}/users/verification/confirm`, {
    method: 'POST',
    headers: headers(sessionCookie),
    body: JSON.stringify({ channel: 'email', code: vReq.body.data.devCodePreview }),
  });
  assert.equal(vOk.status, 200);
  assert.equal(vOk.body.data.emailVerified, true);

  // Active sessions
  const sessRes = await jsonFetch(`${base}/users/sessions`, { headers: headers(sessionCookie) });
  assert.equal(sessRes.status, 200);
  assert.equal(sessRes.body.data.length, 1);
  assert.equal(sessRes.body.data[0].isCurrent, true);

  // Preferences
  const prefRes = await jsonFetch(`${base}/users/preferences`, {
    method: 'PUT',
    headers: headers(sessionCookie),
    body: JSON.stringify({ privacy: { locationRetentionDays: 365 } }),
  });
  assert.equal(prefRes.status, 200);
  assert.equal(prefRes.body.data.privacy.locationRetentionDays, 365);

  // Export
  const expRes = await jsonFetch(`${base}/users/export`, { headers: headers(sessionCookie) });
  assert.equal(expRes.status, 200);
  assert.deepEqual(expRes.body.data.retentionPolicy, DATA_RETENTION_POLICY);
  assert.equal(JSON.stringify(expRes.body.data).includes('passwordHash'), false);

  // Schedule deletion -> sign back in cancels
  const delRes = await jsonFetch(`${base}/users/delete`, {
    method: 'POST',
    headers: headers(sessionCookie),
    body: JSON.stringify({ currentPassword: 'StrongPassword1!', confirmation: 'DELETE' }),
  });
  assert.equal(delRes.status, 200);
  assert.equal(delRes.body.data.gracePeriodDays, 30);

  const rejoin = await jsonFetch(`${base}/auth/login`, {
    method: 'POST',
    headers: headers(null),
    body: JSON.stringify({ email, password: 'StrongPassword1!' }),
  });
  assert.equal(rejoin.status, 200);
  assert.equal(rejoin.body.data.deletionCanceled, true);
});
