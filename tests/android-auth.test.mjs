import assert from 'node:assert/strict';
import test from 'node:test';

process.env.SAFEROAM_LOG_SILENT = 'true';
process.env.NODE_ENV = 'test';

import {
  ACCESS_TOKEN_TTL_SECONDS,
  generateTotpCode,
  OFFLINE_SOS_TOKEN_HEADER,
  REFRESH_TOKEN_TTL_SECONDS,
  verifySignedRefreshToken,
  verifySignedSessionToken,
} from '../packages/contracts/dist/index.js';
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

async function createAuthHarness(t, opts = {}) {
  let clockMs = opts.initialClockMs ?? Date.now();
  const signingSecret = 'android-auth-jwt-secret-32-bytes!';
  const internalAuthSecret = 'android-auth-internal-secret-32!!';
  const identityRepo = new InMemoryIdentityRepository();

  const identity = createIdentityApp({
    port: 0,
    signingSecret,
    internalAuthSecret,
    repository: identityRepo,
    now: () => clockMs,
    autoStartRelay: false,
    onSendVerificationCode: async () => ({ status: 'sent', provider: 'fake' }),
    onSendTransactionalEmail: async () => ({ status: 'sent', provider: 'fake' }),
  });
  const identityPort = await identity.listen(0);

  const journey = createJourneyApp({
    port: 0,
    internalAuthSecret,
    now: () => clockMs,
    autoStartRelay: false,
  });
  const journeyPort = await journey.listen(0);

  const gateway = createApiGatewayApp({
    port: 0,
    signingSecret,
    internalAuthSecret,
    now: () => clockMs,
    upstreams: {
      identity: `http://127.0.0.1:${identityPort}`,
      journey: `http://127.0.0.1:${journeyPort}`,
    },
  });
  const gatewayPort = await gateway.listen(0);
  const baseUrl = `http://127.0.0.1:${gatewayPort}`;

  t.after(async () => {
    await gateway.stop();
    await journey.stop();
    await identity.stop();
  });

  const androidHeaders = (bearerToken = null) => ({
    'content-type': 'application/json',
    'x-saferoam-client': 'android',
    ...(bearerToken ? { authorization: `Bearer ${bearerToken}` } : {}),
  });

  const registerAndLoginAndroid = async (extra = {}) => {
    const email = extra.email ?? 'android-user@example.com';
    const password = extra.password ?? 'SecurePass123';
    const reg = await jsonFetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: androidHeaders(),
      body: JSON.stringify({
        name: 'Android User',
        email,
        phone: '+919876543210',
        password,
        duressPassword: extra.duressPassword,
        termsAccepted: true,
        privacyAccepted: true,
      }),
    });
    assert.equal(reg.status, 201, `register failed: ${JSON.stringify(reg.body)}`);
    assert.equal(reg.body?.data?.accessToken, undefined, 'register must not issue a session accessToken');
    assert.equal(reg.body?.data?.refreshToken, undefined, 'register must not issue a session refreshToken');

    const login = await jsonFetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: androidHeaders(),
      body: JSON.stringify({
        email,
        password: extra.loginPassword ?? password,
      }),
    });
    assert.equal(login.status, 200, `login failed: ${JSON.stringify(login.body)}`);
    return login;
  };

  return {
    baseUrl,
    signingSecret,
    identityRepo,
    androidHeaders,
    registerAndLoginAndroid,
    advanceMs: (ms) => {
      clockMs += ms;
    },
    getNowMs: () => clockMs,
  };
}

