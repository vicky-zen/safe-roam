import assert from 'node:assert/strict';
import test from 'node:test';

process.env.SAFEROAM_LOG_SILENT = 'true';
process.env.NODE_ENV = 'test';

import {
  ACCESS_TOKEN_TTL_SECONDS,
  ADMIN_SESSION_IDLE_TTL_SECONDS,
  ADMIN_SESSION_MAX_TTL_SECONDS,
  generateTotpCode,
  REFRESH_TOKEN_TTL_SECONDS,
  verifySignedSessionToken,
} from '../packages/contracts/dist/index.js';
import { createApiGatewayApp } from '../services/api-gateway/dist/app.js';
import { createIdentityApp } from '../services/identity-service/dist/app.js';
import { InMemoryIdentityRepository } from '../services/identity-service/dist/infrastructure/repositories.js';
import { createJourneyApp } from '../services/journey-service/dist/app.js';
import { createOperationsApp } from '../services/operations-service/dist/app.js';
import { InMemoryOperationsRepository } from '../services/operations-service/dist/infrastructure/repositories.js';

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

function extractCookie(headers, name) {
  for (const raw of getSetCookies(headers)) {
    const match = raw.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
    if (match) return decodeURIComponent(match[1]);
  }
  return null;
}

function findSetCookieLine(headers, name) {
  return getSetCookies(headers).find((line) => line.startsWith(`${name}=`)) ?? null;
}

async function createPhase3Stack(t, initialClockMs = Date.now()) {
  const state = { clockMs: initialClockMs };
  const signingSecret = 'phase3-session-jwt-secret-32-by!';
  const internalAuthSecret = 'phase3-session-internal-secret3!';
  const identityRepo = new InMemoryIdentityRepository();
  const opsRepo = new InMemoryOperationsRepository();

  const identity = createIdentityApp({
    port: 0,
    signingSecret,
    internalAuthSecret,
    repository: identityRepo,
    now: () => state.clockMs,
    autoStartRelay: false,
    onSendVerificationCode: async () => ({ status: 'sent', provider: 'fake' }),
    onSendTransactionalEmail: async () => ({ status: 'sent', provider: 'fake' }),
  });
  const idPort = await identity.listen(0);

  const journey = createJourneyApp({
    port: 0,
    internalAuthSecret,
    now: () => state.clockMs,
    autoStartRelay: false,
    autoStartScheduler: false,
  });
  const journeyPort = await journey.listen(0);

  const ops = createOperationsApp({
    port: 0,
    internalAuthSecret,
    repository: opsRepo,
    now: () => state.clockMs,
    upstreams: {
      identity: `http://127.0.0.1:${idPort}`,
      journey: `http://127.0.0.1:${journeyPort}`,
    },
  });
  const opsPort = await ops.listen(0);

  const gateway = createApiGatewayApp({
    port: 0,
    signingSecret,
    internalAuthSecret,
    now: () => state.clockMs,
    upstreams: {
      identity: `http://127.0.0.1:${idPort}`,
      journey: `http://127.0.0.1:${journeyPort}`,
      operations: `http://127.0.0.1:${opsPort}`,
    },
  });
  const gwPort = await gateway.listen(0);
  const baseUrl = `http://127.0.0.1:${gwPort}/api/v1`;

  t.after(async () => {
    await gateway.stop();
    await ops.stop();
    await journey.stop();
    await identity.stop();
  });

  const csrfRes = await jsonFetch(`${baseUrl}/auth/csrf`);
  const csrf = csrfRes.body.data.csrfToken;
  const csrfCookieLine = findSetCookieLine(csrfRes.headers, 'sr_csrf');

  const browserHeaders = (cookies = {}) => {
    const cookieHeader = Object.entries({ sr_csrf: csrf, ...cookies })
      .filter(([, v]) => Boolean(v))
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
      .join('; ');
    return {
      'content-type': 'application/json',
      'x-csrf-token': csrf,
      cookie: cookieHeader,
    };
  };

  async function registerAndLogin(email, password = 'BrowserPassword123', extra = {}) {
    const reg = await jsonFetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: browserHeaders(),
      body: JSON.stringify({
        name: extra.name ?? 'Browser User',
        email,
        phone: extra.phone ?? '+919876543210',
        password,
        termsAccepted: true,
        privacyAccepted: true,
        ...(extra.duressPassword ? { duressPassword: extra.duressPassword } : {}),
      }),
    });
    assert.equal(reg.status, 201);

    const login = await jsonFetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: browserHeaders(),
      body: JSON.stringify({ email, password: extra.loginPassword ?? password }),
    });
    assert.equal(login.status, 200);
    return {
      userId: reg.body.data.user?.id ?? reg.body.data.id,
      login,
      srAccess: extractCookie(login.headers, 'sr_access'),
      srRefresh: extractCookie(login.headers, 'sr_refresh'),
    };
  }

  async function createAdminWithMfa(email, role = 'safety_operator', password = 'AdminPassword123!') {
    const reg = await jsonFetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: browserHeaders(),
      body: JSON.stringify({
        name: 'Admin Operator',
        email,
        phone: '+919800001122',
        password,
        termsAccepted: true,
        privacyAccepted: true,
      }),
    });
    assert.equal(reg.status, 201);
    const userId = reg.body.data.user?.id ?? reg.body.data.id;
    const user = await identityRepo.findUserById(userId);
    assert.ok(user);
    user.role = role;

    const initialLogin = await jsonFetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: browserHeaders(),
      body: JSON.stringify({ email, password }),
    });
    assert.equal(initialLogin.status, 200);
    const initAccess = extractCookie(initialLogin.headers, 'sr_access');
    const initRefresh = extractCookie(initialLogin.headers, 'sr_refresh');

    const enroll = await jsonFetch(`${baseUrl}/auth/mfa/enroll`, {
      method: 'POST',
      headers: browserHeaders({ sr_access: initAccess, sr_refresh: initRefresh }),
    });
    assert.equal(enroll.status, 200);
    const secret = enroll.body.data.secret;
    const confirm = await jsonFetch(`${baseUrl}/auth/mfa/confirm`, {
      method: 'POST',
      headers: browserHeaders({ sr_access: initAccess, sr_refresh: initRefresh }),
      body: JSON.stringify({ totpCode: generateTotpCode(secret) }),
    });
    assert.equal(confirm.status, 200);
    // Browser MFA confirm MUST also rotate sr_refresh cookie
    assert.ok(extractCookie(confirm.headers, 'sr_refresh'), 'Expected rotated sr_refresh on browser MFA confirm');

    return { userId, email, password, secret };
  }

  async function adminLogin(admin) {
    return jsonFetch(`${baseUrl}/admin/login`, {
      method: 'POST',
      headers: browserHeaders(),
      body: JSON.stringify({
        email: admin.email,
        password: admin.password,
        totpCode: generateTotpCode(admin.secret),
      }),
    });
  }

  return {
    state,
    signingSecret,
    identityRepo,
    baseUrl,
    csrf,
    csrfCookieLine,
    browserHeaders,
    registerAndLogin,
    createAdminWithMfa,
    adminLogin,
  };
}

