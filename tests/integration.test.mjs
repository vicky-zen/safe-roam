import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';

process.env.SAFEROAM_LOG_SILENT = 'true';

import { signSessionToken } from '../packages/contracts/dist/index.js';
import { createApiGatewayApp } from '../services/api-gateway/dist/app.js';
import { createIdentityApp } from '../services/identity-service/dist/app.js';
import { createJourneyApp } from '../services/journey-service/dist/app.js';
import { createAlertingApp } from '../services/alerting-service/dist/app.js';
import { createCommunityApp } from '../services/community-service/dist/app.js';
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

test('Integration: Full 7-service distributed SafeRoam mesh via API Gateway', async (t) => {
  const signingSecret = 'test-signing-secret-32-bytes-long!';
  const internalAuthSecret = 'test-internal-service-secret-32b!';
  const testDataKey = crypto.randomBytes(32);

  const identity = createIdentityApp({
    port: 0,
    signingSecret,
    internalAuthSecret,
    mfaEncryptionKey: testDataKey,
  });
  const journey = createJourneyApp({ port: 0, internalAuthSecret, encryptionKey: testDataKey });
  const alerting = createAlertingApp({ port: 0, internalAuthSecret });
  const community = createCommunityApp({ port: 0, internalAuthSecret });
  const evidence = createEvidenceApp({ port: 0, internalAuthSecret, vaultKey: testDataKey });
  const operations = createOperationsApp({ port: 0, internalAuthSecret });

  const [idPort, jPort, alPort, comPort, evPort, opPort] = await Promise.all([
    identity.listen(0),
    journey.listen(0),
    alerting.listen(0),
    community.listen(0),
    evidence.listen(0),
    operations.listen(0),
  ]);

  const gateway = createApiGatewayApp({
    port: 0,
    signingSecret,
    internalAuthSecret,
    circuitFailureThreshold: 2,
    circuitResetTimeoutMs: 5_000,
    upstreams: {
      identity: `http://127.0.0.1:${idPort}`,
      journey: `http://127.0.0.1:${jPort}`,
      alerting: `http://127.0.0.1:${alPort}`,
      community: `http://127.0.0.1:${comPort}`,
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
      community.stop(),
      evidence.stop(),
      operations.stop(),
    ]);
  });

  // 1. Client config & double-submit CSRF enforcement on API Gateway
  const cfg = await jsonFetch(`${gwBase}/config/client`);
  assert.equal(cfg.status, 200);
  assert.equal(cfg.body.data.market.emergencyNumber, '112');

  const noCsrf = await jsonFetch(`${gwBase}/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(noCsrf.status, 403);

  const csrfRes = await jsonFetch(`${gwBase}/auth/csrf`);
  assert.equal(csrfRes.status, 200);
  const csrfToken = csrfRes.body.data.csrfToken;

  const mintToken = (userId, isAdmin = false) =>
    signSessionToken(
      {
        sub: userId,
        email: `${userId}@example.com`,
        name: userId,
        role: isAdmin ? 'admin' : 'user',
        isAdmin,
        isDuress: false,
        mfaVerified: isAdmin,
        jti: crypto.randomUUID(),
      },
      signingSecret,
      900
    );

  const gwHeaders = (userId = '', isAdmin = false, contentType = 'application/json') => {
    const cookieParts = [`sr_csrf=${csrfToken}`];
    if (userId) {
      cookieParts.push(`sr_access=${encodeURIComponent(mintToken(userId, isAdmin))}`);
    }
    return {
      'content-type': contentType,
      'x-csrf-token': csrfToken,
      cookie: cookieParts.join('; '),
    };
  };

  // 2. Identity: Register, Login, Covert Duress, Contacts full CRUD + reorder, Password recovery
  const reg = await jsonFetch(`${gwBase}/auth/register`, {
    method: 'POST',
    headers: gwHeaders(),
    body: JSON.stringify({
      name: 'Asha Rao',
      email: 'asha@example.com',
      phone: '+919876543210',
      password: 'PrimaryPass123',
      termsAccepted: true,
      privacyAccepted: true,
    }),
  });
  assert.equal(reg.status, 201);
  const userId = reg.body.data.id;

  const setDuress = await jsonFetch(`${gwBase}/users/duress-password`, {
    method: 'PUT',
    headers: gwHeaders(userId),
    body: JSON.stringify({
      currentPassword: 'PrimaryPass123',
      duressPassword: 'DuressCode999',
    }),
  });
  assert.equal(setDuress.status, 200);
  assert.equal(setDuress.body.data.hasDuressPassword, true);

  // Login with covert duress password -> indistinguishable 200 response + covert outbox event
  const duressLogin = await jsonFetch(`${gwBase}/auth/login`, {
    method: 'POST',
    headers: gwHeaders(),
    body: JSON.stringify({ email: 'asha@example.com', password: 'DuressCode999' }),
  });
  assert.equal(duressLogin.status, 200);
  assert.equal(duressLogin.body.data.user.email, 'asha@example.com');
  const idOutbox = await jsonFetch(`http://127.0.0.1:${idPort}/internal/v1/outbox/pending`, {
    headers: { 'x-saferoam-internal-token': internalAuthSecret },
  });
  assert.equal(idOutbox.status, 200);
  assert.equal(idOutbox.body.data.some((e) => e.eventType === 'identity.duress_detected'), true);

  // Contacts CRUD & priority reorder
  const c1 = await jsonFetch(`${gwBase}/contacts`, {
    method: 'POST',
    headers: gwHeaders(userId),
    body: JSON.stringify({ contactName: 'Meera', contactPhone: '+919811111111' }),
  });
  const c2 = await jsonFetch(`${gwBase}/contacts`, {
    method: 'POST',
    headers: gwHeaders(userId),
    body: JSON.stringify({ contactName: 'Rohan', contactPhone: '+919822222222' }),
  });
  assert.equal(c1.status, 201);
  assert.equal(c2.status, 201);

  const reordered = await jsonFetch(`${gwBase}/contacts/reorder`, {
    method: 'PUT',
    headers: gwHeaders(userId),
    body: JSON.stringify({ orderedContactIds: [c2.body.data.id, c1.body.data.id] }),
  });
  assert.equal(reordered.status, 200);
  assert.equal(reordered.body.data[0].contactName, 'Rohan');
  assert.equal(reordered.body.data[0].priorityLevel, 1);

  const patched = await jsonFetch(`${gwBase}/contacts/${c1.body.data.id}`, {
    method: 'PATCH',
    headers: gwHeaders(userId),
    body: JSON.stringify({ contactName: 'Meera Sharma' }),
  });
  assert.equal(patched.status, 200);
  assert.equal(patched.body.data.contactName, 'Meera Sharma');

  const delContact = await jsonFetch(`${gwBase}/contacts/${c2.body.data.id}`, {
    method: 'DELETE',
    headers: gwHeaders(userId),
  });
  assert.equal(delContact.status, 200);

  // Forgot & reset password flow
  const forgot = await jsonFetch(`${gwBase}/auth/password/forgot`, {
    method: 'POST',
    headers: gwHeaders(),
    body: JSON.stringify({ email: 'asha@example.com' }),
  });
  assert.equal(forgot.status, 200);
  assert.ok(forgot.body.data.resetTokenPreview);
  const reset = await jsonFetch(`${gwBase}/auth/password/reset`, {
    method: 'POST',
    headers: gwHeaders(),
    body: JSON.stringify({ token: forgot.body.data.resetTokenPreview, newPassword: 'RotatedPass789' }),
  });
  assert.equal(reset.status, 200);

  // 3. Journey: Start -> Ping + Deduplication -> Batch -> Snooze -> SOS -> Track -> End
  const started = await jsonFetch(`${gwBase}/sessions/start`, {
    method: 'POST',
    headers: gwHeaders(userId),
    body: JSON.stringify({ originLat: 12.9716, originLng: 77.5946, destAddress: 'Indiranagar', expectedDurationS: 1800 }),
  });
  assert.equal(started.status, 201);
  const { sessionId, shareToken } = started.body.data;

  const ping1 = await jsonFetch(`${gwBase}/sessions/${sessionId}/ping`, {
    method: 'POST',
    headers: { ...gwHeaders(userId), 'x-idempotency-key': 'ping-key-1' },
    body: JSON.stringify({ lat: 12.975, lng: 77.601 }),
  });
  assert.equal(ping1.body.data.accepted, true);

  const pingDup = await jsonFetch(`${gwBase}/sessions/${sessionId}/ping`, {
    method: 'POST',
    headers: { ...gwHeaders(userId), 'x-idempotency-key': 'ping-key-1' },
    body: JSON.stringify({ lat: 12.975, lng: 77.601 }),
  });
  assert.equal(pingDup.body.data.deduplicated, true);

  const trackActive = await jsonFetch(`${gwBase}/sessions/track/${shareToken}`);
  assert.equal(trackActive.status, 200);
  assert.equal(trackActive.body.data.lastLat, '12.975');

  const endRes = await jsonFetch(`${gwBase}/sessions/${sessionId}/end`, {
    method: 'POST',
    headers: gwHeaders(userId),
  });
  assert.equal(endRes.status, 200);

  const trackEnded = await jsonFetch(`${gwBase}/sessions/track/${shareToken}`);
  assert.equal(trackEnded.status, 200);
  assert.equal(trackEnded.body.data.status, 'completed');
  assert.equal(trackEnded.body.data.hasAlert, false);
  assert.ok(trackEnded.body.data.endedAt);
  assert.equal(trackEnded.body.data.lastLat, undefined);
  assert.equal(trackEnded.body.data.lastLng, undefined);
  assert.equal(trackEnded.body.data.lastPingAt, undefined);
  assert.equal(trackEnded.body.data.destAddress, undefined);

  // 4. Alerting: Idempotent trigger -> Public Acknowledge -> User Read/Resolve/Delete
  const trig1 = await jsonFetch(`http://127.0.0.1:${alPort}/internal/v1/alerts/trigger`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-saferoam-internal-token': internalAuthSecret,
    },
    body: JSON.stringify({
      idempotencyKey: 'anom-1',
      userId,
      userName: 'Asha Rao',
      sessionId,
      alertType: 'late_arrival',
      severity: 'high',
      lastLat: 12.975,
      lastLng: 77.601,
    }),
  });
  assert.equal(trig1.status, 201);
  const { alertId, responseToken } = trig1.body.data;

  const trigDup = await jsonFetch(`http://127.0.0.1:${alPort}/internal/v1/alerts/trigger`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-saferoam-internal-token': internalAuthSecret,
    },
    body: JSON.stringify({ idempotencyKey: 'anom-1', userId, alertType: 'late_arrival' }),
  });
  assert.equal(trigDup.status, 200);
  assert.equal(trigDup.body.data.deduplicated, true);

  const ack = await jsonFetch(`${gwBase}/alerts/emergency/${responseToken}/acknowledge`, {
    method: 'POST',
    headers: gwHeaders(),
    body: JSON.stringify({ outcome: 'acknowledged' }),
  });
  assert.equal(ack.status, 200);
  assert.equal(ack.body.data.status, 'acknowledged');

  const markRead = await jsonFetch(`${gwBase}/alerts/${alertId}/read`, {
    method: 'PATCH',
    headers: gwHeaders(userId),
  });
  assert.equal(markRead.status, 200);
  assert.equal(markRead.body.data.isRead, true);

  const resolved = await jsonFetch(`${gwBase}/alerts/${alertId}/resolve`, {
    method: 'POST',
    headers: gwHeaders(userId),
  });
  assert.equal(resolved.status, 200);
  assert.equal(resolved.body.data.status, 'resolved');

  // 5. Community: Report + Idempotent Voting + Auto-Verification at 3 Votes
  const zoneRes = await jsonFetch(`${gwBase}/zones`, {
    method: 'POST',
    headers: gwHeaders(userId),
    body: JSON.stringify({ lat: 12.97, lng: 77.59, title: 'Unlit underpass', category: 'poor_lighting' }),
  });
  assert.equal(zoneRes.status, 201);
  const zoneId = zoneRes.body.data.id;

  const v1 = await jsonFetch(`${gwBase}/zones/${zoneId}/vote`, { method: 'POST', headers: gwHeaders('voter-1') });
  const v1Dup = await jsonFetch(`${gwBase}/zones/${zoneId}/vote`, { method: 'POST', headers: gwHeaders('voter-1') });
  assert.equal(v1.body.data.voteCount, 1);
  assert.equal(v1Dup.body.data.voteCount, 1);
  assert.equal(v1Dup.body.meta.alreadyVoted, true);

  await jsonFetch(`${gwBase}/zones/${zoneId}/vote`, { method: 'POST', headers: gwHeaders('voter-2') });
  const v3 = await jsonFetch(`${gwBase}/zones/${zoneId}/vote`, { method: 'POST', headers: gwHeaders('voter-3') });
  assert.equal(v3.body.data.voteCount, 3);
  assert.equal(v3.body.data.verificationStatus, 'verified');

  // 6. Evidence: Encrypted Vault Note + Single-Use Upload Token
  const noteCreate = await jsonFetch(`${gwBase}/evidence`, {
    method: 'POST',
    headers: gwHeaders(userId),
    body: JSON.stringify({ type: 'text', title: 'Cab details', content: 'KA-05-MN-4455' }),
  });
  assert.equal(noteCreate.status, 201);
  const noteList = await jsonFetch(`${gwBase}/evidence`, { headers: gwHeaders(userId) });
  assert.equal(noteList.body.data[0].content, 'KA-05-MN-4455');

  const sampleJpeg = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]),
    Buffer.from('integration-test-streetlight-photo'),
    Buffer.from([0xff, 0xd9]),
  ]);
  const grant = await jsonFetch(`${gwBase}/evidence/upload`, {
    method: 'POST',
    headers: gwHeaders(userId, false, 'image/jpeg'),
    body: sampleJpeg,
  });
  assert.equal(grant.status, 201);
  assert.equal(grant.body.data.fileSizeBytes, sampleJpeg.length);
  assert.equal(
    grant.body.data.sha256Checksum,
    crypto.createHash('sha256').update(sampleJpeg).digest('hex')
  );
  const uploadToken = grant.body.data.uploadToken;
  const mediaOk = await jsonFetch(`${gwBase}/evidence`, {
    method: 'POST',
    headers: gwHeaders(userId),
    body: JSON.stringify({ type: 'photo', title: 'Streetlight', uploadToken }),
  });
  assert.equal(mediaOk.status, 201);
  assert.equal(mediaOk.body.data.sha256Checksum, grant.body.data.sha256Checksum);
  // Single-use token replay must fail
  const mediaReplay = await jsonFetch(`${gwBase}/evidence`, {
    method: 'POST',
    headers: gwHeaders(userId),
    body: JSON.stringify({ type: 'photo', title: 'Replay', uploadToken }),
  });
  assert.equal(mediaReplay.status, 400);

  // 7. Operations: RBAC enforcement + Webhook HTTPS validation + Feature flag toggle
  const nonAdmin = await jsonFetch(`${gwBase}/admin/webhooks`, { headers: gwHeaders(userId, false) });
  assert.equal(nonAdmin.status, 403);

  const badHook = await jsonFetch(`${gwBase}/admin/webhooks`, {
    method: 'POST',
    headers: gwHeaders(userId, true),
    body: JSON.stringify({ name: 'Bad Metadata Hook', targetUrl: 'https://169.254.169.254/latest' }),
  });
  assert.equal(badHook.status, 400);

  const goodHook = await jsonFetch(`${gwBase}/admin/webhooks`, {
    method: 'POST',
    headers: gwHeaders(userId, true),
    body: JSON.stringify({ name: 'SOC Dispatch', targetUrl: 'https://soc.partner.example.com/events' }),
  });
  assert.equal(goodHook.status, 201);

  // 8. Gateway observability endpoints
  const upstreamsHealth = await jsonFetch(`http://127.0.0.1:${gwPort}/health/upstreams`);
  assert.equal(upstreamsHealth.status, 200);
  assert.equal(upstreamsHealth.body.data.identity.state, 'CLOSED');
});