test('Phase 1: Android native login returns bearer access and 30d refresh tokens with no cookies and completes full journey + SOS flow', async (t) => {
  const { baseUrl, signingSecret, androidHeaders, registerAndLoginAndroid } = await createAuthHarness(t);

  const login = await registerAndLoginAndroid();
  assert.equal(getSetCookies(login.headers).length, 0, 'Expected no Set-Cookie for native Android login');

  const accessToken = login.body?.data?.accessToken;
  const refreshToken = login.body?.data?.refreshToken;
  assert.equal(typeof accessToken, 'string');
  assert.equal(typeof refreshToken, 'string');

  const accessClaims = verifySignedSessionToken(accessToken, signingSecret);
  const refreshClaims = verifySignedRefreshToken(refreshToken, signingSecret);
  assert.ok(accessClaims);
  assert.ok(refreshClaims);
  assert.equal(accessClaims.exp - accessClaims.iat, ACCESS_TOKEN_TTL_SECONDS);
  assert.equal(refreshClaims.exp - refreshClaims.iat, REFRESH_TOKEN_TTL_SECONDS);
  assert.equal(refreshClaims.typ, 'refresh');
  assert.equal(refreshClaims.scope, 'refresh_only');

  // GET /users/me
  const me = await jsonFetch(`${baseUrl}/api/v1/users/me`, {
    method: 'GET',
    headers: androidHeaders(accessToken),
  });
  assert.equal(me.status, 200, `GET /users/me failed: ${JSON.stringify(me.body)}`);

  // POST /contacts
  const contact = await jsonFetch(`${baseUrl}/api/v1/contacts`, {
    method: 'POST',
    headers: androidHeaders(accessToken),
    body: JSON.stringify({
      contactName: 'Trusted Friend',
      contactPhone: '+919876543211',
      contactEmail: 'friend@example.com',
      priorityLevel: 1,
    }),
  });
  assert.equal(contact.status, 201, `POST /contacts failed: ${JSON.stringify(contact.body)}`);

  // Start journey
  const start = await jsonFetch(`${baseUrl}/api/v1/sessions/start`, {
    method: 'POST',
    headers: androidHeaders(accessToken),
    body: JSON.stringify({
      destination: 'Home',
      expectedDurationS: 1800,
      originLat: 13.0827,
      originLng: 80.2707,
    }),
  });
  assert.equal(start.status, 201, `POST /sessions/start failed: ${JSON.stringify(start.body)}`);
  const sessionId = start.body?.data?.sessionId ?? start.body?.data?.id;
  assert.ok(sessionId);

  // Ping
  const ping = await jsonFetch(`${baseUrl}/api/v1/sessions/${sessionId}/ping`, {
    method: 'POST',
    headers: androidHeaders(accessToken),
    body: JSON.stringify({ lat: 13.083, lng: 80.271, accuracyM: 12 }),
  });
  assert.equal(ping.status, 200, `POST /sessions/:id/ping failed: ${JSON.stringify(ping.body)}`);

  // SOS
  const sos = await jsonFetch(`${baseUrl}/api/v1/sessions/${sessionId}/sos`, {
    method: 'POST',
    headers: { ...androidHeaders(accessToken), 'x-idempotency-key': 'android-sos-repro-1' },
    body: JSON.stringify({ lat: 13.083, lng: 80.271, message: 'Emergency SOS test' }),
  });
  assert.equal(sos.status, 201, `POST /sessions/:id/sos failed: ${JSON.stringify(sos.body)}`);

  // Refresh using bearer refreshToken (no cookies)
  const refresh = await jsonFetch(`${baseUrl}/api/v1/auth/refresh`, {
    method: 'POST',
    headers: androidHeaders(refreshToken),
  });
  assert.equal(refresh.status, 200, `POST /auth/refresh failed: ${JSON.stringify(refresh.body)}`);
  assert.equal(getSetCookies(refresh.headers).length, 0, 'Expected no Set-Cookie on Android refresh');
  assert.equal(typeof refresh.body?.data?.accessToken, 'string');
  assert.equal(typeof refresh.body?.data?.refreshToken, 'string');
});

test('Phase 1 security: X-SafeRoam-Client: android cannot bypass CSRF with Cookie or Origin header', async (t) => {
  const { baseUrl } = await createAuthHarness(t);

  const withCookie = await jsonFetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-saferoam-client': 'android',
      cookie: 'sr_access=fake-cookie-token',
    },
    body: JSON.stringify({ email: 'a@example.com', password: 'Password123' }),
  });
  assert.equal(withCookie.status, 403, 'Expected 403 when Cookie header is present');

  const withOrigin = await jsonFetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-saferoam-client': 'android',
      origin: 'http://localhost:5173',
    },
    body: JSON.stringify({ email: 'a@example.com', password: 'Password123' }),
  });
  assert.equal(withOrigin.status, 403, 'Expected 403 when Origin header is present');
});