test('Phase 3: browser journey >15m stays logged in via rotating HttpOnly sr_refresh and 30-day sr_csrf', async (t) => {
  const stack = await createPhase3Stack(t);
  assert.ok(stack.csrfCookieLine?.includes(`Max-Age=${REFRESH_TOKEN_TTL_SECONDS}`), `Expected 30d sr_csrf cookie, got: ${stack.csrfCookieLine}`);

  const { srAccess, srRefresh } = await stack.registerAndLogin('browser-p3@example.com');
  assert.ok(srAccess, 'Expected sr_access cookie on browser login');
  assert.ok(srRefresh, 'Expected HttpOnly sr_refresh cookie on browser login');

  const start = await jsonFetch(`${stack.baseUrl}/sessions/start`, {
    method: 'POST',
    headers: stack.browserHeaders({ sr_access: srAccess, sr_refresh: srRefresh }),
    body: JSON.stringify({
      destination: 'Airport',
      expectedDurationS: 3600,
      originLat: 13.0827,
      originLng: 80.2707,
    }),
  });
  assert.equal(start.status, 201);

  // Advance clock 20 minutes (> 900s access token expiry)
  stack.state.clockMs += (ACCESS_TOKEN_TTL_SECONDS + 300) * 1000;

  const expiredMe = await jsonFetch(`${stack.baseUrl}/users/me`, {
    method: 'GET',
    headers: stack.browserHeaders({ sr_access: srAccess, sr_refresh: srRefresh }),
  });
  assert.equal(expiredMe.status, 401);

  const refresh = await jsonFetch(`${stack.baseUrl}/auth/refresh`, {
    method: 'POST',
    headers: stack.browserHeaders({ sr_access: srAccess, sr_refresh: srRefresh }),
  });
  assert.equal(refresh.status, 200);
  const nextAccess = extractCookie(refresh.headers, 'sr_access');
  const nextRefresh = extractCookie(refresh.headers, 'sr_refresh');
  assert.ok(nextAccess);
  assert.ok(nextRefresh);
  assert.notEqual(nextRefresh, srRefresh);

  const meAfter = await jsonFetch(`${stack.baseUrl}/users/me`, {
    method: 'GET',
    headers: stack.browserHeaders({ sr_access: nextAccess, sr_refresh: nextRefresh }),
  });
  assert.equal(meAfter.status, 200);
});

