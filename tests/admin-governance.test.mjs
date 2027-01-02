import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';

process.env.SAFEROAM_LOG_SILENT = 'true';

import {
  ACCESS_GRANT_DURATION_HOURS,
  ACCESS_GRANT_STATUSES,
  generateTotpCode,
  GRANTABLE_ADMIN_ROLES,
  NON_GRANTABLE_PERMISSIONS,
  signSessionToken,
  verifySignedSessionToken,
} from '../packages/contracts/dist/index.js';
import { createAlertingApp } from '../services/alerting-service/dist/app.js';
import { createApiGatewayApp } from '../services/api-gateway/dist/app.js';
import { createIdentityApp } from '../services/identity-service/dist/app.js';
import { InMemoryIdentityRepository } from '../services/identity-service/dist/infrastructure/repositories.js';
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
  return { status: res.status, headers: res.headers, body, rawText: text };
}

function extractCookieValue(setCookieHeader, name) {
  if (!setCookieHeader) return null;
  const match = setCookieHeader.match(new RegExp(`${name}=([^;]+)`));
  return match ? decodeURIComponent(match[1]) : null;
}

async function startGovernanceMesh(t, options = {}) {
  let clockMs = options.initialNowMs ?? Date.now();
  let opsClockOffsetMs = 0;
  const now = () => clockMs;
  const opsNow = () => clockMs + opsClockOffsetMs;
  const advanceMs = (ms) => {
    clockMs += ms;
  };
  const advanceOpsMs = (ms) => {
    opsClockOffsetMs += ms;
  };
  const advanceTotpStep = () => {
    clockMs += 31_000;
  };

  const signingSecret = 'gov-test-jwt-signing-secret-32ch!';
  const internalAuthSecret = 'gov-test-internal-auth-secret-32!';
  const mfaEncryptionKey = crypto.randomBytes(32);

  const sentEmails = [];
  let emailMode = options.emailMode ?? 'ok'; // 'ok' | 'unconfigured' | 'fail'

  const emailProvider = {
    channel: 'email',
    providerName: 'test-email-spy',
    isConfigured: () => emailMode !== 'unconfigured',
    send: async (req) => {
      if (emailMode === 'fail') {
        throw new Error('Simulated SMTP outage');
      }
      sentEmails.push(req);
      return {
        provider: 'test-email-spy',
        providerMessageId: `msg_${sentEmails.length}`,
        status: 'sent',
      };
    },
  };

  const identityRepo = new InMemoryIdentityRepository();
  const operationsRepo = new InMemoryOperationsRepository();

  const identity = createIdentityApp({
    port: 0,
    signingSecret,
    internalAuthSecret,
    mfaEncryptionKey,
    repository: identityRepo,
    now,
  });

  const alerting = createAlertingApp({
    port: 0,
    internalAuthSecret,
    autoStartEscalationScheduler: false,
    providers: { email: emailProvider },
    now,
  });

  const [idPort, alPort] = await Promise.all([identity.listen(0), alerting.listen(0)]);

  const operations = createOperationsApp({
    port: 0,
    internalAuthSecret,
    repository: operationsRepo,
    now: opsNow,
    upstreams: {
      identity: `http://127.0.0.1:${idPort}`,
      alerting: `http://127.0.0.1:${alPort}`,
    },
  });
  const opPort = await operations.listen(0);

  const gateway = createApiGatewayApp({
    port: 0,
    signingSecret,
    internalAuthSecret,
    allowedOrigins: ['http://localhost:4200'],
    upstreams: {
      identity: `http://127.0.0.1:${idPort}`,
      alerting: `http://127.0.0.1:${alPort}`,
      operations: `http://127.0.0.1:${opPort}`,
    },
  });
  const gwPort = await gateway.listen(0);
  const gwBase = `http://127.0.0.1:${gwPort}/api/v1`;

  t.after(async () => {
    await Promise.all([gateway.stop(), operations.stop(), identity.stop(), alerting.stop()]);
  });

  const csrfRes = await jsonFetch(`${gwBase}/auth/csrf`);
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

  async function createAdminWithMfa({ name, email, phone, password, role }) {
    const reg = await jsonFetch(`${gwBase}/auth/register`, {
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
    assert.equal(reg.status, 201, `register failed for ${email}: ${reg.rawText}`);
    const userId = reg.body.data.id;
    const record = await identityRepo.findUserById(userId);
    record.role = role;

    const tempLogin = await jsonFetch(`${gwBase}/auth/login`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ email, password }),
    });
    assert.equal(tempLogin.status, 200, `temp login failed for ${email}: ${tempLogin.rawText}`);
    const regCookie = extractCookieValue(tempLogin.headers.get('set-cookie'), 'sr_access');

    const enroll = await jsonFetch(`${gwBase}/auth/mfa/enroll`, {
      method: 'POST',
      headers: headers(regCookie),
      body: JSON.stringify({}),
    });
    assert.equal(enroll.status, 200, `mfa enroll failed: ${enroll.rawText}`);
    const secret = enroll.body.data.secret;
    const confirmCode = generateTotpCode(secret);

    const confirm = await jsonFetch(`${gwBase}/auth/mfa/confirm`, {
      method: 'POST',
      headers: headers(regCookie),
      body: JSON.stringify({ totpCode: confirmCode }),
    });
    assert.equal(confirm.status, 200, `mfa confirm failed: ${confirm.rawText}`);
    const recoveryCodes = confirm.body.data.recoveryCodes;

    // Login through /admin/login at current clock step.
    const loginRes = await jsonFetch(`${gwBase}/admin/login`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        email,
        password,
        totpCode: generateTotpCode(secret, now()),
      }),
    });
    assert.equal(loginRes.status, 200, `admin login failed: ${loginRes.rawText}`);
    const token = extractCookieValue(loginRes.headers.get('set-cookie'), 'sr_admin_access');

    const freshTotp = () => {
      advanceTotpStep();
      return generateTotpCode(secret, now());
    };

    return { id: userId, email, password, role, secret, recoveryCodes, token, freshTotp };
  }

  return {
    gwBase,
    headers,
    now,
    opsNow,
    advanceMs,
    advanceOpsMs,
    advanceTotpStep,
    setClockMs: (ms) => {
      clockMs = ms;
    },
    setEmailMode: (mode) => {
      emailMode = mode;
    },
    sentEmails,
    identity,
    identityRepo,
    operations,
    operationsRepo,
    alerting,
    signingSecret,
    createAdminWithMfa,
  };
}

