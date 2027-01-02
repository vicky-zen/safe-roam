import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';

process.env.SAFEROAM_LOG_SILENT = 'true';

import { generateTotpCode } from '../packages/contracts/dist/index.js';
import { createAlertingApp } from '../services/alerting-service/dist/app.js';
import { createApiGatewayApp } from '../services/api-gateway/dist/app.js';
import { createCommunityApp } from '../services/community-service/dist/app.js';
import { createEvidenceApp } from '../services/evidence-service/dist/app.js';
import { createIdentityApp } from '../services/identity-service/dist/app.js';
import { InMemoryIdentityRepository } from '../services/identity-service/dist/infrastructure/repositories.js';
import { createJourneyApp } from '../services/journey-service/dist/app.js';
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
  return { status: res.status, headers: res.headers, body, rawText: text };
}

function extractCookieValue(setCookieHeader, name) {
  if (!setCookieHeader) return null;
  const match = setCookieHeader.match(new RegExp(`${name}=([^;]+)`));
  return match ? decodeURIComponent(match[1]) : null;
}

async function startFullMesh(t) {
  const signingSecret = 'admin-rbac-jwt-signing-secret-32c!';
  const internalAuthSecret = 'admin-rbac-internal-auth-sec-32ch!';
  const encryptionKey = crypto.randomBytes(32);
  const vaultKey = crypto.randomBytes(32);
  const mfaEncryptionKey = crypto.randomBytes(32);

  const identityRepo = new InMemoryIdentityRepository();
  const identity = createIdentityApp({
    port: 0,
    signingSecret,
    internalAuthSecret,
    mfaEncryptionKey,
    repository: identityRepo,
  });
  const journey = createJourneyApp({
    port: 0,
    internalAuthSecret,
    encryptionKey,
    autoStartScheduler: false,
    autoStartRelay: false,
  });
  const alerting = createAlertingApp({
    port: 0,
    internalAuthSecret,
    autoStartEscalationScheduler: false,
  });
  const community = createCommunityApp({
    port: 0,
    internalAuthSecret,
  });
  const evidence = createEvidenceApp({
    port: 0,
    internalAuthSecret,
    vaultKey,
    autoStartCleanupWorker: false,
  });

  const [idPort, jrPort, alPort, cmPort, evPort] = await Promise.all([
    identity.listen(0),
    journey.listen(0),
    alerting.listen(0),
    community.listen(0),
    evidence.listen(0),
  ]);

  const operations = createOperationsApp({
    port: 0,
    internalAuthSecret,
    upstreams: {
      identity: `http://127.0.0.1:${idPort}`,
      journey: `http://127.0.0.1:${jrPort}`,
      alerting: `http://127.0.0.1:${alPort}`,
      community: `http://127.0.0.1:${cmPort}`,
      evidence: `http://127.0.0.1:${evPort}`,
    },
  });
  const opPort = await operations.listen(0);

  const gateway = createApiGatewayApp({
    port: 0,
    signingSecret,
    internalAuthSecret,
    allowedOrigins: ['http://localhost:3000', 'http://localhost:4200'],
    upstreams: {
      identity: `http://127.0.0.1:${idPort}`,
      journey: `http://127.0.0.1:${jrPort}`,
      alerting: `http://127.0.0.1:${alPort}`,
      community: `http://127.0.0.1:${cmPort}`,
      evidence: `http://127.0.0.1:${evPort}`,
      operations: `http://127.0.0.1:${opPort}`,
    },
  });
  const gwPort = await gateway.listen(0);
  const gwBase = `http://127.0.0.1:${gwPort}/api/v1`;

  t.after(async () => {
    await Promise.all([
      gateway.stop(),
      operations.stop(),
      identity.stop(),
      journey.stop(),
      alerting.stop(),
      community.stop(),
      evidence.stop(),
    ]);
  });

  const csrfRes = await jsonFetch(`${gwBase}/auth/csrf`);
  assert.equal(csrfRes.status, 200);
  const csrfToken = csrfRes.body.data.csrfToken;

  const headers = (accessCookie = '') => {
    const cookies = [`sr_csrf=${csrfToken}`];
    if (accessCookie) cookies.push(`sr_access=${encodeURIComponent(accessCookie)}`);
    return {
      'content-type': 'application/json',
      'x-csrf-token': csrfToken,
      cookie: cookies.join('; '),
    };
  };

  async function registerUser({ name, email, phone, password }) {
    const res = await jsonFetch(`${gwBase}/auth/register`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        name,
        email,
        phone,
        password,
        termsAccepted: true,
        privacyAccepted: true,
      }),
    });
    assert.equal(res.status, 201, `register failed for ${email}: ${JSON.stringify(res.body)}`);
    return res.body.data.id;
  }

  async function loginUser(email, password) {
    const res = await jsonFetch(`${gwBase}/auth/login`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ email, password }),
    });
    assert.equal(res.status, 200, `login failed for ${email}: ${JSON.stringify(res.body)}`);
    return extractCookieValue(res.headers.get('set-cookie'), 'sr_access');
  }

  async function seedAdmin({ name, email, phone, password, role, enableMfa = true }) {
    const id = await registerUser({ name, email, phone, password });
    const record = await identityRepo.findUserById(id);
    assert.ok(record);
    record.role = role;

    if (!enableMfa) {
      return { id, email, password, secret: null, cookie: null };
    }

    const tempCookie = await loginUser(email, password);
    const enroll = await jsonFetch(`${gwBase}/auth/mfa/enroll`, {
      method: 'POST',
      headers: headers(tempCookie),
    });
    assert.equal(enroll.status, 200);
    const secret = enroll.body.data.secret;
    const confirm = await jsonFetch(`${gwBase}/auth/mfa/confirm`, {
      method: 'POST',
      headers: headers(tempCookie),
      body: JSON.stringify({ totpCode: generateTotpCode(secret) }),
    });
    assert.equal(confirm.status, 200);

    // Log in through the real /admin/login endpoint with TOTP
    const loginRes = await jsonFetch(`${gwBase}/admin/login`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ email, password, totpCode: generateTotpCode(secret) }),
    });
    assert.equal(loginRes.status, 200, `admin login failed for ${role}: ${JSON.stringify(loginRes.body)}`);
    const setCookie = loginRes.headers.get('set-cookie') ?? '';
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Strict/i);
    assert.match(setCookie, /Secure/i);
    const cookie = extractCookieValue(setCookie, 'sr_admin_access');
    assert.ok(cookie);

    return { id, email, password, secret, cookie, loginBody: loginRes.body.data };
  }

  return {
    gwBase,
    headers,
    registerUser,
    loginUser,
    seedAdmin,
    alerting,
  };
}

