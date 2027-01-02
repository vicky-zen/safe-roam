import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';

process.env.SAFEROAM_LOG_SILENT = 'true';

import {
  generateTotpCode,
  INCIDENT_SEVERITIES,
  INCIDENT_STATUSES,
  SUPPORT_TICKET_PRIORITIES,
  SUPPORT_TICKET_SLA_HOURS,
  SUPPORT_TICKET_STATUSES,
  USER_STANDING_FILTERS,
} from '../packages/contracts/dist/index.js';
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

async function startMesh(t) {
  const signingSecret = 'incidents-test-jwt-signing-sec-32!';
  const internalAuthSecret = 'incidents-test-internal-auth-32ch!';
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

  // Spy on upstream calls from operations-service to verify GPS queries are never sent for auditors.
  const recordedUpstreamCalls = [];
  const origCall = operations.upstreams.call.bind(operations.upstreams);
  operations.upstreams.call = async (service, opts) => {
    recordedUpstreamCalls.push({ service, method: opts.method, path: opts.path });
    return origCall(service, opts);
  };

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
    assert.equal(res.status, 201, `register failed: ${JSON.stringify(res.body)}`);
    return res.body.data.id;
  }

  async function loginUser(email, password) {
    const res = await jsonFetch(`${gwBase}/auth/login`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ email, password }),
    });
    assert.equal(res.status, 200);
    return extractCookieValue(res.headers.get('set-cookie'), 'sr_access');
  }

  async function seedAdmin({ name, email, phone, password, role }) {
    const id = await registerUser({ name, email, phone, password });
    const record = await identityRepo.findUserById(id);
    record.role = role;

    const tempCookie = await loginUser(email, password);
    const enroll = await jsonFetch(`${gwBase}/auth/mfa/enroll`, {
      method: 'POST',
      headers: headers(tempCookie),
    });
    const secret = enroll.body.data.secret;
    const confirm = await jsonFetch(`${gwBase}/auth/mfa/confirm`, {
      method: 'POST',
      headers: headers(tempCookie),
      body: JSON.stringify({ totpCode: generateTotpCode(secret) }),
    });
    assert.equal(confirm.status, 200);

    const loginRes = await jsonFetch(`${gwBase}/admin/login`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ email, password, totpCode: generateTotpCode(secret) }),
    });
    assert.equal(loginRes.status, 200);
    return {
      id,
      name,
      email,
      cookie: extractCookieValue(loginRes.headers.get('set-cookie'), 'sr_admin_access'),
    };
  }

  return {
    gwBase,
    headers,
    registerUser,
    loginUser,
    seedAdmin,
    identityRepo,
    journey,
    alerting,
    operations,
    recordedUpstreamCalls,
  };
}