test('Governance: roles, metadata, strict role-only validation, and separation of duties', async (t) => {
  const mesh = await startGovernanceMesh(t);
  const superA = await mesh.createAdminWithMfa({
    name: 'Super A',
    email: 'supera@saferoam.test',
    phone: '+15550000101',
    password: 'StrongPassword123!',
    role: 'super_admin',
  });
  const mod = await mesh.createAdminWithMfa({
    name: 'Mod One',
    email: 'mod1@saferoam.test',
    phone: '+15550000102',
    password: 'StrongPassword123!',
    role: 'moderator',
  });
  const auditor = await mesh.createAdminWithMfa({
    name: 'Auditor One',
    email: 'auditor1@saferoam.test',
    phone: '+15550000103',
    password: 'StrongPassword123!',
    role: 'auditor',
  });

  // GET /admin/roles returns { id, role, name, grantable, permissions }[]
  const rolesRes = await jsonFetch(`${mesh.gwBase}/admin/roles`, {
    headers: mesh.headers(superA.token),
  });
  assert.equal(rolesRes.status, 200);
  const superRoleEntry = rolesRes.body.data.find((r) => r.id === 'super_admin');
  assert.equal(superRoleEntry.grantable, false);
  assert.equal(superRoleEntry.role, 'super_admin');
  assert.ok(superRoleEntry.name);
  assert.ok(Array.isArray(superRoleEntry.permissions));
  for (const grantableRole of GRANTABLE_ADMIN_ROLES) {
    const entry = rolesRes.body.data.find((r) => r.id === grantableRole);
    assert.equal(entry.grantable, true);
  }

  // GET /admin/ui/metadata matches exported constants
  const metaRes = await jsonFetch(`${mesh.gwBase}/admin/ui/metadata`, {
    headers: mesh.headers(superA.token),
  });
  assert.equal(metaRes.status, 200);
  assert.deepEqual(
    metaRes.body.data.accessGrantStatuses.map((o) => o.value),
    [...ACCESS_GRANT_STATUSES]
  );
  assert.deepEqual(
    metaRes.body.data.accessGrantDurations.map((o) => o.value),
    [...ACCESS_GRANT_DURATION_HOURS]
  );
  assert.deepEqual(
    metaRes.body.data.grantableRoles.map((o) => o.value),
    [...GRANTABLE_ADMIN_ROLES]
  );

  // super_admin is never grantable
  const grantSuperRes = await jsonFetch(`${mesh.gwBase}/admin/governance/grants`, {
    method: 'POST',
    headers: mesh.headers(mod.token),
    body: JSON.stringify({
      targetRole: 'super_admin',
      durationHours: 1,
      reason: 'Trying to escalate to super admin',
      totpCode: mod.freshTotp(),
    }),
  });
  assert.equal(grantSuperRes.status, 400);

  // requestedPermissions is rejected by strict schema (role-only grants)
  const reqPermsRes = await jsonFetch(`${mesh.gwBase}/admin/governance/grants`, {
    method: 'POST',
    headers: mesh.headers(mod.token),
    body: JSON.stringify({
      targetRole: 'auditor',
      durationHours: 1,
      reason: 'Attempting to pass requestedPermissions',
      requestedPermissions: ['locations:read_sensitive'],
      totpCode: mod.freshTotp(),
    }),
  });
  assert.equal(reqPermsRes.status, 400);

  // Missing MFA rejected
  const noMfaRes = await jsonFetch(`${mesh.gwBase}/admin/governance/grants`, {
    method: 'POST',
    headers: mesh.headers(mod.token),
    body: JSON.stringify({
      targetRole: 'auditor',
      durationHours: 1,
      reason: 'No MFA code provided here',
    }),
  });
  assert.equal(noMfaRes.status, 400);

  // Non-super_admin cannot request for another admin
  const otherTargetRes = await jsonFetch(`${mesh.gwBase}/admin/governance/grants`, {
    method: 'POST',
    headers: mesh.headers(mod.token),
    body: JSON.stringify({
      targetAdminId: auditor.id,
      targetRole: 'auditor',
      durationHours: 1,
      reason: 'Moderator trying to request for auditor',
      totpCode: mod.freshTotp(),
    }),
  });
  assert.equal(otherTargetRes.status, 403);

  // Auditor is strictly read-only
  const auditorListRes = await jsonFetch(`${mesh.gwBase}/admin/governance/grants`, {
    headers: mesh.headers(auditor.token),
  });
  assert.equal(auditorListRes.status, 200);
  const auditorCreateRes = await jsonFetch(`${mesh.gwBase}/admin/governance/grants`, {
    method: 'POST',
    headers: mesh.headers(auditor.token),
    body: JSON.stringify({
      targetRole: 'moderator',
      durationHours: 1,
      reason: 'Auditor cannot request grants',
      totpCode: auditor.freshTotp(),
    }),
  });
  assert.equal(auditorCreateRes.status, 403);

  // super_admin cannot target another super_admin
  const targetSuperRes = await jsonFetch(`${mesh.gwBase}/admin/governance/grants`, {
    method: 'POST',
    headers: mesh.headers(superA.token),
    body: JSON.stringify({
      targetAdminId: superA.id,
      targetRole: 'moderator',
      durationHours: 1,
      reason: 'Targeting a super_admin should fail',
      totpCode: superA.freshTotp(),
    }),
  });
  assert.equal(targetSuperRes.status, 400);

  // Insufficient eligible super_admins for safety_operator (requires 2; only superA exists)
  const insufficientRes = await jsonFetch(`${mesh.gwBase}/admin/governance/grants`, {
    method: 'POST',
    headers: mesh.headers(mod.token),
    body: JSON.stringify({
      targetRole: 'safety_operator',
      durationHours: 4,
      reason: 'SECRET_REASON_MUST_NOT_LEAK_XYZ',
      totpCode: mod.freshTotp(),
    }),
  });
  assert.equal(insufficientRes.status, 409);
  assert.match(insufficientRes.body.message, /requires 2 distinct approver/i);

  // Hard-delete route must return 404
  const delRes = await jsonFetch(`${mesh.gwBase}/admin/governance/grants/some-id`, {
    method: 'DELETE',
    headers: mesh.headers(superA.token),
  });
  assert.equal(delRes.status, 404);
});

