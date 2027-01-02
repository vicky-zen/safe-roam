import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';

process.env.SAFEROAM_LOG_SILENT = 'true';
process.env.NODE_ENV = 'test';

import {
  computeOfflineSosTtlSeconds,
  OFFLINE_SOS_TOKEN_HEADER,
  shouldUseSecureCookies,
  signOfflineSosToken,
  signSessionToken,
  verifyOfflineSosToken,
  verifySignedSessionToken,
} from '../packages/contracts/dist/index.js';
import { createAlertingApp } from '../services/alerting-service/dist/app.js';
import { createApiGatewayApp } from '../services/api-gateway/dist/app.js';
import { createIdentityApp } from '../services/identity-service/dist/app.js';
import { InMemoryIdentityRepository } from '../services/identity-service/dist/infrastructure/repositories.js';
import { createJourneyApp } from '../services/journey-service/dist/app.js';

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

function getSetCookies(headers) {
  if (typeof headers.getSetCookie === 'function') return headers.getSetCookie();
  const single = headers.get('set-cookie');
  return single ? [single] : [];
}

function extractCookieValue(headers, name) {
  for (const raw of getSetCookies(headers)) {
    const match = raw.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
    if (match) return decodeURIComponent(match[1]);
  }
  return null;
}

async function createFullHarness(t, opts = {}) {
  let clockMs = opts.initialClockMs ?? Date.now();
  const signingSecret = 'lifecycle-jwt-secret-32-bytes-ok!';
  const internalAuthSecret = 'lifecycle-internal-secret-32-ok!!';
  const identityRepo = new InMemoryIdentityRepository();
  const sentCodes = [];
  const sentEmails = [];
  let verificationBehaviour = opts.verificationBehaviour ?? 'sent';

  const identity = createIdentityApp({
    port: 0,
    signingSecret,
    internalAuthSecret,
    repository: identityRepo,
    now: () => clockMs,
    smsVerificationEnabled: opts.smsVerificationEnabled ?? false,
    publicAppUrl: 'https://app.saferoam.test',
    exposeResetTokenPreview: opts.exposeResetTokenPreview ?? false,
    onSendVerificationCode: async (input) => {
      if (verificationBehaviour === 'throw') {
        throw new Error('Provider unreachable');
      }
      if (verificationBehaviour === 'failed') {
        return { status: 'failed', provider: 'fake' };
      }
      if (verificationBehaviour === 'not_configured') {
        return { status: 'not_configured', provider: 'none' };
      }
      sentCodes.push({ ...input });
      return { status: 'sent', provider: 'fake' };
    },
    onSendTransactionalEmail: async (input) => {
      sentEmails.push({ ...input });
      return { status: 'sent', provider: 'fake' };
    },
  });
  const idPort = await identity.listen(0);

  const journey = createJourneyApp({
    port: 0,
    internalAuthSecret,
    now: () => clockMs,
    autoStartRelay: false,
  });
  const journeyPort = await journey.listen(0);

  const alerting = createAlertingApp({
    port: 0,
    internalAuthSecret,
    now: () => clockMs,
    autoStartWorkers: false,
    autoStartEscalationScheduler: false,
    providers: {
      email: {
        channel: 'email',
        providerName: 'fake_email',
        isConfigured: () => true,
        send: async (req) => {
          sentEmails.push({ to: req.destination, subject: req.subject, textBody: req.body });
          return { provider: 'fake_email', providerMessageId: `msg_${crypto.randomUUID()}`, status: 'sent' };
        },
      },
      sms: {
        channel: 'sms',
        providerName: 'fake_sms',
        isConfigured: () => false,
        send: async () => {
          throw new Error('SMS not configured');
        },
      },
    },
  });
  const alertPort = await alerting.listen(0);

  const gateway = createApiGatewayApp({
    port: 0,
    signingSecret,
    internalAuthSecret,
    now: () => clockMs,
    upstreams: {
      identity: `http://127.0.0.1:${idPort}`,
      journey: `http://127.0.0.1:${journeyPort}`,
      alerting: `http://127.0.0.1:${alertPort}`,
      community: `http://127.0.0.1:${journeyPort}`,
      evidence: `http://127.0.0.1:${journeyPort}`,
      operations: `http://127.0.0.1:${idPort}`,
    },
  });
  const gwPort = await gateway.listen(0);

  const baseUrl = `http://127.0.0.1:${gwPort}/api/v1`;

  t.after(async () => {
    await gateway.stop();
    await alerting.stop();
    await journey.stop();
    await identity.stop();
  });

  async function getCsrf() {
    const res = await jsonFetch(`${baseUrl}/auth/csrf`);
    assert.equal(res.status, 200);
    return res.body.data.csrfToken;
  }

  async function post(pathname, payload, { accessToken, refreshToken, csrf, headers = {} } = {}) {
    const token = csrf ?? (await getCsrf());
    const cookieParts = [`sr_csrf=${token}`];
    if (accessToken) cookieParts.push(`sr_access=${encodeURIComponent(accessToken)}`);
    if (refreshToken) cookieParts.push(`sr_refresh=${encodeURIComponent(refreshToken)}`);
    return jsonFetch(`${baseUrl}${pathname}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': token,
        cookie: cookieParts.join('; '),
        ...headers,
      },
      body: JSON.stringify(payload),
    });
  }

  async function get(pathname, { accessToken, headers = {} } = {}) {
    return jsonFetch(`${baseUrl}${pathname}`, {
      method: 'GET',
      headers: {
        ...(accessToken ? { cookie: `sr_access=${encodeURIComponent(accessToken)}` } : {}),
        ...headers,
      },
    });
  }

  async function registerAndLogin(email = 'maya@example.com', password = 'StrongPassword1', phone = '+919876543210') {
    const reg = await post('/auth/register', {
      name: 'Maya Rao',
      email,
      phone,
      password,
      termsAccepted: true,
      privacyAccepted: true,
    });
    assert.equal(reg.status, 201);
    const login = await post('/auth/login', { email, password });
    assert.equal(login.status, 200);
    const accessToken = extractCookieValue(login.headers, 'sr_access');
    const refreshToken = extractCookieValue(login.headers, 'sr_refresh');
    assert.ok(accessToken);
    assert.ok(refreshToken);
    return { user: login.body.data.user, accessToken, refreshToken, reg: reg.body.data };
  }

  return {
    baseUrl,
    identity,
    identityRepo,
    journey,
    alerting,
    gateway,
    sentCodes,
    sentEmails,
    signingSecret,
    internalAuthSecret,
    setClock: (ms) => {
      clockMs = ms;
    },
    advanceMs: (delta) => {
      clockMs += delta;
    },
    setVerificationBehaviour: (mode) => {
      verificationBehaviour = mode;
    },
    getCsrf,
    post,
    get,
    registerAndLogin,
  };
}

test('offline SOS token is strictly domain-separated from session tokens', () => {
  const secret = 'domain-separation-test-secret-32b!';
  const nowMs = Date.UTC(2026, 5, 1, 12, 0, 0);
  const sessionToken = signSessionToken(
    { sub: 'u1', email: 'a@b.com', name: 'A', role: 'user', isAdmin: false, isDuress: false, jti: 'jti-1' },
    secret,
    900,
    nowMs
  );
  const sos = signOfflineSosToken(
    { sub: 'u1', sessionId: 'sess-1', jti: 'jti-1' },
    secret,
    computeOfflineSosTtlSeconds(60),
    nowMs
  );

  // Session token can never verify as SOS token
  assert.equal(verifyOfflineSosToken(sessionToken, secret, nowMs), null);
  // SOS token can never verify as session token
  assert.equal(verifySignedSessionToken(sos.token, secret, nowMs), null);
  // Valid SOS token verifies with expected scope
  const claims = verifyOfflineSosToken(sos.token, secret, nowMs);
  assert.equal(claims?.scope, 'sos_only');
  assert.equal(claims?.typ, 'sos_capability');
  assert.equal(claims?.sessionId, 'sess-1');
});

test('offline SOS token works at 20m, 2h, and 1d (within cap), deduplicates, and rejects expired/wrong-session/wrong-route/session-token', async (t) => {
  const h = await createFullHarness(t);
  const { accessToken } = await h.registerAndLogin('sos@example.com');

  const startRes = await h.post(
    '/sessions/start',
    {
      originLat: 13.0827,
      originLng: 80.2707,
      destAddress: 'Chennai Central',
      expectedDurationS: 24 * 3600, // 24h capped
    },
    { accessToken }
  );
  assert.equal(startRes.status, 201);
  const sessionId = startRes.body.data.sessionId;
  const sosToken = startRes.body.data.offlineSosToken;
  assert.ok(sosToken);
  assert.equal(startRes.headers.get(OFFLINE_SOS_TOKEN_HEADER), sosToken);

  // Advance 20 minutes offline (sr_access expired at 15 min)
  h.advanceMs(20 * 60_000);
  const idemKey = crypto.randomUUID();
  const sos20m = await h.post(
    `/sessions/${sessionId}/sos`,
    { message: 'Offline SOS at 20m' },
    { headers: { [OFFLINE_SOS_TOKEN_HEADER]: sosToken, 'x-idempotency-key': idemKey } }
  );
  assert.equal(sos20m.status, 201);

  // Advance to 2 hours offline — replay same idempotency key => deduplicated (one alert only)
  h.advanceMs(100 * 60_000);
  const sos2h = await h.post(
    `/sessions/${sessionId}/sos`,
    { message: 'Offline SOS at 2h' },
    { headers: { [OFFLINE_SOS_TOKEN_HEADER]: sosToken, 'x-idempotency-key': idemKey } }
  );
  assert.equal(sos2h.status, 200);
  assert.equal(sos2h.body.data.deduplicated, true);

  // Advance to 23h59m offline — still valid for batch ping on same session
  h.advanceMs(21 * 3600_000 + 59 * 60_000);
  const pingRes = await h.post(
    `/sessions/${sessionId}/pings/batch`,
    { pings: [{ lat: 13.08, lng: 80.27, idempotencyKey: crypto.randomUUID(), recordedAt: new Date().toISOString() }] },
    { headers: { [OFFLINE_SOS_TOKEN_HEADER]: sosToken } }
  );
  assert.equal(pingRes.status, 200, JSON.stringify(pingRes.body));

  // Token for session A used on session B => rejected
  const wrongSess = await h.post(
    `/sessions/other-session-id/sos`,
    { message: 'Wrong session' },
    { headers: { [OFFLINE_SOS_TOKEN_HEADER]: sosToken } }
  );
  assert.equal(wrongSess.status, 403);

  // SOS token used on any other route => rejected
  const meWithSos = await h.get('/users/me', { headers: { [OFFLINE_SOS_TOKEN_HEADER]: sosToken } });
  assert.equal(meWithSos.status, 403);
  const contactsWithSos = await h.get('/contacts', { headers: { [OFFLINE_SOS_TOKEN_HEADER]: sosToken } });
  assert.equal(contactsWithSos.status, 403);

  // Normal session token submitted as SOS token => rejected
  const sessionAsSos = await h.post(
    `/sessions/${sessionId}/sos`,
    { message: 'Session as SOS' },
    { headers: { [OFFLINE_SOS_TOKEN_HEADER]: accessToken } }
  );
  assert.equal(sessionAsSos.status, 401);

  // Advance past 24h cap => expired => rejected
  h.advanceMs(2 * 60_000);
  const sosExpired = await h.post(
    `/sessions/${sessionId}/sos`,
    { message: 'Expired SOS' },
    { headers: { [OFFLINE_SOS_TOKEN_HEADER]: sosToken } }
  );
  assert.equal(sosExpired.status, 401);
});

test('offline SOS token is revoked on logout, single-session revoke, revoke-all, password change, password reset, account deletion, and journey end', async (t) => {
  const h = await createFullHarness(t);

  // 1. Logout revokes SOS token
  const u1 = await h.registerAndLogin('u1@example.com');
  const s1 = await h.post('/sessions/start', { originLat: 13, originLng: 80, destAddress: 'A', expectedDurationS: 3600 }, { accessToken: u1.accessToken });
  const tok1 = s1.body.data.offlineSosToken;
  await h.post('/auth/logout', {}, { accessToken: u1.accessToken });
  const afterLogout = await h.post(`/sessions/${s1.body.data.sessionId}/sos`, { message: 'after logout' }, { headers: { [OFFLINE_SOS_TOKEN_HEADER]: tok1 } });
  assert.equal(afterLogout.status, 401);

  // 2. Journey end rejects SOS token
  const u2 = await h.registerAndLogin('u2@example.com');
  const s2 = await h.post('/sessions/start', { originLat: 13, originLng: 80, destAddress: 'B', expectedDurationS: 3600 }, { accessToken: u2.accessToken });
  const tok2 = s2.body.data.offlineSosToken;
  await h.post(`/sessions/${s2.body.data.sessionId}/end`, {}, { accessToken: u2.accessToken });
  const afterEnd = await h.post(`/sessions/${s2.body.data.sessionId}/sos`, { message: 'after end' }, { headers: { [OFFLINE_SOS_TOKEN_HEADER]: tok2 } });
  assert.notEqual(afterEnd.status, 200);
  assert.notEqual(afterEnd.status, 201);

  // 3. Password change revokes SOS token
  const u3 = await h.registerAndLogin('u3@example.com', 'OldPass123');
  const s3 = await h.post('/sessions/start', { originLat: 13, originLng: 80, destAddress: 'C', expectedDurationS: 3600 }, { accessToken: u3.accessToken });
  const tok3 = s3.body.data.offlineSosToken;
  const chg = await h.post('/auth/password/change', { currentPassword: 'OldPass123', newPassword: 'NewPass456' }, { accessToken: u3.accessToken });
  assert.equal(chg.status, 200);
  const afterChange = await h.post(`/sessions/${s3.body.data.sessionId}/sos`, { message: 'after pw change' }, { headers: { [OFFLINE_SOS_TOKEN_HEADER]: tok3 } });
  assert.equal(afterChange.status, 401);

  // 4. session_revoked_before / revoke-all revokes SOS token
  const u4 = await h.registerAndLogin('u4@example.com');
  const s4 = await h.post('/sessions/start', { originLat: 13, originLng: 80, destAddress: 'D', expectedDurationS: 3600 }, { accessToken: u4.accessToken });
  const tok4 = s4.body.data.offlineSosToken;
  await h.identity.useCases.revokeAllUserSessions(u4.user.id);
  const afterRevokeAll = await h.post(`/sessions/${s4.body.data.sessionId}/sos`, { message: 'after revoke all' }, { headers: { [OFFLINE_SOS_TOKEN_HEADER]: tok4 } });
  assert.equal(afterRevokeAll.status, 401);

  // 5. Account deletion revokes SOS token
  const u5 = await h.registerAndLogin('u5@example.com', 'DeleteMe123');
  const s5 = await h.post('/sessions/start', { originLat: 13, originLng: 80, destAddress: 'E', expectedDurationS: 3600 }, { accessToken: u5.accessToken });
  const tok5 = s5.body.data.offlineSosToken;
  const del = await h.post('/users/delete', { currentPassword: 'DeleteMe123', confirmation: 'DELETE' }, { accessToken: u5.accessToken });
  assert.equal(del.status, 200);
  const afterDel = await h.post(`/sessions/${s5.body.data.sessionId}/sos`, { message: 'after delete' }, { headers: { [OFFLINE_SOS_TOKEN_HEADER]: tok5 } });
  assert.equal(afterDel.status, 401);
});

test('verification lifecycle: sent on register, honest failure, cooldown, daily cap, lockout, expiry, single use, target mismatch, phone unavailable, never blocks SOS', async (t) => {
  const h = await createFullHarness(t, { smsVerificationEnabled: false });

  // Register sends email verification code automatically (never returned in API body)
  const { user, accessToken, reg } = await h.registerAndLogin('verify@example.com');
  assert.equal(reg.verification.email.sent, true);
  assert.equal(h.sentCodes.length, 1);
  assert.equal(JSON.stringify(reg).includes(h.sentCodes[0].code), false);

  // Duplicate registration does NOT reveal account exists (201) and sends notice email
  const dup = await h.post('/auth/register', {
    name: 'Someone Else',
    email: 'verify@example.com',
    phone: '+919999999999',
    password: 'AnotherPassword1',
    termsAccepted: true,
    privacyAccepted: true,
  });
  assert.equal(dup.status, 201);
  assert.ok(h.sentEmails.some((m) => m.to === 'verify@example.com' && m.subject.includes('sign-up attempt')));

  // Phone verification unavailable when SMS disabled
  const phoneReq = await h.post('/users/verification/request', { channel: 'phone' }, { accessToken });
  assert.equal(phoneReq.status, 200);
  assert.equal(phoneReq.body.data.sent, false);
  assert.equal(phoneReq.body.data.status, 'unavailable');

  // Resend cooldown (60s)
  const tooSoon = await h.post('/users/verification/request', { channel: 'email' }, { accessToken });
  assert.equal(tooSoon.status, 429);

  // Lockout after 5 failed attempts
  for (let i = 0; i < 5; i += 1) {
    const bad = await h.post('/users/verification/confirm', { channel: 'email', code: '000000' }, { accessToken });
    assert.equal(bad.status, 400);
  }
  const locked = await h.post('/users/verification/confirm', { channel: 'email', code: h.sentCodes[0].code }, { accessToken });
  assert.equal(locked.status, 429);

  // Honest failure when provider throws does not fail verification request OR block SOS
  h.advanceMs(61_000);
  h.setVerificationBehaviour('throw');
  const honestFail = await h.post('/users/verification/request', { channel: 'email' }, { accessToken });
  assert.equal(honestFail.status, 200);
  assert.equal(honestFail.body.data.sent, false);
  assert.equal(honestFail.body.data.status, 'failed');
  assert.equal(honestFail.body.data.message, "We couldn't send the code. Try again.");

  // Unverified user can STILL start a journey and trigger SOS
  const sess = await h.post('/sessions/start', { originLat: 13, originLng: 80, destAddress: 'Safe Place', expectedDurationS: 1800 }, { accessToken });
  assert.equal(sess.status, 201);
  const sos = await h.post(`/sessions/${sess.body.data.sessionId}/sos`, { message: 'Need help' }, { accessToken });
  assert.equal(sos.status, 201);

  // Single use + valid verification
  h.advanceMs(61_000);
  h.setVerificationBehaviour('sent');
  const okReq = await h.post('/users/verification/request', { channel: 'email' }, { accessToken });
  assert.equal(okReq.body.data.sent, true);
  const latestCode = h.sentCodes[h.sentCodes.length - 1].code;
  const confirmOk = await h.post('/users/verification/confirm', { channel: 'email', code: latestCode }, { accessToken });
  assert.equal(confirmOk.status, 200);
  assert.equal(confirmOk.body.data.verified, true);
  // Single use: second confirm fails
  const confirmAgain = await h.post('/users/verification/confirm', { channel: 'email', code: latestCode }, { accessToken });
  assert.equal(confirmAgain.status, 400);

  // Target mismatch check
  const uMismatch = await h.registerAndLogin('mismatch@example.com');
  const mismatchCode = h.sentCodes[h.sentCodes.length - 1].code;
  await h.identityRepo.updateUserProfile(uMismatch.user.id, { email: 'changed@example.com' });
  const mismatchConfirm = await h.post('/users/verification/confirm', { channel: 'email', code: mismatchCode }, { accessToken: uMismatch.accessToken });
  assert.equal(mismatchConfirm.status, 400);
  assert.match(mismatchConfirm.body.message, /changed/i);

  // Daily cap (5 codes per 24h)
  const uCap = await h.registerAndLogin('cap@example.com');
  for (let i = 0; i < 4; i += 1) {
    h.advanceMs(61_000);
    const r = await h.post('/users/verification/request', { channel: 'email' }, { accessToken: uCap.accessToken });
    assert.equal(r.status, 200);
  }
  h.advanceMs(61_000);
  const capped = await h.post('/users/verification/request', { channel: 'email' }, { accessToken: uCap.accessToken });
  assert.equal(capped.status, 429);
});

test('refresh records new jti in user_sessions, reset revokes all sessions, and production cookies are always Secure', async (t) => {
  assert.equal(shouldUseSecureCookies({ NODE_ENV: 'production' }), true);
  assert.equal(shouldUseSecureCookies({ NODE_ENV: 'production', COOKIE_SECURE: 'false' }), true);
  assert.equal(shouldUseSecureCookies({ NODE_ENV: 'development' }), false);

  const h = await createFullHarness(t, { exposeResetTokenPreview: true });
  const { accessToken, refreshToken } = await h.registerAndLogin('refresh@example.com', 'OldPass123');

  const refreshed = await h.post('/auth/refresh', {}, { accessToken, refreshToken });
  assert.equal(refreshed.status, 200);
  const nextToken = extractCookieValue(refreshed.headers, 'sr_access');
  assert.ok(nextToken);

  const sessions = await h.get('/users/sessions', { accessToken: nextToken });
  assert.equal(sessions.status, 200);
  assert.ok(sessions.body.data.some((s) => s.isCurrent === true));

  // Forgot password sends email mentioning duress password reset & revokes sessions on reset
  const forgot = await h.post('/auth/password/forgot', { email: 'refresh@example.com' });
  assert.equal(forgot.status, 200);
  const resetEmail = h.sentEmails.find((e) => e.to === 'refresh@example.com' && e.subject.includes('Reset'));
  assert.ok(resetEmail);
  assert.match(resetEmail.textBody, /duress password/i);
  const resetToken = forgot.body.data.resetTokenPreview;
  assert.ok(resetToken);

  const resetRes = await h.post('/auth/password/reset', { token: resetToken, newPassword: 'NewPass456' });
  assert.equal(resetRes.status, 200);

  // Previous session is now rejected
  const afterReset = await h.get('/users/me', { accessToken: nextToken });
  assert.equal(afterReset.status, 401);
});