test('Phase 1 security: refresh token cannot be used as an access token', async (t) => {
  const { baseUrl, androidHeaders, registerAndLoginAndroid } = await createAuthHarness(t);
  const login = await registerAndLoginAndroid({ email: 'rt-as-at@example.com' });
  const refreshToken = login.body.data.refreshToken;

  const me = await jsonFetch(`${baseUrl}/api/v1/users/me`, {
    method: 'GET',
    headers: androidHeaders(refreshToken),
  });
  assert.equal(me.status, 401, 'Refresh token must be rejected as an access token on GET /users/me');

  const contact = await jsonFetch(`${baseUrl}/api/v1/contacts`, {
    method: 'POST',
    headers: androidHeaders(refreshToken),
    body: JSON.stringify({ contactName: 'Bad', contactPhone: '+919876543299', priorityLevel: 1 }),
  });
  assert.equal(contact.status, 401, 'Refresh token must be rejected as an access token on POST /contacts');
});

test('Phase 1 security: reusing an old single-use refresh token (>60s or after further rotation) revokes the whole session family', async (t) => {
  const { baseUrl, androidHeaders, registerAndLoginAndroid, advanceMs } = await createAuthHarness(t);
  const login = await registerAndLoginAndroid({ email: 'reuse@example.com' });
  const rt1 = login.body.data.refreshToken;

  // First refresh succeeds and rotates to at2 / rt2
  const r1 = await jsonFetch(`${baseUrl}/api/v1/auth/refresh`, {
    method: 'POST',
    headers: androidHeaders(rt1),
  });
  assert.equal(r1.status, 200);
  const at2 = r1.body.data.accessToken;
  const rt2 = r1.body.data.refreshToken;

  // Advance past the 60-second lost-response grace window
  advanceMs(65_000);

  // Reusing rt1 outside 60s MUST fail and revoke the whole session family
  const reuse = await jsonFetch(`${baseUrl}/api/v1/auth/refresh`, {
    method: 'POST',
    headers: androidHeaders(rt1),
  });
  assert.equal(reuse.status, 401, 'Reused refresh token past grace window must return 401');

  // The newest access token and refresh token from the same family must now be revoked too
  const meAfterReuse = await jsonFetch(`${baseUrl}/api/v1/users/me`, {
    method: 'GET',
    headers: androidHeaders(at2),
  });
  assert.equal(meAfterReuse.status, 401, 'Active access token in compromised family must be revoked');

  const r2AfterReuse = await jsonFetch(`${baseUrl}/api/v1/auth/refresh`, {
    method: 'POST',
    headers: androidHeaders(rt2),
  });
  assert.equal(r2AfterReuse.status, 401, 'Active refresh token in compromised family must be revoked');
});