test('Governance: dual approval, non-grantable stripping, expiry on read, and immediate revocation', async (t) => {
  const mesh = await startGovernanceMesh(t);
  const super1 = await mesh.createAdminWithMfa({
    name: 'Super One',
    email: 'super1@saferoam.test',
    phone: '+15550000201',
    password: 'StrongPassword123!',
    role: 'super_admin',
  });
  const super2 = await mesh.createAdminWithMfa({
    name: 'Super Two',
    email: 'super2@saferoam.test',
    phone: '+15550000202',
    password: 'StrongPassword123!',
    role: 'super_admin',
  });
  const mod = await mesh.createAdminWithMfa({
    name: 'Mod Target',
    email: 'modtarget@saferoam.test',
    phone: '+15550000203',
    password: 'StrongPassword123!',
    role: 'moderator',
  });

  // Moderator cannot access incidents before grant
  const incBefore = await jsonFetch(`${mesh.gwBase}/admin/incidents`, {
    headers: mesh.headers(mod.token),
  });
  assert.equal(incBefore.status, 403);

  const secretReason = 'CONFIDENTIAL_TICKET_REASON_9988';
  const secretDecisionNote = 'PRIVATE_DECISION_NOTE_7766';

  // Request safety_operator grant (needs 2 distinct super_admin approvals)
  const createRes = await jsonFetch(`${mesh.gwBase}/admin/governance/grants`, {
    method: 'POST',
    headers: mesh.headers(mod.token),
    body: JSON.stringify({
      targetRole: 'safety_operator',
      durationHours: 1,
      reason: secretReason,
      totpCode: mod.freshTotp(),
    }),
  });
  assert.equal(createRes.status, 201, createRes.rawText);
  const grant = createRes.body.data;
  assert.equal(grant.status, 'pending');
  assert.equal(grant.requiredApprovals, 2);
  assert.equal(grant.notificationStatus, 'sent');
  assert.equal(grant.events.length, 1);

  // Duplicate pending (targetAdminId, targetRole) returns 409
  const dupRes = await jsonFetch(`${mesh.gwBase}/admin/governance/grants`, {
    method: 'POST',
    headers: mesh.headers(mod.token),
    body: JSON.stringify({
      targetRole: 'safety_operator',
      durationHours: 1,
      reason: 'Duplicate pending request should conflict',
      totpCode: mod.freshTotp(),
    }),
  });
  assert.equal(dupRes.status, 409);

  // Requester/target cannot approve own grant
  const selfApprove = await jsonFetch(`${mesh.gwBase}/admin/governance/grants/${grant.id}`, {
    method: 'PATCH',
    headers: mesh.headers(mod.token),
    body: JSON.stringify({
      version: grant.version,
      status: 'approved',
      totpCode: mod.freshTotp(),
    }),
  });
  assert.equal(selfApprove.status, 403);

  // First approval by super1 -> pending_second_approval (zero elevated permissions yet!)
  const approve1 = await jsonFetch(`${mesh.gwBase}/admin/governance/grants/${grant.id}`, {
    method: 'PATCH',
    headers: mesh.headers(super1.token),
    body: JSON.stringify({
      version: grant.version,
      status: 'approved',
      decisionNote: secretDecisionNote,
      totpCode: super1.freshTotp(),
    }),
  });
  assert.equal(approve1.status, 200, approve1.rawText);
  assert.equal(approve1.body.data.status, 'pending_second_approval');
  assert.equal(approve1.body.data.version, 2);

  // Still forbidden after 1/2 approvals
  const incAfterOne = await jsonFetch(`${mesh.gwBase}/admin/incidents`, {
    headers: mesh.headers(mod.token),
  });
  assert.equal(incAfterOne.status, 403);

  // Same approver (super1) cannot provide second approval
  const sameApprover = await jsonFetch(`${mesh.gwBase}/admin/governance/grants/${grant.id}`, {
    method: 'PATCH',
    headers: mesh.headers(super1.token),
    body: JSON.stringify({
      version: 2,
      status: 'approved',
      totpCode: super1.freshTotp(),
    }),
  });
  assert.equal(sameApprover.status, 403);

  // Stale version returns 409
  const stalePatch = await jsonFetch(`${mesh.gwBase}/admin/governance/grants/${grant.id}`, {
    method: 'PATCH',
    headers: mesh.headers(super2.token),
    body: JSON.stringify({
      version: 1,
      status: 'approved',
      totpCode: super2.freshTotp(),
    }),
  });
  assert.equal(stalePatch.status, 409);

  // Second distinct approval by super2 -> approved! expiresAt reset to approvedAt + 1h
  const super2Code = super2.freshTotp();
  const approvalTimeMs = mesh.now();
  const approve2 = await jsonFetch(`${mesh.gwBase}/admin/governance/grants/${grant.id}`, {
    method: 'PATCH',
    headers: mesh.headers(super2.token),
    body: JSON.stringify({
      version: 2,
      status: 'approved',
      totpCode: super2Code,
    }),
  });
  assert.equal(approve2.status, 200, approve2.rawText);
  assert.equal(approve2.body.data.status, 'approved');
  assert.equal(approve2.body.data.version, 3);
  assert.equal(approve2.body.data.events.length, 3);
  assert.equal(Date.parse(approve2.body.data.expiresAt), approvalTimeMs + 60 * 60 * 1000);

  // Moderator NOW has safety_operator permissions (e.g., incidents:read)
  const incAfterTwo = await jsonFetch(`${mesh.gwBase}/admin/incidents`, {
    headers: mesh.headers(mod.token),
  });
  assert.equal(incAfterTwo.status, 200);

  // Session reports effective permissions, strictly EXCLUDING NON_GRANTABLE_PERMISSIONS
  const sessionRes = await jsonFetch(`${mesh.gwBase}/admin/session`, {
    headers: mesh.headers(mod.token),
  });
  assert.equal(sessionRes.status, 200);
  const perms = sessionRes.body.data.admin.permissions;
  assert.ok(perms.includes('incidents:read'));
  for (const forbidden of NON_GRANTABLE_PERMISSIONS) {
    assert.equal(
      perms.includes(forbidden),
      false,
      `Grant must NEVER confer non-grantable permission "${forbidden}"`
    );
  }

  // Verify neither outbound emails nor audit_logs contain reason or decisionNote
  assert.ok(mesh.sentEmails.length > 0);
  for (const email of mesh.sentEmails) {
    const serialized = JSON.stringify(email);
    assert.equal(serialized.includes(secretReason), false, 'Email leaked grant reason!');
    assert.equal(serialized.includes(secretDecisionNote), false, 'Email leaked decisionNote!');
  }
  const logs = await mesh.operationsRepo.listAuditLogs(100);
  for (const log of logs) {
    const serialized = JSON.stringify(log);
    assert.equal(serialized.includes(secretReason), false, 'Audit log leaked grant reason!');
    assert.equal(serialized.includes(secretDecisionNote), false, 'Audit log leaked decisionNote!');
  }

  // Revoke active approved grant -> immediately kills ALL target sessions!
  const revokeRes = await jsonFetch(`${mesh.gwBase}/admin/governance/grants/${grant.id}`, {
    method: 'PATCH',
    headers: mesh.headers(super1.token),
    body: JSON.stringify({
      version: 3,
      status: 'revoked',
      totpCode: super1.freshTotp(),
    }),
  });
  assert.equal(revokeRes.status, 200, revokeRes.rawText);
  assert.equal(revokeRes.body.data.status, 'revoked');
  assert.equal(revokeRes.body.data.sessionsRevoked, true);

  // Target's existing session token is immediately rejected (401)
  const afterRevoke = await jsonFetch(`${mesh.gwBase}/admin/session`, {
    headers: mesh.headers(mod.token),
  });
  assert.equal(afterRevoke.status, 401);
});