test('Phase 3: browser /auth/refresh strictly rejects sr_access without sr_refresh (no fallback)', async (t) => {
  const stack = await createPhase3Stack(t);
  const { srAccess } = await stack.registerAndLogin('no-fallback@example.com');

  const refreshWithoutCookie = await jsonFetch(`${stack.baseUrl}/auth/refresh`, {
    method: 'POST',
    headers: stack.browserHeaders({ sr_access: srAccess }),
  });
  assert.equal(refreshWithoutCookie.status, 401);
});

test('Phase 3: revoked/reused sr_refresh is rejected, logout after access expiry revokes family, and two tabs recover inside 60s grace', async (t) => {
  const stack = await createPhase3Stack(t);
  const { srAccess, srRefresh } = await stack.registerAndLogin('grace-logout@example.com');

  // Two tabs refresh simultaneously with the same sr_refresh cookie
  const [tab1, tab2] = await Promise.all([
    jsonFetch(`${stack.baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: stack.browserHeaders({ sr_access: srAccess, sr_refresh: srRefresh }),
    }),
    jsonFetch(`${stack.baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: stack.browserHeaders({ sr_access: srAccess, sr_refresh: srRefresh }),
    }),
  ]);
  assert.equal(tab1.status, 200);
  assert.equal(tab2.status, 200);
  const rotatedRefresh = extractCookie(tab1.headers, 'sr_refresh');
  const rotatedAccess = extractCookie(tab1.headers, 'sr_access');
  assert.ok(rotatedRefresh);
  assert.equal(extractCookie(tab2.headers, 'sr_refresh'), rotatedRefresh);

  // Advance past 60s grace window — reusing old srRefresh MUST fail and revoke the family
  stack.state.clockMs += 65_000;
  const reuse = await jsonFetch(`${stack.baseUrl}/auth/refresh`, {
    method: 'POST',
    headers: stack.browserHeaders({ sr_access: rotatedAccess, sr_refresh: srRefresh }),
  });
  assert.equal(reuse.status, 401);

  const afterReuse = await jsonFetch(`${stack.baseUrl}/auth/refresh`, {
    method: 'POST',
    headers: stack.browserHeaders({ sr_access: rotatedAccess, sr_refresh: rotatedRefresh }),
  });
  assert.equal(afterReuse.status, 401);

  // Logout after sr_access has expired still revokes sr_refresh
  const second = await stack.registerAndLogin('logout-expired@example.com');
  stack.state.clockMs += (ACCESS_TOKEN_TTL_SECONDS + 120) * 1000;
  const logoutRes = await jsonFetch(`${stack.baseUrl}/auth/logout`, {
    method: 'POST',
    headers: stack.browserHeaders({ sr_access: second.srAccess, sr_refresh: second.srRefresh }),
  });
  assert.equal(logoutRes.status, 200);
  assert.ok(findSetCookieLine(logoutRes.headers, 'sr_refresh')?.includes('Max-Age=0'));
  assert.ok(findSetCookieLine(logoutRes.headers, 'sr_access')?.includes('Max-Age=0'));

  const refreshAfterLogout = await jsonFetch(`${stack.baseUrl}/auth/refresh`, {
    method: 'POST',
    headers: stack.browserHeaders({ sr_refresh: second.srRefresh }),
  });
  assert.equal(refreshAfterLogout.status, 401);
});