test('Phase 1 grace window: lost refresh response retried within 60s returns same token pair; older reuse revokes', async (t) => {
  const { baseUrl, androidHeaders, registerAndLoginAndroid, advanceMs } = await createAuthHarness(t);
  const login = await registerAndLoginAndroid({ email: 'grace@example.com' });
  const rt1 = login.body.data.refreshToken;

  // First refresh rotates rt1 -> (at2, rt2)
  const r1 = await jsonFetch(`${baseUrl}/api/v1/auth/refresh`, {
    method: 'POST',
    headers: androidHeaders(rt1),
  });
  assert.equal(r1.status, 200);
  const at2 = r1.body.data.accessToken;
  const rt2 = r1.body.data.refreshToken;

  // Retry rt1 within 60s (simulating a lost response): must succeed with the SAME single chain
  advanceMs(30_000);
  const retry = await jsonFetch(`${baseUrl}/api/v1/auth/refresh`, {
    method: 'POST',
    headers: androidHeaders(rt1),
  });
  assert.equal(retry.status, 200, 'Immediate previous refresh token retried within 60s should recover');
  assert.equal(retry.body.data.refreshToken, rt2, 'Retry must return the same rotated refreshToken (no dual chain)');
  assert.equal(retry.body.data.accessToken, at2, 'Retry must return the same rotated accessToken');

  // Rotate forward rt2 -> (at3, rt3)
  const r2 = await jsonFetch(`${baseUrl}/api/v1/auth/refresh`, {
    method: 'POST',
    headers: androidHeaders(rt2),
  });
  assert.equal(r2.status, 200);
  const at3 = r2.body.data.accessToken;
  const rt3 = r2.body.data.refreshToken;

  // Now rt1 is older than immediately previous — even though total elapsed is <60s, reusing rt1 MUST revoke family!
  const staleReuse = await jsonFetch(`${baseUrl}/api/v1/auth/refresh`, {
    method: 'POST',
    headers: androidHeaders(rt1),
  });
  assert.equal(staleReuse.status, 401, 'Older refresh token reuse must return 401 even inside 60s');

  const meAfter = await jsonFetch(`${baseUrl}/api/v1/users/me`, {
    method: 'GET',
    headers: androidHeaders(at3),
  });
  assert.equal(meAfter.status, 401, 'Session family access token must be revoked on older reuse');

  const r3After = await jsonFetch(`${baseUrl}/api/v1/auth/refresh`, {
    method: 'POST',
    headers: androidHeaders(rt3),
  });
  assert.equal(r3After.status, 401, 'Session family refresh token must be revoked on older reuse');
});

test('Phase 1 concurrency: parallel refresh requests with same token return one identical rotated pair', async (t) => {
  const { baseUrl, androidHeaders, registerAndLoginAndroid } = await createAuthHarness(t);
  const login = await registerAndLoginAndroid({ email: 'parallel-refresh@example.com' });
  const rt1 = login.body.data.refreshToken;

  const [a, b] = await Promise.all([
    jsonFetch(`${baseUrl}/api/v1/auth/refresh`, { method: 'POST', headers: androidHeaders(rt1) }),
    jsonFetch(`${baseUrl}/api/v1/auth/refresh`, { method: 'POST', headers: androidHeaders(rt1) }),
  ]);
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  assert.equal(a.body.data.accessToken, b.body.data.accessToken);
  assert.equal(a.body.data.refreshToken, b.body.data.refreshToken);
});