test('Governance: expiry enforced without background job, lookup fallback, and non-blocking email failures', async (t) => {
  const mesh = await startGovernanceMesh(t);
  const super1 = await mesh.createAdminWithMfa({
    name: 'Super One',
    email: 'exp-s1@saferoam.test',
    phone: '+15550000301',
    password: 'StrongPassword123!',
    role: 'super_admin',
  });
  const mod = await mesh.createAdminWithMfa({
    name: 'Mod Exp',
    email: 'exp-mod@saferoam.test',
    phone: '+15550000302',
    password: 'StrongPassword123!',
    role: 'moderator',
  });

  // Unconfigured email provider returns honest 'not_configured' and grant still succeeds
  mesh.setEmailMode('unconfigured');
  const createRes = await jsonFetch(`${mesh.gwBase}/admin/governance/grants`, {
    method: 'POST',
    headers: mesh.headers(mod.token),
    body: JSON.stringify({
      targetRole: 'auditor',
      durationHours: 1,
      reason: 'Need temporary auditor read access',
      totpCode: mod.freshTotp(),
    }),
  });
  assert.equal(createRes.status, 201);
  assert.equal(createRes.body.data.notificationStatus, 'not_configured');
  const grantId = createRes.body.data.id;

  // Failing email provider returns honest 'failed' and approval still succeeds
  mesh.setEmailMode('fail');
  const approveRes = await jsonFetch(`${mesh.gwBase}/admin/governance/grants/${grantId}`, {
    method: 'PATCH',
    headers: mesh.headers(super1.token),
    body: JSON.stringify({
      version: 1,
      status: 'approved',
      totpCode: super1.freshTotp(),
    }),
  });
  assert.equal(approveRes.status, 200);
  assert.equal(approveRes.body.data.status, 'approved');
  assert.equal(approveRes.body.data.notificationStatus, 'failed');

  // Verify SOS alert_deliveries table untouched
  const alertDeliveries = await mesh.alerting.deliveryRepo?.listPendingRetries?.() ?? [];
  assert.equal(alertDeliveries.length, 0);

  // Moderator now has auditor's audit:read permission
  const auditDuringGrant = await jsonFetch(`${mesh.gwBase}/admin/audit-logs`, {
    headers: mesh.headers(mod.token),
  });
  assert.equal(auditDuringGrant.status, 200);

  // Change 7: Grant lookup failure falls back to base permissions only (no crash, no escalation)
  const origLookup = mesh.operationsRepo.listActiveApprovedGrantsForAdmin.bind(mesh.operationsRepo);
  mesh.operationsRepo.listActiveApprovedGrantsForAdmin = async () => {
    throw new Error('Simulated DB blip on grant table');
  };
  const auditDuringOutage = await jsonFetch(`${mesh.gwBase}/admin/audit-logs`, {
    headers: mesh.headers(mod.token),
  });
  assert.equal(auditDuringOutage.status, 403);
  mesh.operationsRepo.listActiveApprovedGrantsForAdmin = origLookup;

  // Advance operations clock by 61 minutes while the user's JWT session stays valid
  // (NO background reaper job exists or runs).
  mesh.advanceOpsMs(61 * 60 * 1000);

  // Expired grant immediately stops granting audit:read on the exact same open session!
  const auditAfterExpiry = await jsonFetch(`${mesh.gwBase}/admin/audit-logs`, {
    headers: mesh.headers(mod.token),
  });
  assert.equal(auditAfterExpiry.status, 403);

  // List reports effective status as 'expired' and PATCH returns 409
  const listRes = await jsonFetch(`${mesh.gwBase}/admin/governance/grants`, {
    headers: mesh.headers(mod.token),
  });
  assert.equal(listRes.status, 200);
  assert.equal(listRes.body.data[0].status, 'expired');

  const patchExpired = await jsonFetch(`${mesh.gwBase}/admin/governance/grants/${grantId}`, {
    method: 'PATCH',
    headers: mesh.headers(super1.token),
    body: JSON.stringify({
      version: 2,
      status: 'revoked',
      totpCode: super1.freshTotp(),
    }),
  });
  assert.equal(patchExpired.status, 409);
});