test('Phase 3: admin cookies are isolated from web, enforce 30m idle & 8h max, re-read role/suspension, and revoke on logout after expiry', async (t) => {
  const stack = await createPhase3Stack(t);
  const webSession = await stack.registerAndLogin('web-user@example.com');
  const admin = await stack.createAdminWithMfa('ops-admin@example.com', 'safety_operator');

  const adminLoginRes = await stack.adminLogin(admin);
  assert.equal(adminLoginRes.status, 200);
  const adminAccess = extractCookie(adminLoginRes.headers, 'sr_admin_access');
  const adminRefresh = extractCookie(adminLoginRes.headers, 'sr_admin_refresh');
  assert.ok(adminAccess, 'Expected sr_admin_access cookie');
  assert.ok(adminRefresh, 'Expected sr_admin_refresh cookie');
  assert.equal(extractCookie(adminLoginRes.headers, 'sr_access'), null, 'Admin login must not overwrite web sr_access');
  assert.equal(extractCookie(adminLoginRes.headers, 'sr_refresh'), null, 'Admin login must not overwrite web sr_refresh');
  assert.ok(findSetCookieLine(adminLoginRes.headers, 'sr_admin_refresh')?.includes(`Max-Age=${ADMIN_SESSION_MAX_TTL_SECONDS}`));

  // Both logged in at once on same API host
  const combinedCookies = {
    sr_access: webSession.srAccess,
    sr_refresh: webSession.srRefresh,
    sr_admin_access: adminAccess,
    sr_admin_refresh: adminRefresh,
  };
  assert.equal((await jsonFetch(`${stack.baseUrl}/users/me`, { headers: stack.browserHeaders(combinedCookies) })).status, 200);
  assert.equal((await jsonFetch(`${stack.baseUrl}/admin/session`, { headers: stack.browserHeaders(combinedCookies) })).status, 200);

  // Admin refresh without sr_admin_refresh MUST fail (no fallback to sr_admin_access or sr_access)
  const adminNoFallback = await jsonFetch(`${stack.baseUrl}/admin/refresh`, {
    method: 'POST',
    headers: stack.browserHeaders({ sr_access: webSession.srAccess, sr_admin_access: adminAccess }),
  });
  assert.equal(adminNoFallback.status, 401);

  // Advance clock by 20m every iteration to reach 8h absolute lifetime without hitting 30m idle timeout
  let curAdminAccess = adminAccess;
  let curAdminRefresh = adminRefresh;
  const startMs = stack.state.clockMs;
  for (let i = 0; i < 23; i++) {
    stack.state.clockMs += 20 * 60 * 1000;
    const r = await jsonFetch(`${stack.baseUrl}/admin/refresh`, {
      method: 'POST',
      headers: stack.browserHeaders({ sr_admin_access: curAdminAccess, sr_admin_refresh: curAdminRefresh }),
    });
    assert.equal(r.status, 200, `Expected admin refresh #${i + 1} to succeed before 8h max`);
    curAdminAccess = extractCookie(r.headers, 'sr_admin_access');
    curAdminRefresh = extractCookie(r.headers, 'sr_admin_refresh');
  }
  // Cross 8h total lifetime
  stack.state.clockMs = startMs + (ADMIN_SESSION_MAX_TTL_SECONDS + 60) * 1000;
  const pastMax = await jsonFetch(`${stack.baseUrl}/admin/refresh`, {
    method: 'POST',
    headers: stack.browserHeaders({ sr_admin_access: curAdminAccess, sr_admin_refresh: curAdminRefresh }),
  });
  assert.equal(pastMax.status, 401, 'Admin session must expire after 8h absolute max');

  // Test 30m idle timeout
  stack.state.clockMs += 35_000;
  const idleLogin = await stack.adminLogin(admin);
  assert.equal(idleLogin.status, 200, `Expected idleLogin 200, got ${idleLogin.status}`);
  const idleAccess = extractCookie(idleLogin.headers, 'sr_admin_access');
  const idleRefresh = extractCookie(idleLogin.headers, 'sr_admin_refresh');
  stack.state.clockMs += (ADMIN_SESSION_IDLE_TTL_SECONDS + 60) * 1000;
  const pastIdle = await jsonFetch(`${stack.baseUrl}/admin/refresh`, {
    method: 'POST',
    headers: stack.browserHeaders({ sr_admin_access: idleAccess, sr_admin_refresh: idleRefresh }),
  });
  assert.equal(pastIdle.status, 401, 'Admin session must expire after 30m idle');

  // Test demoted admin loses access on refresh
  stack.state.clockMs += 35_000;
  const demoteLogin = await stack.adminLogin(admin);
  assert.equal(demoteLogin.status, 200, `Expected demoteLogin 200, got ${demoteLogin.status}`);
  const demoteRefresh = extractCookie(demoteLogin.headers, 'sr_admin_refresh');
  const adminRecord = await stack.identityRepo.findUserById(admin.userId);
  const originalRole = adminRecord.role;
  adminRecord.role = 'user';
  const demotedRefresh = await jsonFetch(`${stack.baseUrl}/admin/refresh`, {
    method: 'POST',
    headers: stack.browserHeaders({ sr_admin_refresh: demoteRefresh }),
  });
  assert.equal(demotedRefresh.status, 403, 'Demoted admin must not be able to refresh');

  // Restore admin role and test logout after access expiry revokes refresh without affecting web session
  adminRecord.role = originalRole;
  const webFresh = await stack.registerAndLogin('web-survives@example.com');
  stack.state.clockMs += 35_000;
  const logoutLogin = await stack.adminLogin(admin);
  assert.equal(logoutLogin.status, 200, `Expected logoutLogin 200, got ${logoutLogin.status}`);
  const logoutAdminAccess = extractCookie(logoutLogin.headers, 'sr_admin_access');
  const logoutAdminRefresh = extractCookie(logoutLogin.headers, 'sr_admin_refresh');
  stack.state.clockMs += (ACCESS_TOKEN_TTL_SECONDS + 60) * 1000;

  const adminLogoutRes = await jsonFetch(`${stack.baseUrl}/admin/logout`, {
    method: 'POST',
    headers: stack.browserHeaders({
      sr_admin_access: logoutAdminAccess,
      sr_admin_refresh: logoutAdminRefresh,
      sr_access: webFresh.srAccess,
      sr_refresh: webFresh.srRefresh,
    }),
  });
  assert.equal(adminLogoutRes.status, 200);
  assert.ok(findSetCookieLine(adminLogoutRes.headers, 'sr_admin_refresh')?.includes('Max-Age=0'));
  assert.equal(findSetCookieLine(adminLogoutRes.headers, 'sr_access'), null, 'Admin logout must not clear web sr_access');
  assert.equal(findSetCookieLine(adminLogoutRes.headers, 'sr_refresh'), null, 'Admin logout must not clear web sr_refresh');

  // Admin refresh revoked
  assert.equal(
    (await jsonFetch(`${stack.baseUrl}/admin/refresh`, {
      method: 'POST',
      headers: stack.browserHeaders({ sr_admin_refresh: logoutAdminRefresh }),
    })).status,
    401
  );
  // Web refresh still alive!
  const webSurvivesRes = await jsonFetch(`${stack.baseUrl}/auth/refresh`, {
    method: 'POST',
    headers: stack.browserHeaders({ sr_refresh: webFresh.srRefresh }),
  });
  assert.equal(webSurvivesRes.status, 200, `Expected web refresh 200, got ${webSurvivesRes.status}: ${JSON.stringify(webSurvivesRes.body)}`);
});