test('Phase 1 native MFA: enroll, confirm, login, refresh, and disable return bearer tokens with no cookies', async (t) => {
  const { baseUrl, signingSecret, androidHeaders, registerAndLoginAndroid, getNowMs } =
    await createAuthHarness(t);
  const email = 'mfa-android@example.com';
  const password = 'MfaPassword123';
  const login = await registerAndLoginAndroid({ email, password });
  const initialAccess = login.body.data.accessToken;

  // Enroll MFA
  const enroll = await jsonFetch(`${baseUrl}/api/v1/auth/mfa/enroll`, {
    method: 'POST',
    headers: androidHeaders(initialAccess),
  });
  assert.equal(enroll.status, 200);
  const secret = enroll.body.data.secret;
  assert.ok(secret);

  // Confirm MFA -> native bearer tokens, no Set-Cookie, mfaVerified=true
  const confirm = await jsonFetch(`${baseUrl}/api/v1/auth/mfa/confirm`, {
    method: 'POST',
    headers: androidHeaders(initialAccess),
    body: JSON.stringify({ totpCode: generateTotpCode(secret, getNowMs()) }),
  });
  assert.equal(confirm.status, 200, `mfa confirm failed: ${JSON.stringify(confirm.body)}`);
  assert.equal(getSetCookies(confirm.headers).length, 0);
  assert.equal(confirm.body.data.mfaEnabled, true);
  assert.equal(typeof confirm.body.data.accessToken, 'string');
  assert.equal(typeof confirm.body.data.refreshToken, 'string');
  assert.equal(verifySignedSessionToken(confirm.body.data.accessToken, signingSecret)?.mfaVerified, true);

  // Old pre-MFA access token must be revoked
  const oldMe = await jsonFetch(`${baseUrl}/api/v1/users/me`, {
    method: 'GET',
    headers: androidHeaders(initialAccess),
  });
  assert.equal(oldMe.status, 401);

  // Native MFA login without TOTP code must fail
  const loginNoTotp = await jsonFetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: androidHeaders(),
    body: JSON.stringify({ email, password }),
  });
  assert.equal(loginNoTotp.status, 401);

  // Native MFA login with valid TOTP code returns bearer tokens with no cookies
  const mfaLogin = await jsonFetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: androidHeaders(),
    body: JSON.stringify({ email, password, totpCode: generateTotpCode(secret, getNowMs()) }),
  });
  assert.equal(mfaLogin.status, 200);
  assert.equal(getSetCookies(mfaLogin.headers).length, 0);
  assert.equal(verifySignedSessionToken(mfaLogin.body.data.accessToken, signingSecret)?.mfaVerified, true);

  // Refresh preserves mfaVerified=true
  const mfaRefresh = await jsonFetch(`${baseUrl}/api/v1/auth/refresh`, {
    method: 'POST',
    headers: androidHeaders(mfaLogin.body.data.refreshToken),
  });
  assert.equal(mfaRefresh.status, 200);
  assert.equal(verifySignedSessionToken(mfaRefresh.body.data.accessToken, signingSecret)?.mfaVerified, true);

  // Disable MFA -> native bearer tokens, no Set-Cookie, mfaVerified=false
  const disable = await jsonFetch(`${baseUrl}/api/v1/auth/mfa/disable`, {
    method: 'POST',
    headers: androidHeaders(mfaRefresh.body.data.accessToken),
    body: JSON.stringify({
      currentPassword: password,
      totpCode: generateTotpCode(secret, getNowMs()),
    }),
  });
  assert.equal(disable.status, 200, `mfa disable failed: ${JSON.stringify(disable.body)}`);
  assert.equal(getSetCookies(disable.headers).length, 0);
  assert.equal(disable.body.data.mfaEnabled, false);
  assert.equal(typeof disable.body.data.accessToken, 'string');
  assert.equal(typeof disable.body.data.refreshToken, 'string');
  assert.equal(verifySignedSessionToken(disable.body.data.accessToken, signingSecret)?.mfaVerified, false);
});

test('Phase 1 security: expired refresh token (>30d) is rejected', async (t) => {
  const { baseUrl, androidHeaders, registerAndLoginAndroid, advanceMs } = await createAuthHarness(t);
  const login = await registerAndLoginAndroid({ email: 'expired-rt@example.com' });
  const rt = login.body.data.refreshToken;

  advanceMs((REFRESH_TOKEN_TTL_SECONDS + 60) * 1000);

  const res = await jsonFetch(`${baseUrl}/api/v1/auth/refresh`, {
    method: 'POST',
    headers: androidHeaders(rt),
  });
  assert.equal(res.status, 401, 'Expired refresh token must return 401');
});