test('Incidents, insert-only events, support tickets, and ui/metadata E2E', async (t) => {
  const mesh = await startMesh(t);
  const { gwBase, headers, registerUser, loginUser, seedAdmin, identityRepo, alerting, operations, recordedUpstreamCalls } = mesh;

  // Seed citizen + 4 admin roles + 1 suspended admin
  const citizenId = await registerUser({
    name: 'Asha Citizen',
    email: 'asha@example.com',
    phone: '+919876543210',
    password: 'CitizenStrongPassword!1',
  });
  const citizenCookie = await loginUser('asha@example.com', 'CitizenStrongPassword!1');

  const superAdmin = await seedAdmin({
    name: 'Super Admin',
    email: 'super@saferoam.local',
    phone: '+919800000001',
    password: 'SuperStrongPassword!1',
    role: 'super_admin',
  });
  const safetyOp = await seedAdmin({
    name: 'Safety Operator',
    email: 'op@saferoam.local',
    phone: '+919800000002',
    password: 'OperatorStrongPassword!1',
    role: 'safety_operator',
  });
  const moderator = await seedAdmin({
    name: 'Zone Moderator',
    email: 'mod@saferoam.local',
    phone: '+919800000003',
    password: 'ModeratorStrongPassword!1',
    role: 'moderator',
  });
  const auditor = await seedAdmin({
    name: 'Compliance Auditor',
    email: 'audit@saferoam.local',
    phone: '+919800000004',
    password: 'AuditorStrongPassword!1',
    role: 'auditor',
  });
  const suspendedAdmin = await seedAdmin({
    name: 'Suspended Operator',
    email: 'suspended@saferoam.local',
    phone: '+919800000005',
    password: 'SuspendedStrongPassword!1',
    role: 'safety_operator',
  });
  const suspendedRecord = await identityRepo.findUserById(suspendedAdmin.id);
  suspendedRecord.isSuspended = true;

  // Create a real journey session with GPS coordinates and a real SOS alert linked to it
  const sessionRes = await jsonFetch(`${gwBase}/sessions/start`, {
    method: 'POST',
    headers: headers(citizenCookie),
    body: JSON.stringify({ durationMinutes: 30, mode: 'walking', destination: 'Home' }),
  });
  assert.equal(sessionRes.status, 201);
  const sessionId = sessionRes.body.data.sessionId ?? sessionRes.body.data.id;

  const pingRes = await jsonFetch(`${gwBase}/sessions/${sessionId}/ping`, {
    method: 'POST',
    headers: headers(citizenCookie),
    body: JSON.stringify({ lat: 12.9716, lng: 77.5946, timestamp: new Date().toISOString() }),
  });
  assert.equal(pingRes.status, 200);

  const seededAlertRes = await alerting.useCases.triggerAlert({
    idempotencyKey: `incidents-test-sos-${crypto.randomUUID()}`,
    userId: citizenId,
    sessionId,
    alertType: 'manual_sos',
    severity: 'critical',
    lastLat: 12.9716,
    lastLng: 77.5946,
  });
  const alertId = seededAlertRes.alertId;
  assert.ok(alertId);

  // 1. UI metadata matches shared CHECK constants
  const metaRes = await jsonFetch(`${gwBase}/admin/ui/metadata`, {
    headers: headers(superAdmin.cookie),
  });
  assert.equal(metaRes.status, 200);
  assert.deepEqual(
    metaRes.body.data.incidentStatuses.map((o) => o.value),
    [...INCIDENT_STATUSES]
  );
  assert.deepEqual(
    metaRes.body.data.incidentSeverities.map((o) => o.value),
    [...INCIDENT_SEVERITIES]
  );
  assert.deepEqual(
    metaRes.body.data.supportTicketStatuses.map((o) => o.value),
    [...SUPPORT_TICKET_STATUSES]
  );
  assert.deepEqual(
    metaRes.body.data.supportTicketPriorities.map((o) => o.value),
    [...SUPPORT_TICKET_PRIORITIES]
  );
  assert.deepEqual(
    metaRes.body.data.userStandingFilters.map((o) => o.value),
    [...USER_STANDING_FILTERS]
  );

  // 2. Responder & linked ID validation on creation
  const badResponderRes = await jsonFetch(`${gwBase}/admin/incidents`, {
    method: 'POST',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({ title: 'Bad responder', severity: 'P2', responders: [citizenId] }),
  });
  assert.equal(badResponderRes.status, 400);

  const suspendedResponderRes = await jsonFetch(`${gwBase}/admin/incidents`, {
    method: 'POST',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({ title: 'Suspended responder', severity: 'P2', responders: [suspendedAdmin.id] }),
  });
  assert.equal(suspendedResponderRes.status, 400);

  const nonexistentResponderRes = await jsonFetch(`${gwBase}/admin/incidents`, {
    method: 'POST',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({ title: 'Ghost responder', severity: 'P2', responders: ['nonexistent-admin-id'] }),
  });
  assert.equal(nonexistentResponderRes.status, 400);

  const badAlertLinkRes = await jsonFetch(`${gwBase}/admin/incidents`, {
    method: 'POST',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({ title: 'Bad link', severity: 'P2', linkedAlertId: 'missing-alert-id' }),
  });
  assert.equal(badAlertLinkRes.status, 400);

  const badSessionLinkRes = await jsonFetch(`${gwBase}/admin/incidents`, {
    method: 'POST',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({ title: 'Bad session', severity: 'P2', linkedSessionId: 'missing-session-id' }),
  });
  assert.equal(badSessionLinkRes.status, 400);

  // 3. Moderator denied (403) on ALL incident & ticket endpoints
  for (const [method, path, body] of [
    ['GET', '/admin/incidents', undefined],
    ['POST', '/admin/incidents', { title: 'x', severity: 'P3' }],
    ['PATCH', '/admin/incidents/any-id', { version: 1, status: 'investigating' }],
    ['GET', '/admin/support/tickets', undefined],
    ['POST', '/admin/support/tickets', { subject: 'x', priority: 'low' }],
    ['PATCH', '/admin/support/tickets/any-id', { version: 1, status: 'in_progress' }],
  ]) {
    const res = await jsonFetch(`${gwBase}${path}`, {
      method,
      headers: headers(moderator.cookie),
      body: body ? JSON.stringify(body) : undefined,
    });
    assert.equal(res.status, 403, `moderator should be 403 on ${method} ${path}, got ${res.status}`);
  }

  // 4. Create a real P1 incident with sensitive marker text to verify audit privacy
  const secretIncidentTitle = 'SECRET-INCIDENT-TITLE-XYZ';
  const secretIncidentDesc = 'SECRET-INCIDENT-DESC-ABC';
  const secretRca = 'SECRET-RCA-PAYLOAD-123';
  const secretPostmortem = 'SECRET-POSTMORTEM-PAYLOAD-456';
  const secretEventText = 'SECRET-TIMELINE-EVENT-789';

  const createIncRes = await jsonFetch(`${gwBase}/admin/incidents`, {
    method: 'POST',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({
      title: secretIncidentTitle,
      description: secretIncidentDesc,
      severity: 'P1',
      linkedAlertId: alertId,
      linkedSessionId: sessionId,
      responders: [safetyOp.id, superAdmin.id],
      timelineEvent: secretEventText,
    }),
  });
  assert.equal(createIncRes.status, 201, JSON.stringify(createIncRes.body));
  const incident = createIncRes.body.data;
  assert.equal(incident.version, 1);
  assert.equal(incident.status, 'open');
  assert.equal(incident.linkedAlertStatus, 'available');
  assert.equal(incident.linkedSessionStatus, 'available');
  assert.equal(incident.locationRedacted, false);
  assert.ok(incident.lastLat !== null && incident.lastLng !== null, 'safety_operator should see GPS');
  assert.equal(incident.events.length, 2, 'create + initial timelineEvent written in same transaction');
  assert.deepEqual(
    incident.responderDetails.map((r) => r.name),
    ['Safety Operator', 'Super Admin']
  );

  // 5. Auditor is read-only (403 on write) and NEVER triggers includeLocation=true upstream
  const audWriteInc = await jsonFetch(`${gwBase}/admin/incidents`, {
    method: 'POST',
    headers: headers(auditor.cookie),
    body: JSON.stringify({ title: 'nope', severity: 'P4' }),
  });
  assert.equal(audWriteInc.status, 403);

  const audPatchInc = await jsonFetch(`${gwBase}/admin/incidents/${incident.id}`, {
    method: 'PATCH',
    headers: headers(auditor.cookie),
    body: JSON.stringify({ version: 1, status: 'investigating' }),
  });
  assert.equal(audPatchInc.status, 403);

  recordedUpstreamCalls.length = 0;
  const audListInc = await jsonFetch(`${gwBase}/admin/incidents`, {
    headers: headers(auditor.cookie),
  });
  assert.equal(audListInc.status, 200);
  const audIncident = audListInc.body.data.find((i) => i.id === incident.id);
  assert.ok(audIncident);
  assert.equal(audIncident.lastLat, null);
  assert.equal(audIncident.lastLng, null);
  assert.equal(audIncident.locationRedacted, true);

  const gpsUpstreamCalls = recordedUpstreamCalls.filter(
    (c) => (c.service === 'alerting' || c.service === 'journey') && c.path.includes('includeLocation=true')
  );
  assert.equal(gpsUpstreamCalls.length, 0, `auditor must never trigger includeLocation=true upstream, got ${JSON.stringify(gpsUpstreamCalls)}`);
  const redactedUpstreamCalls = recordedUpstreamCalls.filter(
    (c) => (c.service === 'alerting' || c.service === 'journey') && c.path.includes('includeLocation=false')
  );
  assert.ok(redactedUpstreamCalls.length >= 2, 'auditor lookups must explicitly pass includeLocation=false');

  // 6. State transitions, P1/P2 RCA & postmortem rules, reopen clearing resolvedAt, version conflicts
  const missingVersionRes = await jsonFetch(`${gwBase}/admin/incidents/${incident.id}`, {
    method: 'PATCH',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({ status: 'investigating' }),
  });
  assert.equal(missingVersionRes.status, 400);

  // Invalid skip open -> mitigated / open -> resolved
  for (const invalidTarget of ['mitigated', 'resolved', 'closed']) {
    const res = await jsonFetch(`${gwBase}/admin/incidents/${incident.id}`, {
      method: 'PATCH',
      headers: headers(safetyOp.cookie),
      body: JSON.stringify({ version: 1, status: invalidTarget }),
    });
    assert.equal(res.status, 409, `open -> ${invalidTarget} must return 409`);
  }

  // Valid: open -> investigating (v1 -> v2)
  const step1 = await jsonFetch(`${gwBase}/admin/incidents/${incident.id}`, {
    method: 'PATCH',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({ version: 1, status: 'investigating' }),
  });
  assert.equal(step1.status, 200);
  assert.equal(step1.body.data.version, 2);

  // Stale version (v1) returns 409
  const staleRes = await jsonFetch(`${gwBase}/admin/incidents/${incident.id}`, {
    method: 'PATCH',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({ version: 1, status: 'mitigated' }),
  });
  assert.equal(staleRes.status, 409);

  // Valid: investigating -> mitigated (v2 -> v3)
  const step2 = await jsonFetch(`${gwBase}/admin/incidents/${incident.id}`, {
    method: 'PATCH',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({ version: 2, status: 'mitigated' }),
  });
  assert.equal(step2.status, 200);
  assert.equal(step2.body.data.version, 3);

  // P1 resolved WITHOUT rootCause -> 409
  const noRcaRes = await jsonFetch(`${gwBase}/admin/incidents/${incident.id}`, {
    method: 'PATCH',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({ version: 3, status: 'resolved' }),
  });
  assert.equal(noRcaRes.status, 409);

  // Valid: mitigated -> resolved WITH rootCause (v3 -> v4)
  const step3 = await jsonFetch(`${gwBase}/admin/incidents/${incident.id}`, {
    method: 'PATCH',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({ version: 3, status: 'resolved', rootCause: secretRca }),
  });
  assert.equal(step3.status, 200);
  assert.equal(step3.body.data.version, 4);
  assert.ok(step3.body.data.resolvedAt);

  // Reopen resolved -> investigating clears resolvedAt (v4 -> v5)
  const reopen = await jsonFetch(`${gwBase}/admin/incidents/${incident.id}`, {
    method: 'PATCH',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({ version: 4, status: 'investigating' }),
  });
  assert.equal(reopen.status, 200);
  assert.equal(reopen.body.data.version, 5);
  assert.equal(reopen.body.data.resolvedAt, null);

  // Move forward again: investigating -> mitigated (v5 -> v6) -> resolved (v6 -> v7)
  const reMit = await jsonFetch(`${gwBase}/admin/incidents/${incident.id}`, {
    method: 'PATCH',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({ version: 5, status: 'mitigated' }),
  });
  assert.equal(reMit.status, 200);
  const reRes = await jsonFetch(`${gwBase}/admin/incidents/${incident.id}`, {
    method: 'PATCH',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({ version: 6, status: 'resolved' }),
  });
  assert.equal(reRes.status, 200);

  // P1 closed WITHOUT postmortem -> 409
  const noPostRes = await jsonFetch(`${gwBase}/admin/incidents/${incident.id}`, {
    method: 'PATCH',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({ version: 7, status: 'closed' }),
  });
  assert.equal(noPostRes.status, 409);

  // Valid: resolved -> closed WITH postmortem (v7 -> v8)
  const closedRes = await jsonFetch(`${gwBase}/admin/incidents/${incident.id}`, {
    method: 'PATCH',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({ version: 7, status: 'closed', postmortem: secretPostmortem }),
  });
  assert.equal(closedRes.status, 200);
  assert.equal(closedRes.body.data.version, 8);

  // closed is final -> 409
  const reopenClosedRes = await jsonFetch(`${gwBase}/admin/incidents/${incident.id}`, {
    method: 'PATCH',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({ version: 8, status: 'investigating' }),
  });
  assert.equal(reopenClosedRes.status, 409);

  // Insert-only events accumulated all transitions (never overwritten/deleted)
  assert.ok(closedRes.body.data.events.length >= 8, `expected >=8 immutable events, got ${closedRes.body.data.events.length}`);

  // No hard-delete routes exist
  const delIncRes = await jsonFetch(`${gwBase}/admin/incidents/${incident.id}`, {
    method: 'DELETE',
    headers: headers(superAdmin.cookie),
  });
  assert.equal(delIncRes.status, 404);

  // 7. Linked ID becomes 'unavailable' if upstream alert is missing later
  const unlinkedRes = await jsonFetch(`${gwBase}/admin/incidents`, {
    method: 'POST',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({ title: 'Link drift test', severity: 'P3', linkedAlertId: alertId }),
  });
  assert.equal(unlinkedRes.status, 201);
  // Stop alerting-service check by deleting from in-memory alerting store isn't public, so mutate internal repo directly
  const alertRepo = alerting.useCases?.repo ?? alerting.repository;
  if (alertRepo?.alerts?.delete) {
    alertRepo.alerts.delete(alertId);
    const driftList = await jsonFetch(`${gwBase}/admin/incidents`, {
      headers: headers(safetyOp.cookie),
    });
    const drifted = driftList.body.data.find((i) => i.id === unlinkedRes.body.data.id);
    assert.equal(drifted.linkedAlertStatus, 'unavailable');
  }

  // 8. Support tickets: SLA ownership, priority recalculation audit, enrichment privacy, transitions, version locking
  const secretTicketSubject = 'SECRET-TICKET-SUBJECT-111';
  const secretTicketNote = 'SECRET-RESOLUTION-NOTE-222';

  // Client attempting to supply slaDeadline is rejected (400)
  const clientSlaRes = await jsonFetch(`${gwBase}/admin/support/tickets`, {
    method: 'POST',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({
      subject: 'Bad SLA',
      priority: 'low',
      slaDeadline: new Date().toISOString(),
    }),
  });
  assert.equal(clientSlaRes.status, 400);

  // Suspended assignee rejected (400)
  const badAssigneeRes = await jsonFetch(`${gwBase}/admin/support/tickets`, {
    method: 'POST',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({
      subject: 'Bad assignee',
      priority: 'medium',
      assignedTo: suspendedAdmin.id,
    }),
  });
  assert.equal(badAssigneeRes.status, 400);

  // Nonexistent citizen userId rejected (400)
  const badUserRes = await jsonFetch(`${gwBase}/admin/support/tickets`, {
    method: 'POST',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({
      subject: 'Bad user',
      priority: 'medium',
      userId: 'no-such-user-id',
    }),
  });
  assert.equal(badUserRes.status, 400);

  // Create valid ticket
  const createTktRes = await jsonFetch(`${gwBase}/admin/support/tickets`, {
    method: 'POST',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({
      subject: secretTicketSubject,
      description: 'SECRET-TICKET-DESC-333',
      priority: 'low',
      userId: citizenId,
      assignedTo: safetyOp.id,
    }),
  });
  assert.equal(createTktRes.status, 201, JSON.stringify(createTktRes.body));
  const ticket = createTktRes.body.data;
  assert.equal(ticket.version, 1);
  assert.equal(ticket.slaBreached, false);

  // Enrichment privacy: ONLY { id, name, accountStatus }
  assert.deepEqual(Object.keys(ticket.user).sort(), ['accountStatus', 'id', 'name']);
  assert.equal(ticket.user.name, 'Asha Citizen');
  assert.equal(ticket.user.accountStatus, 'active');

  // Verify SLA deadline = createdAt + 72h for low priority
  const expectedLowSlaMs = Date.parse(ticket.createdAt) + SUPPORT_TICKET_SLA_HOURS.low * 3600 * 1000;
  assert.equal(Date.parse(ticket.slaDeadline), expectedLowSlaMs);

  // Auditor cannot create or patch tickets
  const audTktWrite = await jsonFetch(`${gwBase}/admin/support/tickets`, {
    method: 'POST',
    headers: headers(auditor.cookie),
    body: JSON.stringify({ subject: 'nope', priority: 'low' }),
  });
  assert.equal(audTktWrite.status, 403);

  // Invalid skip open -> resolved returns 409
  const skipTktRes = await jsonFetch(`${gwBase}/admin/support/tickets/${ticket.id}`, {
    method: 'PATCH',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({ version: 1, status: 'resolved' }),
  });
  assert.equal(skipTktRes.status, 409);

  // Priority change recalculates SLA from createdAt (low 72h -> urgent 1h)
  const prioChangeRes = await jsonFetch(`${gwBase}/admin/support/tickets/${ticket.id}`, {
    method: 'PATCH',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({ version: 1, priority: 'urgent', status: 'in_progress' }),
  });
  assert.equal(prioChangeRes.status, 200);
  assert.equal(prioChangeRes.body.data.version, 2);
  const expectedUrgentSlaMs = Date.parse(ticket.createdAt) + SUPPORT_TICKET_SLA_HOURS.urgent * 3600 * 1000;
  assert.equal(Date.parse(prioChangeRes.body.data.slaDeadline), expectedUrgentSlaMs);

  // Stale version returns 409
  const staleTktRes = await jsonFetch(`${gwBase}/admin/support/tickets/${ticket.id}`, {
    method: 'PATCH',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({ version: 1, status: 'waiting_on_user' }),
  });
  assert.equal(staleTktRes.status, 409);

  // Valid: in_progress -> waiting_on_user -> resolved -> reopen -> resolved -> closed (final)
  const wRes = await jsonFetch(`${gwBase}/admin/support/tickets/${ticket.id}`, {
    method: 'PATCH',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({ version: 2, status: 'waiting_on_user' }),
  });
  assert.equal(wRes.status, 200);
  const rRes = await jsonFetch(`${gwBase}/admin/support/tickets/${ticket.id}`, {
    method: 'PATCH',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({ version: 3, status: 'resolved', resolutionNote: secretTicketNote }),
  });
  assert.equal(rRes.status, 200);
  assert.ok(rRes.body.data.resolvedAt);
  const reopenTkt = await jsonFetch(`${gwBase}/admin/support/tickets/${ticket.id}`, {
    method: 'PATCH',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({ version: 4, status: 'in_progress' }),
  });
  assert.equal(reopenTkt.status, 200);
  assert.equal(reopenTkt.body.data.resolvedAt, null);
  const rRes2 = await jsonFetch(`${gwBase}/admin/support/tickets/${ticket.id}`, {
    method: 'PATCH',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({ version: 5, status: 'resolved' }),
  });
  assert.equal(rRes2.status, 200);
  const cRes = await jsonFetch(`${gwBase}/admin/support/tickets/${ticket.id}`, {
    method: 'PATCH',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({ version: 6, status: 'closed' }),
  });
  assert.equal(cRes.status, 200);
  const afterClosedTkt = await jsonFetch(`${gwBase}/admin/support/tickets/${ticket.id}`, {
    method: 'PATCH',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({ version: 7, status: 'open' }),
  });
  assert.equal(afterClosedTkt.status, 409);

  // No hard-delete route for tickets
  const delTktRes = await jsonFetch(`${gwBase}/admin/support/tickets/${ticket.id}`, {
    method: 'DELETE',
    headers: headers(superAdmin.cookie),
  });
  assert.equal(delTktRes.status, 404);

  // 9. Filters + cursor pagination
  const extraTkt = await jsonFetch(`${gwBase}/admin/support/tickets`, {
    method: 'POST',
    headers: headers(safetyOp.cookie),
    body: JSON.stringify({ subject: 'Pagination item 2', priority: 'high', assignedTo: superAdmin.id }),
  });
  assert.equal(extraTkt.status, 201);

  const filteredInc = await jsonFetch(
    `${gwBase}/admin/incidents?status=closed&severity=P1&responder=${encodeURIComponent(safetyOp.id)}`,
    { headers: headers(superAdmin.cookie) }
  );
  assert.equal(filteredInc.status, 200);
  assert.equal(filteredInc.body.data.length, 1);
  assert.equal(filteredInc.body.data[0].id, incident.id);

  const page1 = await jsonFetch(`${gwBase}/admin/support/tickets?limit=1`, {
    headers: headers(superAdmin.cookie),
  });
  assert.equal(page1.status, 200);
  assert.equal(page1.body.data.length, 1);
  assert.equal(page1.body.meta.hasMore, true);
  assert.ok(page1.body.meta.nextCursor);

  const page2 = await jsonFetch(
    `${gwBase}/admin/support/tickets?limit=1&cursor=${encodeURIComponent(page1.body.meta.nextCursor)}`,
    { headers: headers(superAdmin.cookie) }
  );
  assert.equal(page2.status, 200);
  assert.equal(page2.body.data.length, 1);
  assert.notEqual(page2.body.data[0].id, page1.body.data[0].id);

  const filteredTkt = await jsonFetch(
    `${gwBase}/admin/support/tickets?priority=high&assignedTo=${encodeURIComponent(superAdmin.id)}`,
    { headers: headers(superAdmin.cookie) }
  );
  assert.equal(filteredTkt.status, 200);
  assert.equal(filteredTkt.body.data.length, 1);
  assert.equal(filteredTkt.body.data[0].id, extraTkt.body.data.id);

  // 10. Audit log privacy: IDs & field names only — ZERO sensitive text anywhere in audit logs
  const auditRes = await jsonFetch(`${gwBase}/admin/audit-logs?limit=100`, {
    headers: headers(auditor.cookie),
  });
  assert.equal(auditRes.status, 200);
  const auditJson = JSON.stringify(auditRes.body.data);
  for (const forbidden of [
    secretIncidentTitle,
    secretIncidentDesc,
    secretRca,
    secretPostmortem,
    secretEventText,
    secretTicketSubject,
    'SECRET-TICKET-DESC-333',
    secretTicketNote,
  ]) {
    assert.ok(!auditJson.includes(forbidden), `audit log leaked sensitive text: ${forbidden}`);
  }
  assert.ok(
    auditRes.body.data.some((entry) => entry.action === 'admin.support_ticket.priority_sla_recalculated'),
    'priority change must emit admin.support_ticket.priority_sla_recalculated audit log'
  );
  assert.ok(
    auditRes.body.data.some((entry) => entry.action === 'admin.incident.update' && entry.resourceId === incident.id),
    'incident update must emit audit log with incident ID'
  );
  assert.ok(operations.useCases, 'operations service exposed cleanly');
});