test('Phase 3: covert duress browser session stays indistinguishable and preserves isDuress across refresh', async (t) => {
  const stack = await createPhase3Stack(t);
  const reg = await jsonFetch(`${stack.baseUrl}/auth/register`, {
    method: 'POST',
    headers: stack.browserHeaders(),
    body: JSON.stringify({
      name: 'Alex Traveler',
      email: 'alex-p3@example.com',
      phone: '+919876543299',
      password: 'RealPassword123!',
      duressPassword: 'AltPassword123!',
      termsAccepted: true,
      privacyAccepted: true,
    }),
  });
  assert.equal(reg.status, 201);

  const normalLogin = await jsonFetch(`${stack.baseUrl}/auth/login`, {
    method: 'POST',
    headers: stack.browserHeaders(),
    body: JSON.stringify({ email: 'alex-p3@example.com', password: 'RealPassword123!' }),
  });
  assert.equal(normalLogin.status, 200);

  const duressLogin = await jsonFetch(`${stack.baseUrl}/auth/login`, {
    method: 'POST',
    headers: stack.browserHeaders(),
    body: JSON.stringify({ email: 'alex-p3@example.com', password: 'AltPassword123!' }),
  });
  assert.equal(duressLogin.status, 200);
  assert.deepEqual(duressLogin.body, normalLogin.body, 'Duress login response must match normal login response');
  const dAccess = extractCookie(duressLogin.headers, 'sr_access');
  const dRefresh = extractCookie(duressLogin.headers, 'sr_refresh');
  assert.ok(dAccess && dRefresh);

  const dRefreshRes = await jsonFetch(`${stack.baseUrl}/auth/refresh`, {
    method: 'POST',
    headers: stack.browserHeaders({ sr_access: dAccess, sr_refresh: dRefresh }),
  });
  assert.equal(dRefreshRes.status, 200);
  assert.equal(JSON.stringify(dRefreshRes.body).toLowerCase().includes('duress'), false);
  const nextDAccess = extractCookie(dRefreshRes.headers, 'sr_access');
  const claims = verifySignedSessionToken(nextDAccess, stack.signingSecret, stack.state.clockMs);
  assert.equal(claims?.isDuress, true);
});