test('Phase 1 security: logout (even with expired access token), password change, account deletion, revoke-session, and suspension all block refresh', async (t) => {
  const { baseUrl, identityRepo, androidHeaders, registerAndLoginAndroid, advanceMs } =
    await createAuthHarness(t);

  // 1) Logout with expired access token still revokes session & refresh token
  const logoutLogin = await registerAndLoginAndroid({ email: 'logout-exp@example.com' });
  const expAccess = logoutLogin.body.data.accessToken;
  const logoutRt = logoutLogin.body.data.refreshToken;
  advanceMs((ACCESS_TOKEN_TTL_SECONDS + 60) * 1000);
  const logoutRes = await jsonFetch(`${baseUrl}/api/v1/auth/logout`, {
    method: 'POST',
    headers: androidHeaders(expAccess),
    body: JSON.stringify({ refreshToken: logoutRt }),
  });
  assert.equal(logoutRes.status, 200);
  assert.equal(getSetCookies(logoutRes.headers).length, 0, 'Expected no Set-Cookie on native logout');
  const rtAfterLogout = await jsonFetch(`${baseUrl}/api/v1/auth/refresh`, {
    method: 'POST',
    headers: androidHeaders(logoutRt),
  });
  assert.equal(rtAfterLogout.status, 401, 'Refresh must be blocked after logout with expired access token');

  // 2) Password change blocks refresh
  const pwLogin = await registerAndLoginAndroid({ email: 'pwchange@example.com', password: 'Password123' });
  const pwChange = await jsonFetch(`${baseUrl}/api/v1/auth/password/change`, {
    method: 'POST',
    headers: androidHeaders(pwLogin.body.data.accessToken),
    body: JSON.stringify({ currentPassword: 'Password123', newPassword: 'NewPassword456' }),
  });
  assert.equal(pwChange.status, 200);
  const rtAfterPw = await jsonFetch(`${baseUrl}/api/v1/auth/refresh`, {
    method: 'POST',
    headers: androidHeaders(pwLogin.body.data.refreshToken),
  });
  assert.equal(rtAfterPw.status, 401, 'Refresh must be blocked after password change');

  // 3) Revoke-session blocks refresh
  const revLogin = await registerAndLoginAndroid({ email: 'revsession@example.com', password: 'Password123' });
  const sessionsRes = await jsonFetch(`${baseUrl}/api/v1/users/sessions`, {
    method: 'GET',
    headers: androidHeaders(revLogin.body.data.accessToken),
  });
  assert.equal(sessionsRes.status, 200);
  const sid = sessionsRes.body.data[0]?.jti;
  assert.ok(sid);
  const revRes = await jsonFetch(`${baseUrl}/api/v1/users/sessions/${encodeURIComponent(sid)}`, {
    method: 'DELETE',
    headers: androidHeaders(revLogin.body.data.accessToken),
  });
  assert.equal(revRes.status, 200);
  const rtAfterRev = await jsonFetch(`${baseUrl}/api/v1/auth/refresh`, {
    method: 'POST',
    headers: androidHeaders(revLogin.body.data.refreshToken),
  });
  assert.equal(rtAfterRev.status, 401, 'Refresh must be blocked after session revoke');

  // 4) Account deletion blocks refresh
  const delLogin = await registerAndLoginAndroid({ email: 'delete@example.com', password: 'Password123' });
  const delRes = await jsonFetch(`${baseUrl}/api/v1/users/delete`, {
    method: 'POST',
    headers: androidHeaders(delLogin.body.data.accessToken),
    body: JSON.stringify({ currentPassword: 'Password123', confirmation: 'DELETE' }),
  });
  assert.equal(delRes.status, 200);
  const rtAfterDel = await jsonFetch(`${baseUrl}/api/v1/auth/refresh`, {
    method: 'POST',
    headers: androidHeaders(delLogin.body.data.refreshToken),
  });
  assert.equal(rtAfterDel.status, 401, 'Refresh must be blocked after account deletion');

  // 5) Suspension blocks refresh
  const suspLogin = await registerAndLoginAndroid({ email: 'suspended@example.com', password: 'Password123' });
  await identityRepo.setUserSuspended(suspLogin.body.data.user.id, true, 'policy violation');
  const rtAfterSusp = await jsonFetch(`${baseUrl}/api/v1/auth/refresh`, {
    method: 'POST',
    headers: androidHeaders(suspLogin.body.data.refreshToken),
  });
  assert.ok(
    rtAfterSusp.status === 401 || rtAfterSusp.status === 403,
    `Refresh must be blocked after suspension, got ${rtAfterSusp.status}`
  );
});