test('Governance: step-up MFA replay rejection, lockout, and 5/hour creation rate limit', async (t) => {
  const mesh = await startGovernanceMesh(t);
  await mesh.createAdminWithMfa({
    name: 'Super Approver',
    email: 'rl-s1@saferoam.test',
    phone: '+15550000401',
    password: 'StrongPassword123!',
    role: 'super_admin',
  });
  const mod = await mesh.createAdminWithMfa({
    name: 'Mod Rate',
    email: 'rl-mod@saferoam.test',
    phone: '+15550000402',
    password: 'StrongPassword123!',
    role: 'moderator',
  });
  const s2 = await mesh.createAdminWithMfa({
    name: 'Lockout Test',
    email: 'lockout@saferoam.test',
    phone: '+15550000403',
    password: 'StrongPassword123!',
    role: 'moderator',
  });

  // Same TOTP step replay rejected
  const firstCode = mod.freshTotp();
  const r1 = await jsonFetch(`${mesh.gwBase}/admin/governance/grants`, {
    method: 'POST',
    headers: mesh.headers(mod.token),
    body: JSON.stringify({
      targetRole: 'auditor',
      durationHours: 1,
      reason: 'First request using this TOTP step',
      totpCode: firstCode,
    }),
  });
  assert.equal(r1.status, 201);

  const replayRes = await jsonFetch(`${mesh.gwBase}/admin/governance/grants/${r1.body.data.id}`, {
    method: 'PATCH',
    headers: mesh.headers(mod.token),
    body: JSON.stringify({
      version: 1,
      status: 'revoked',
      totpCode: firstCode, // SAME 30s TOTP step -> MUST fail!
    }),
  });
  assert.equal(replayRes.status, 403);
  assert.equal(replayRes.body.code, 'MFA_REQUIRED');
  assert.equal(replayRes.body.details?.replayRejected, true);

  // Use a fresh step to withdraw request #1 so we can create 4 more (total 5/hour)
  const w1 = await jsonFetch(`${mesh.gwBase}/admin/governance/grants/${r1.body.data.id}`, {
    method: 'PATCH',
    headers: mesh.headers(mod.token),
    body: JSON.stringify({
      version: 1,
      status: 'revoked',
      totpCode: mod.freshTotp(),
    }),
  });
  assert.equal(w1.status, 200);

  // Create requests 2..5
  for (let i = 2; i <= 5; i += 1) {
    const create = await jsonFetch(`${mesh.gwBase}/admin/governance/grants`, {
      method: 'POST',
      headers: mesh.headers(mod.token),
      body: JSON.stringify({
        targetRole: 'auditor',
        durationHours: 1,
        reason: `Rate limit test grant request number ${i}`,
        totpCode: mod.freshTotp(),
      }),
    });
    assert.equal(create.status, 201, `request ${i} should succeed: ${create.rawText}`);
    const withdraw = await jsonFetch(`${mesh.gwBase}/admin/governance/grants/${create.body.data.id}`, {
      method: 'PATCH',
      headers: mesh.headers(mod.token),
      body: JSON.stringify({
        version: 1,
        status: 'revoked',
        totpCode: mod.freshTotp(),
      }),
    });
    assert.equal(withdraw.status, 200);
  }

  // 6th request in the same hour MUST return 429
  const sixth = await jsonFetch(`${mesh.gwBase}/admin/governance/grants`, {
    method: 'POST',
    headers: mesh.headers(mod.token),
    body: JSON.stringify({
      targetRole: 'auditor',
      durationHours: 1,
      reason: 'Sixth grant request should be rate limited',
      totpCode: mod.freshTotp(),
    }),
  });
  assert.equal(sixth.status, 429);

  // Step-up MFA failure lockout via internal endpoint
  let lockedOut = false;
  for (let i = 0; i < 6; i += 1) {
    try {
      await mesh.identity.useCases.verifyStepUpMfa(s2.id, {
        totpCode: '000000',
      });
    } catch (err) {
      if (err.statusCode === 429) {
        lockedOut = true;
        break;
      }
    }
  }
  assert.equal(lockedOut, true, 'Repeated step-up MFA failures must trigger lockout (429)');
});