test('Admin RBAC E2E: login, MFA, role permissions, location redaction, CSV safety, audit logs, and logout', async (t) => {
  const { gwBase, headers, registerUser, loginUser, seedAdmin, alerting } = await startFullMesh(t);

  // ── 1. Seed a citizen with real journey, GPS ping, contact, alert, zone, and evidence ──
  const citizenPassword = 'CitizenPassword9!';
  const citizenId = await registerUser({
    name: '=SUM(A1:A2) Priya',
    email: 'priya@example.com',
    phone: '+919800000001',
    password: citizenPassword,
  });
  const citizenCookie = await loginUser('priya@example.com', citizenPassword);

  const contactRes = await jsonFetch(`${gwBase}/contacts`, {
    method: 'POST',
    headers: headers(citizenCookie),
    body: JSON.stringify({ contactName: 'Ananya', contactPhone: '+919800000099', priorityLevel: 1 }),
  });
  assert.equal(contactRes.status, 201);

  const startRes = await jsonFetch(`${gwBase}/sessions/start`, {
    method: 'POST',
    headers: headers(citizenCookie),
    body: JSON.stringify({ originLat: 12.9716, originLng: 77.5946, destAddress: 'Indiranagar', expectedDurationS: 1800 }),
  });
  assert.equal(startRes.status, 201);
  const sessionId = startRes.body.data.sessionId;

  const pingRes = await jsonFetch(`${gwBase}/sessions/${sessionId}/ping`, {
    method: 'POST',
    headers: headers(citizenCookie),
    body: JSON.stringify({ lat: 12.9721, lng: 77.6012 }),
  });
  assert.equal(pingRes.status, 200);

  // Seed a real active alert in alerting-service with GPS coordinates
  const seededAlertRes = await alerting.useCases.triggerAlert({
    idempotencyKey: 'admin-rbac-test-sos-1',
    userId: citizenId,
    sessionId,
    alertType: 'manual_sos',
    severity: 'critical',
    lastLat: 12.9721,
    lastLng: 77.6012,
  });
  const seededAlert = { id: seededAlertRes.alertId };
  assert.ok(seededAlert.id);

  const zoneRes = await jsonFetch(`${gwBase}/zones`, {
    method: 'POST',
    headers: headers(citizenCookie),
    body: JSON.stringify({ lat: 12.975, lng: 77.61, category: 'poor_lighting', title: 'Dark alley near park' }),
  });
  assert.equal(zoneRes.status, 201);
  const zoneId = zoneRes.body.data.id;

  const evRes = await jsonFetch(`${gwBase}/evidence`, {
    method: 'POST',
    headers: headers(citizenCookie),
    body: JSON.stringify({ type: 'text', title: 'Secret note', content: 'SENSITIVE_PLAINTEXT_MUST_NOT_LEAK', sessionId }),
  });
  assert.equal(evRes.status, 201);

  // ── 2. Citizen cannot use admin login or admin routes ──
  const citizenAdminLogin = await jsonFetch(`${gwBase}/admin/login`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ email: 'priya@example.com', password: citizenPassword }),
  });
  assert.equal(citizenAdminLogin.status, 403);

  const citizenAdminUsers = await jsonFetch(`${gwBase}/admin/users`, {
    headers: headers(citizenCookie),
  });
  assert.equal(citizenAdminUsers.status, 403);

  // ── 3. Admin without MFA enrolled is rejected on /admin/login ──
  const noMfaAdmin = await seedAdmin({
    name: 'No MFA Admin',
    email: 'nomfa@saferoam.internal',
    phone: '+919800000010',
    password: 'NoMfaAdminPass9!',
    role: 'safety_operator',
    enableMfa: false,
  });
  const noMfaLogin = await jsonFetch(`${gwBase}/admin/login`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ email: noMfaAdmin.email, password: noMfaAdmin.password }),
  });
  assert.equal(noMfaLogin.status, 403);
  assert.equal(noMfaLogin.body.details?.mfaEnrollmentRequired, true);

  // ── 4. Seed all 4 MFA-verified admin roles ──
  const superAdmin = await seedAdmin({
    name: 'Super Admin',
    email: 'super@saferoam.internal',
    phone: '+919800000011',
    password: 'SuperAdminPass9!',
    role: 'super_admin',
  });
  const operator = await seedAdmin({
    name: 'Safety Operator',
    email: 'operator@saferoam.internal',
    phone: '+919800000012',
    password: 'OperatorPass9!',
    role: 'safety_operator',
  });
  const moderator = await seedAdmin({
    name: 'Zone Moderator',
    email: 'moderator@saferoam.internal',
    phone: '+919800000013',
    password: 'ModeratorPass9!',
    role: 'moderator',
  });
  const auditor = await seedAdmin({
    name: 'Compliance Auditor',
    email: 'auditor@saferoam.internal',
    phone: '+919800000014',
    password: 'AuditorPass9!',
    role: 'auditor',
  });

  // Missing TOTP challenge on /admin/login
  const missingTotp = await jsonFetch(`${gwBase}/admin/login`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ email: superAdmin.email, password: superAdmin.password }),
  });
  assert.equal(missingTotp.status, 401);
  assert.equal(missingTotp.body.code, 'MFA_REQUIRED');

  // Verify /admin/session returns role & permissions
  const sessionInfo = await jsonFetch(`${gwBase}/admin/session`, {
    headers: headers(operator.cookie),
  });
  assert.equal(sessionInfo.status, 200);
  assert.equal(sessionInfo.body.data.admin.role, 'safety_operator');
  assert.equal(sessionInfo.body.data.admin.permissions.includes('locations:read_sensitive'), true);
  assert.equal(sessionInfo.body.data.admin.permissions.includes('users:delete'), false);

  // ── 5. Super Admin: full access, GPS visible, metadata-only evidence, CSV neutralization ──
  const saUsers = await jsonFetch(`${gwBase}/admin/users`, { headers: headers(superAdmin.cookie) });
  assert.equal(saUsers.status, 200);
  assert.ok(saUsers.body.data.some((u) => u.id === citizenId));

  const saUserDetail = await jsonFetch(`${gwBase}/admin/users/${citizenId}`, { headers: headers(superAdmin.cookie) });
  assert.equal(saUserDetail.status, 200);
  assert.equal(saUserDetail.body.data.stats.journeyCount, 1);
  assert.equal(saUserDetail.body.data.stats.alertCount, 1);
  assert.equal(saUserDetail.body.data.stats.contactCount, 1);
  assert.equal(saUserDetail.body.data.stats.zoneReportCount, 1);
  assert.equal(saUserDetail.body.data.stats.evidenceCount, 1);

  const saEvidence = await jsonFetch(`${gwBase}/admin/users/${citizenId}/evidence`, {
    headers: headers(superAdmin.cookie),
  });
  assert.equal(saEvidence.status, 200);
  assert.equal(saEvidence.body.data.length, 1);
  assert.equal(saEvidence.rawText.includes('SENSITIVE_PLAINTEXT_MUST_NOT_LEAK'), false, 'Admin evidence endpoint must be metadata-only');
  assert.equal(saEvidence.body.data[0].objectKey, undefined);

  const saJourneys = await jsonFetch(`${gwBase}/admin/journeys`, { headers: headers(superAdmin.cookie) });
  assert.equal(saJourneys.status, 200);
  const saJourney = saJourneys.body.data.find((j) => (j.id ?? j.sessionId) === sessionId);
  assert.ok(saJourney);
  assert.equal(saJourney.locationRedacted, false);
  assert.equal(Number(saJourney.lastLat), 12.9721);
  assert.equal(Number(saJourney.lastLng), 77.6012);

  const saAlerts = await jsonFetch(`${gwBase}/admin/alerts`, { headers: headers(superAdmin.cookie) });
  assert.equal(saAlerts.status, 200);
  const saAlert = saAlerts.body.data.find((a) => a.id === seededAlert.id);
  assert.ok(saAlert);
  assert.equal(saAlert.locationRedacted, false);
  assert.equal(saAlert.lastLat, '12.9721');

  const saExport = await jsonFetch(`${gwBase}/admin/users/export`, { headers: headers(superAdmin.cookie) });
  assert.equal(saExport.status, 200);
  assert.match(saExport.headers.get('content-type') ?? '', /text\/csv/i);
  assert.equal(saExport.rawText.includes(`"'=SUM(A1:A2) Priya"`), true, 'CSV export must neutralize leading formula characters');

  // ── 6. Safety Operator: GPS visible, operational mutations allowed, destructive/config denied ──
  const opJourneys = await jsonFetch(`${gwBase}/admin/journeys`, { headers: headers(operator.cookie) });
  assert.equal(opJourneys.status, 200);
  assert.equal(opJourneys.body.data.find((j) => (j.id ?? j.sessionId) === sessionId).locationRedacted, false);

  const opEscalations = await jsonFetch(`${gwBase}/admin/escalations/active`, { headers: headers(operator.cookie) });
  assert.equal(opEscalations.status, 200);
  const opEsc = opEscalations.body.data.find((e) => e.id === seededAlert.id);
  assert.ok(opEsc);
  assert.equal(opEsc.locationRedacted, false);

  const opForceEsc = await jsonFetch(`${gwBase}/admin/escalations/${seededAlert.id}/escalate`, {
    method: 'POST',
    headers: headers(operator.cookie),
  });
  assert.equal(opForceEsc.status, 200);
  assert.equal(opForceEsc.body.data.escalationLevel, opEsc.escalationLevel + 1);

  assert.equal(
    (await jsonFetch(`${gwBase}/admin/users/${citizenId}`, {
      method: 'PUT',
      headers: headers(operator.cookie),
      body: JSON.stringify({ name: 'Should fail' }),
    })).status,
    403
  );
  assert.equal(
    (await jsonFetch(`${gwBase}/admin/users/${citizenId}/suspend`, {
      method: 'PUT',
      headers: headers(operator.cookie),
      body: JSON.stringify({ suspend: true }),
    })).status,
    403
  );
  assert.equal(
    (await jsonFetch(`${gwBase}/admin/users/${citizenId}`, { method: 'DELETE', headers: headers(operator.cookie) })).status,
    403
  );
  assert.equal((await jsonFetch(`${gwBase}/admin/users/export`, { headers: headers(operator.cookie) })).status, 403);
  assert.equal(
    (await jsonFetch(`${gwBase}/admin/zones/${zoneId}`, { method: 'DELETE', headers: headers(operator.cookie) })).status,
    403
  );
  assert.equal(
    (await jsonFetch(`${gwBase}/admin/feature-flags/new_flag`, {
      method: 'PATCH',
      headers: headers(operator.cookie),
      body: JSON.stringify({ enabled: true }),
    })).status,
    403
  );

  // ── 7. Moderator: GPS redacted, zones allowed, contacts/evidence/alerts/escalations/audit denied ──
  const modJourneys = await jsonFetch(`${gwBase}/admin/journeys`, { headers: headers(moderator.cookie) });
  assert.equal(modJourneys.status, 200);
  const modJourney = modJourneys.body.data.find((j) => (j.id ?? j.sessionId) === sessionId);
  assert.equal(modJourney.locationRedacted, true);
  assert.equal(modJourney.lastLat, null);
  assert.equal(modJourney.lastLng, null);

  const modAlerts = await jsonFetch(`${gwBase}/admin/alerts`, { headers: headers(moderator.cookie) });
  assert.equal(modAlerts.status, 200);
  const modAlert = modAlerts.body.data.find((a) => a.id === seededAlert.id);
  assert.equal(modAlert.locationRedacted, true);
  assert.equal(modAlert.lastLat, null);
  assert.equal(modAlert.lastLng, null);

  const modVerifyZone = await jsonFetch(`${gwBase}/admin/zones/${zoneId}/verify`, {
    method: 'PUT',
    headers: headers(moderator.cookie),
    body: JSON.stringify({ status: 'verified' }),
  });
  assert.equal(modVerifyZone.status, 200);
  assert.equal(modVerifyZone.body.data.verificationStatus, 'verified');

  assert.equal((await jsonFetch(`${gwBase}/admin/users/${citizenId}/contacts`, { headers: headers(moderator.cookie) })).status, 403);
  assert.equal((await jsonFetch(`${gwBase}/admin/users/${citizenId}/evidence`, { headers: headers(moderator.cookie) })).status, 403);
  assert.equal((await jsonFetch(`${gwBase}/admin/escalations/active`, { headers: headers(moderator.cookie) })).status, 403);
  assert.equal((await jsonFetch(`${gwBase}/admin/audit-logs`, { headers: headers(moderator.cookie) })).status, 403);
  assert.equal(
    (await jsonFetch(`${gwBase}/admin/journeys/${sessionId}/end`, { method: 'POST', headers: headers(moderator.cookie) })).status,
    403
  );
  assert.equal(
    (await jsonFetch(`${gwBase}/admin/alerts/${seededAlert.id}/resolve`, {
      method: 'PUT',
      headers: headers(moderator.cookie),
      body: JSON.stringify({ note: 'nope' }),
    })).status,
    403
  );

  // ── 8. Auditor: read-only including audit logs, GPS redacted, all mutations denied ──
  const audJourneys = await jsonFetch(`${gwBase}/admin/journeys`, { headers: headers(auditor.cookie) });
  assert.equal(audJourneys.status, 200);
  assert.equal(audJourneys.body.data.find((j) => (j.id ?? j.sessionId) === sessionId).locationRedacted, true);
  assert.equal(audJourneys.body.data.find((j) => (j.id ?? j.sessionId) === sessionId).lastLat, null);

  const audEscalations = await jsonFetch(`${gwBase}/admin/escalations/active`, { headers: headers(auditor.cookie) });
  assert.equal(audEscalations.status, 200);
  assert.equal(audEscalations.body.data.find((e) => e.id === seededAlert.id).locationRedacted, true);
  assert.equal(audEscalations.body.data.find((e) => e.id === seededAlert.id).lastLat, null);

  assert.equal(
    (await jsonFetch(`${gwBase}/admin/zones/${zoneId}/verify`, {
      method: 'PUT',
      headers: headers(auditor.cookie),
      body: JSON.stringify({ status: 'rejected' }),
    })).status,
    403
  );
  assert.equal(
    (await jsonFetch(`${gwBase}/admin/zones/${zoneId}`, { method: 'DELETE', headers: headers(auditor.cookie) })).status,
    403
  );
  assert.equal(
    (await jsonFetch(`${gwBase}/admin/escalations/${seededAlert.id}/resolve`, {
      method: 'POST',
      headers: headers(auditor.cookie),
    })).status,
    403
  );

  // Auditor can read audit logs; verify both allowed & denied events exist and no secrets leaked
  const auditRes = await jsonFetch(`${gwBase}/admin/audit-logs?limit=100`, { headers: headers(auditor.cookie) });
  assert.equal(auditRes.status, 200);
  const logs = auditRes.body.data;
  assert.ok(logs.some((l) => l.action === 'admin.login' && l.outcome === 'success'));
  assert.ok(logs.some((l) => l.action === 'admin.login' && l.outcome === 'denied'));
  assert.ok(logs.some((l) => l.action === 'admin.users.export' && l.outcome === 'success'));
  assert.ok(logs.some((l) => l.action === 'admin.users.export' && l.outcome === 'denied'));
  assert.ok(logs.some((l) => l.action === 'admin.zone.verified' && l.outcome === 'success'));
  assert.ok(logs.some((l) => l.action === 'admin.escalation.escalate' && l.outcome === 'success'));
  const serializedLogs = JSON.stringify(logs);
  assert.equal(serializedLogs.includes(superAdmin.password), false);
  assert.equal(serializedLogs.includes(citizenPassword), false);
  assert.equal(serializedLogs.includes(superAdmin.secret), false);

  // ── 9. Operator resolves escalation & ends journey; Moderator deletes zone ──
  const resolveEsc = await jsonFetch(`${gwBase}/admin/escalations/${seededAlert.id}/resolve`, {
    method: 'POST',
    headers: headers(operator.cookie),
    body: JSON.stringify({ note: 'Confirmed safe' }),
  });
  assert.equal(resolveEsc.status, 200);
  assert.equal(resolveEsc.body.data.status, 'resolved');

  const endJourney = await jsonFetch(`${gwBase}/admin/journeys/${sessionId}/end`, {
    method: 'POST',
    headers: headers(operator.cookie),
  });
  assert.equal(endJourney.status, 200);
  assert.equal(endJourney.body.data.status, 'completed');

  const deleteZone = await jsonFetch(`${gwBase}/admin/zones/${zoneId}`, {
    method: 'DELETE',
    headers: headers(moderator.cookie),
  });
  assert.equal(deleteZone.status, 200);

  // ── 10. Super Admin updates, suspends, unsuspends, and soft-deletes citizen ──
  const updUser = await jsonFetch(`${gwBase}/admin/users/${citizenId}`, {
    method: 'PUT',
    headers: headers(superAdmin.cookie),
    body: JSON.stringify({ name: 'Priya Updated' }),
  });
  assert.equal(updUser.status, 200);
  assert.equal(updUser.body.data.name, 'Priya Updated');

  const suspendRes = await jsonFetch(`${gwBase}/admin/users/${citizenId}/suspend`, {
    method: 'PUT',
    headers: headers(superAdmin.cookie),
    body: JSON.stringify({ suspend: true, reason: 'Verification review' }),
  });
  assert.equal(suspendRes.status, 200);
  assert.equal(suspendRes.body.data.isSuspended, true);

  const suspendedLogin = await jsonFetch(`${gwBase}/auth/login`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ email: 'priya@example.com', password: citizenPassword }),
  });
  assert.equal(suspendedLogin.status, 403);

  const delUser = await jsonFetch(`${gwBase}/admin/users/${citizenId}`, {
    method: 'DELETE',
    headers: headers(superAdmin.cookie),
  });
  assert.equal(delUser.status, 200);

  const afterDeleteUsers = await jsonFetch(`${gwBase}/admin/users`, { headers: headers(superAdmin.cookie) });
  assert.equal(afterDeleteUsers.body.data.some((u) => u.id === citizenId), false);

  // ── 11. Logout revokes admin session ──
  const adminHdrs = headers(superAdmin.cookie);
  const logoutRes = await jsonFetch(`${gwBase}/admin/logout`, {
    method: 'POST',
    headers: {
      ...adminHdrs,
      cookie: adminHdrs.cookie.replace('sr_access=', 'sr_admin_access='),
    },
  });
  assert.equal(logoutRes.status, 200);

  const afterLogout = await jsonFetch(`${gwBase}/admin/session`, {
    headers: headers(superAdmin.cookie),
  });
  assert.equal(afterLogout.status, 401);
});