test('Phase 1 emergency: SOS succeeds with expired access token and failed refresh using offline SOS token', async (t) => {
  const { baseUrl, androidHeaders, registerAndLoginAndroid, advanceMs } = await createAuthHarness(t);
  const login = await registerAndLoginAndroid({ email: 'offline-sos-android@example.com' });
  const accessToken = login.body.data.accessToken;

  const start = await jsonFetch(`${baseUrl}/api/v1/sessions/start`, {
    method: 'POST',
    headers: androidHeaders(accessToken),
    body: JSON.stringify({
      destination: 'Office',
      expectedDurationS: 3600,
      originLat: 13.0827,
      originLng: 80.2707,
    }),
  });
  assert.equal(start.status, 201);
  const sessionId = start.body.data.sessionId ?? start.body.data.id;
  const offlineSosToken =
    start.headers.get(OFFLINE_SOS_TOKEN_HEADER) ?? start.body.data.offlineSosToken;
  assert.ok(offlineSosToken, 'Expected offline SOS token on journey start');

  // Expire access token beyond 15 minutes
  advanceMs((ACCESS_TOKEN_TTL_SECONDS + 120) * 1000);

  // Confirm expired access token fails
  const expiredSos = await jsonFetch(`${baseUrl}/api/v1/sessions/${sessionId}/sos`, {
    method: 'POST',
    headers: { ...androidHeaders(accessToken), 'x-idempotency-key': 'offline-sos-android-1' },
    body: JSON.stringify({ lat: 13.083, lng: 80.271, message: 'SOS offline fallback' }),
  });
  assert.equal(expiredSos.status, 401);

  // Simulate failed refresh (invalid refresh token)
  const failedRefresh = await jsonFetch(`${baseUrl}/api/v1/auth/refresh`, {
    method: 'POST',
    headers: androidHeaders('invalid.refresh.token'),
  });
  assert.equal(failedRefresh.status, 401);

  // Fallback to offline SOS token MUST succeed
  const fallbackSos = await jsonFetch(`${baseUrl}/api/v1/sessions/${sessionId}/sos`, {
    method: 'POST',
    headers: {
      ...androidHeaders(),
      [OFFLINE_SOS_TOKEN_HEADER]: offlineSosToken,
      'x-idempotency-key': 'offline-sos-android-1',
    },
    body: JSON.stringify({ lat: 13.083, lng: 80.271, message: 'SOS offline fallback' }),
  });
  assert.equal(fallbackSos.status, 201, `Offline SOS fallback failed: ${JSON.stringify(fallbackSos.body)}`);
});

test('Phase 1 covert duress: Android duress login stays indistinguishable and preserves isDuress on refresh', async (t) => {
  const { baseUrl, signingSecret, androidHeaders, registerAndLoginAndroid } = await createAuthHarness(t);

  const normalLogin = await registerAndLoginAndroid({
    email: 'normal-android@example.com',
    password: 'NormalPass123',
    duressPassword: 'DuressPass456',
  });
  const duressLogin = await jsonFetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: androidHeaders(),
    body: JSON.stringify({ email: 'normal-android@example.com', password: 'DuressPass456' }),
  });
  assert.equal(duressLogin.status, 200);
  assert.deepEqual(Object.keys(duressLogin.body.data).sort(), Object.keys(normalLogin.body.data).sort());
  assert.equal(typeof duressLogin.body?.data?.accessToken, 'string');
  assert.equal(typeof duressLogin.body?.data?.refreshToken, 'string');

  const refresh = await jsonFetch(`${baseUrl}/api/v1/auth/refresh`, {
    method: 'POST',
    headers: androidHeaders(duressLogin.body.data.refreshToken),
  });
  assert.equal(refresh.status, 200);
  const claims = verifySignedSessionToken(refresh.body.data.accessToken, signingSecret);
  assert.ok(claims, 'Expected valid refreshed access token');
  assert.equal(claims.isDuress, true, 'Duress flag must persist after Android token refresh');
});