test('Identity: tokens without iat rejected and same-second session_revoked_before boundary enforced', async (t) => {
  const baseMs = Math.floor(Date.now() / 1000) * 1000 + 200; // .200ms within current second
  const mesh = await startGovernanceMesh(t, { initialNowMs: baseMs });

  const admin = await mesh.createAdminWithMfa({
    name: 'Boundary Admin',
    email: 'boundary@saferoam.test',
    phone: '+15550000501',
    password: 'StrongPassword123!',
    role: 'moderator',
  });

  // 1. Token without iat is rejected at signature verification
  const payloadWithoutIat = Buffer.from(
    JSON.stringify({
      sub: admin.id,
      email: admin.email,
      role: admin.role,
      mfaVerified: true,
      exp: Math.floor(baseMs / 1000) + 3600,
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', mesh.signingSecret)
    .update(payloadWithoutIat)
    .digest('base64url');
  const tokenWithoutIat = `${payloadWithoutIat}.${sig}`;
  assert.equal(verifySignedSessionToken(tokenWithoutIat, mesh.signingSecret, baseMs), null);

  // 2. Token issued BEFORE revocation within the SAME second (.200ms)
  const preRevokeToken = signSessionToken(
    {
      sub: admin.id,
      email: admin.email,
      name: 'Boundary Admin',
      role: admin.role,
      isAdmin: true,
      isDuress: false,
      mfaVerified: true,
      jti: crypto.randomUUID(),
    },
    mesh.signingSecret,
    900,
    baseMs
  );

  // Revoke at .500ms within the exact same second
  mesh.setClockMs(baseMs + 300);
  await mesh.identity.useCases.revokeAllUserSessions(admin.id);

  // Pre-revocation token (iatMs = .200ms <= revokedBefore = .500ms) MUST return null (rejected)
  assert.equal(await mesh.identity.useCases.verifyAccessToken(preRevokeToken), null);

  // Token issued AFTER revocation within the SAME second (.700ms > .500ms) MUST be accepted
  const postRevokeMs = baseMs + 500;
  const postRevokeToken = signSessionToken(
    {
      sub: admin.id,
      email: admin.email,
      name: 'Boundary Admin',
      role: admin.role,
      isAdmin: true,
      isDuress: false,
      mfaVerified: true,
      jti: crypto.randomUUID(),
    },
    mesh.signingSecret,
    900,
    postRevokeMs
  );
  const verified = await mesh.identity.useCases.verifyAccessToken(postRevokeToken);
  assert.ok(verified);
  assert.equal(verified.sub, admin.id);
});