test('Phase 1 multi-instance: two identity-service instances sharing one DB handle parallel refresh, cross-instance retry, restart retry, and >60s reuse', async (t) => {
  let clockMs = Date.now();
  const signingSecret = 'multi-instance-jwt-secret-32-byt!';
  const internalAuthSecret = 'multi-instance-internal-secret-3!';
  const sharedRepo = new InMemoryIdentityRepository();

  const startIdentity = async () => {
    const app = createIdentityApp({
      port: 0,
      signingSecret,
      internalAuthSecret,
      repository: sharedRepo,
      now: () => clockMs,
      autoStartRelay: false,
      onSendVerificationCode: async () => ({ status: 'sent', provider: 'fake' }),
      onSendTransactionalEmail: async () => ({ status: 'sent', provider: 'fake' }),
    });
    const port = await app.listen(0);
    return { app, url: `http://127.0.0.1:${port}` };
  };

  const instA = await startIdentity();
  const instB = await startIdentity();
  let instC = null;
  t.after(async () => {
    await instA.app.stop().catch(() => undefined);
    await instB.app.stop().catch(() => undefined);
    if (instC) await instC.app.stop().catch(() => undefined);
  });

  const androidHeaders = (bearer = null) => ({
    'content-type': 'application/json',
    'x-saferoam-client': 'android',
    ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
  });

  // Register & login on instance A
  const reg = await jsonFetch(`${instA.url}/auth/register`, {
    method: 'POST',
    headers: androidHeaders(),
    body: JSON.stringify({
      name: 'Replica User',
      email: 'replica@example.com',
      phone: '+919876543210',
      password: 'ReplicaPass123',
      termsAccepted: true,
      privacyAccepted: true,
    }),
  });
  assert.equal(reg.status, 201);

  const login = await jsonFetch(`${instA.url}/auth/login`, {
    method: 'POST',
    headers: androidHeaders(),
    body: JSON.stringify({ email: 'replica@example.com', password: 'ReplicaPass123' }),
  });
  assert.equal(login.status, 200);
  const rt1 = login.body.data.refreshToken;

  // 1) Parallel refresh across instance A and instance B returns ONE identical token pair
  const [parA, parB] = await Promise.all([
    jsonFetch(`${instA.url}/auth/refresh`, { method: 'POST', headers: androidHeaders(rt1) }),
    jsonFetch(`${instB.url}/auth/refresh`, { method: 'POST', headers: androidHeaders(rt1) }),
  ]);
  assert.equal(parA.status, 200);
  assert.equal(parB.status, 200);
  assert.equal(parA.body.data.accessToken, parB.body.data.accessToken);
  assert.equal(parA.body.data.refreshToken, parB.body.data.refreshToken);
  const at2 = parA.body.data.accessToken;
  const rt2 = parA.body.data.refreshToken;

  // 2) Retry on the other instance (B) within 60s returns the exact same token pair
  clockMs += 20_000;
  const crossRetry = await jsonFetch(`${instB.url}/auth/refresh`, {
    method: 'POST',
    headers: androidHeaders(rt1),
  });
  assert.equal(crossRetry.status, 200);
  assert.equal(crossRetry.body.data.accessToken, at2);
  assert.equal(crossRetry.body.data.refreshToken, rt2);

  // 3) Restart: stop A & B, start brand-new instance C backed by sharedRepo, retry rt1 within 60s
  await instA.app.stop();
  await instB.app.stop();
  instC = await startIdentity();
  clockMs += 20_000; // total +40s (<60s)
  const restartRetry = await jsonFetch(`${instC.url}/auth/refresh`, {
    method: 'POST',
    headers: androidHeaders(rt1),
  });
  assert.equal(restartRetry.status, 200);
  assert.equal(restartRetry.body.data.accessToken, at2);
  assert.equal(restartRetry.body.data.refreshToken, rt2);

  // 4) Reuse after 60s on instance C MUST fail and revoke the whole session family
  clockMs += 25_000; // total +65s (>60s)
  const lateReuse = await jsonFetch(`${instC.url}/auth/refresh`, {
    method: 'POST',
    headers: androidHeaders(rt1),
  });
  assert.equal(lateReuse.status, 401);

  const meAfter = await jsonFetch(`${instC.url}/users/me`, {
    method: 'GET',
    headers: androidHeaders(at2),
  });
  assert.equal(meAfter.status, 401, 'Access token in revoked family must fail after >60s reuse');

  const rt2After = await jsonFetch(`${instC.url}/auth/refresh`, {
    method: 'POST',
    headers: androidHeaders(rt2),
  });
  assert.equal(rt2After.status, 401, 'Rotated refresh token in revoked family must fail after >60s reuse');
});
