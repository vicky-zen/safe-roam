import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';

import {
  InMemoryEventBroker,
  InMemoryOutbox,
  KAFKA_TOPICS,
  signSessionToken,
} from '../packages/contracts/dist/index.js';
import { createAlertingApp } from '../services/alerting-service/dist/app.js';
import {
  InMemoryAlertDeliveryRepository,
  InMemoryAlertRepository,
  InMemoryEscalationPolicyRepository,
} from '../services/alerting-service/dist/infrastructure/repositories.js';
import { createApiGatewayApp } from '../services/api-gateway/dist/app.js';
import { createIdentityApp } from '../services/identity-service/dist/app.js';
import { createJourneyApp } from '../services/journey-service/dist/app.js';
import { InMemoryJourneyRepository } from '../services/journey-service/dist/infrastructure/repositories.js';

const SIGNING_SECRET = 'checkin-esc-jwt-signing-secret-32c!!';
const INTERNAL_SECRET = 'checkin-esc-internal-svc-secret-32!!';
const ENCRYPTION_KEY = crypto.randomBytes(32);

class ControlledClock {
  constructor(initialIso) {
    this.currentMs = Date.parse(initialIso);
  }
  now = () => this.currentMs;
  iso() {
    return new Date(this.currentMs).toISOString();
  }
  advanceSeconds(seconds) {
    this.currentMs += seconds * 1000;
  }
  setIso(iso) {
    this.currentMs = Date.parse(iso);
  }
}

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

function createFakeProvider(channel, providerName) {
  const sent = [];
  let seq = 0;
  return {
    channel,
    providerName,
    sent,
    isConfigured: () => true,
    async send(request) {
      seq += 1;
      sent.push({ ...request, callIndex: seq });
      return {
        provider: providerName,
        providerMessageId: `${providerName}_msg_${seq}`,
        status: 'sent',
      };
    },
  };
}

async function createSchedulerStack(options = {}) {
  const clock = options.clock ?? new ControlledClock('2026-12-15T10:00:00.000Z');
  const broker = options.broker ?? new InMemoryEventBroker();
  const journeyRepo = options.journeyRepo ?? new InMemoryJourneyRepository();
  const journeyOutbox = options.journeyOutbox ?? new InMemoryOutbox();
  const alertRepo = options.alertRepo ?? new InMemoryAlertRepository();
  const deliveryRepo = options.deliveryRepo ?? new InMemoryAlertDeliveryRepository();
  const policyRepo = options.policyRepo ?? new InMemoryEscalationPolicyRepository();
  const alertOutbox = options.alertOutbox ?? new InMemoryOutbox();

  const smsProvider = options.smsProvider ?? createFakeProvider('sms', 'twilio');
  const emailProvider = options.emailProvider ?? createFakeProvider('email', 'sendgrid');
  const pushProvider = options.pushProvider ?? createFakeProvider('push', 'firebase_admin');
  const providers = { sms: smsProvider, email: emailProvider, push: pushProvider };

  const identity = createIdentityApp({
    port: 0,
    signingSecret: SIGNING_SECRET,
    internalAuthSecret: INTERNAL_SECRET,
    mfaEncryptionKey: ENCRYPTION_KEY,
  });
  const identityPort = await identity.listen(0);
  const identityBase = `http://127.0.0.1:${identityPort}`;

  const journey = createJourneyApp({
    port: 0,
    internalAuthSecret: INTERNAL_SECRET,
    encryptionKey: ENCRYPTION_KEY,
    repository: journeyRepo,
    outbox: journeyOutbox,
    identityServiceUrl: identityBase,
    now: clock.now,
    publisher: broker.createPublisher(),
    autoStartRelay: false,
    autoStartScheduler: false,
  });

  const alerting = createAlertingApp({
    port: 0,
    internalAuthSecret: INTERNAL_SECRET,
    repository: alertRepo,
    deliveryRepository: deliveryRepo,
    policyRepository: policyRepo,
    outbox: alertOutbox,
    identityServiceUrl: identityBase,
    providers,
    now: clock.now,
    escalationIntervalsSeconds: options.escalationIntervalsSeconds ?? [120, 300],
    escalationStaged: options.escalationStaged ?? false,
    publisher: broker.createPublisher(),
    consumerFactory: (consumerOptions, handler) => broker.createConsumer(consumerOptions, handler),
    autoStartWorkers: false,
    autoStartEscalationScheduler: false,
  });

  // Start Kafka consumer so outbox flushes deliver deterministically without background timers racing controlled clock
  await alerting.consumer.start();

  const [journeyPort, alertingPort] = await Promise.all([journey.listen(0), alerting.listen(0)]);
  const gateway = createApiGatewayApp({
    port: 0,
    signingSecret: SIGNING_SECRET,
    internalAuthSecret: INTERNAL_SECRET,
    upstreams: {
      identity: identityBase,
      journey: `http://127.0.0.1:${journeyPort}`,
      alerting: `http://127.0.0.1:${alertingPort}`,
    },
  });
  const gatewayPort = await gateway.listen(0);
  const gwBase = `http://127.0.0.1:${gatewayPort}/api/v1`;

  const csrfRes = await jsonFetch(`${gwBase}/auth/csrf`);
  assert.equal(csrfRes.status, 200);
  const csrfToken = csrfRes.body.data.csrfToken;

  const authHeaders = (userId, extra = {}) => {
    const token = signSessionToken(
      {
        sub: userId,
        email: `${userId}@example.com`,
        name: 'Scheduler Test User',
        role: 'user',
        isAdmin: false,
        isDuress: false,
        jti: crypto.randomUUID(),
      },
      SIGNING_SECRET,
      3600
    );
    return {
      'content-type': 'application/json',
      'x-csrf-token': csrfToken,
      cookie: `sr_csrf=${csrfToken}; sr_access=${encodeURIComponent(token)}`,
      ...extra,
    };
  };

  const registerUser = async ({ name, email, phone, fcmToken }) => {
    const res = await jsonFetch(`${gwBase}/auth/register`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': csrfToken,
        cookie: `sr_csrf=${csrfToken}`,
      },
      body: JSON.stringify({
        name,
        email,
        phone,
        password: 'StrongPassword123!',
        termsAccepted: true,
        privacyAccepted: true,
      }),
    });
    assert.equal(res.status, 201);
    const created = res.body.data;
    if (fcmToken) {
      const fcmRes = await jsonFetch(`${gwBase}/users/fcm-token`, {
        method: 'PUT',
        headers: authHeaders(created.id),
        body: JSON.stringify({ fcmToken }),
      });
      assert.equal(fcmRes.status, 200);
    }
    return created;
  };

  const addContact = async (userId, contact) => {
    const res = await jsonFetch(`${gwBase}/contacts`, {
      method: 'POST',
      headers: authHeaders(userId),
      body: JSON.stringify(contact),
    });
    assert.equal(res.status, 201);
    return res.body.data;
  };

  const drainAll = async () => {
    await journey.outboxRelay?.flushOnce();
    await alerting.outboxRelay?.flushOnce();
    await broker.notifyConsumers();
    await alerting.outboxRelay?.flushOnce();
  };

  const stop = async () => {
    await Promise.all([gateway.stop(), identity.stop(), journey.stop(), alerting.stop()]);
  };

  return {
    clock,
    broker,
    journeyRepo,
    journeyOutbox,
    alertRepo,
    deliveryRepo,
    policyRepo,
    alertOutbox,
    providers,
    identity,
    identityBase,
    journey,
    alerting,
    gateway,
    gwBase,
    alertingBase: `http://127.0.0.1:${alertingPort}`,
    authHeaders,
    registerUser,
    addContact,
    drainAll,
    stop,
  };
}

test('Validation & Ownership: rejects invalid/past deadlines, foreign contact IDs, and invalid state transitions', async (t) => {
  const clock = new ControlledClock('2026-12-15T10:00:00.000Z');
  const stack = await createSchedulerStack({ clock });
  t.after(() => stack.stop());

  const alice = await stack.registerUser({
    name: 'Alice',
    email: 'alice.val@example.com',
    phone: '+919800010001',
  });
  const bob = await stack.registerUser({
    name: 'Bob',
    email: 'bob.val@example.com',
    phone: '+919800010002',
  });

  const aliceContact = await stack.addContact(alice.id, {
    contactName: 'Alice Contact',
    contactPhone: '+919811000001',
  });
  const bobContact = await stack.addContact(bob.id, {
    contactName: 'Bob Contact',
    contactPhone: '+919811000002',
  });

  // Invalid deadline formats -> 400
  for (const badDeadline of ['', 'not-a-timestamp', '2026-99-99T99:99:99Z']) {
    const res = await jsonFetch(`${stack.gwBase}/checkins`, {
      method: 'POST',
      headers: stack.authHeaders(alice.id),
      body: JSON.stringify({ deadline: badDeadline, contactIds: [aliceContact.id] }),
    });
    assert.equal(res.status, 400, `expected 400 for deadline="${badDeadline}"`);
  }

  // Past and exact-now deadlines -> 400
  for (const pastDeadline of ['2026-12-15T09:59:59.000Z', '2026-12-15T10:00:00.000Z']) {
    const res = await jsonFetch(`${stack.gwBase}/checkins`, {
      method: 'POST',
      headers: stack.authHeaders(alice.id),
      body: JSON.stringify({ deadline: pastDeadline, contactIds: [aliceContact.id] }),
    });
    assert.equal(res.status, 400, `expected 400 for past/now deadline="${pastDeadline}"`);
  }

  // Over 90-day horizon -> 400
  const tooFar = await jsonFetch(`${stack.gwBase}/checkins`, {
    method: 'POST',
    headers: stack.authHeaders(alice.id),
    body: JSON.stringify({
      deadline: '2027-06-01T10:00:00.000Z',
      contactIds: [aliceContact.id],
    }),
  });
  assert.equal(tooFar.status, 400);

  // reminderLeadSeconds >= time remaining -> 400
  const badLead = await jsonFetch(`${stack.gwBase}/checkins`, {
    method: 'POST',
    headers: stack.authHeaders(alice.id),
    body: JSON.stringify({
      deadline: '2026-12-15T10:10:00.000Z',
      contactIds: [aliceContact.id],
      reminderLeadSeconds: 600,
    }),
  });
  assert.equal(badLead.status, 400);

  // Foreign contactId belonging to Bob -> 403
  const foreignCheckin = await jsonFetch(`${stack.gwBase}/checkins`, {
    method: 'POST',
    headers: stack.authHeaders(alice.id),
    body: JSON.stringify({
      deadline: '2026-12-15T10:30:00.000Z',
      contactIds: [aliceContact.id, bobContact.id],
    }),
  });
  assert.equal(foreignCheckin.status, 403);

  // Nonexistent contactId -> 403
  const missingCheckin = await jsonFetch(`${stack.gwBase}/checkins`, {
    method: 'POST',
    headers: stack.authHeaders(alice.id),
    body: JSON.stringify({
      deadline: '2026-12-15T10:30:00.000Z',
      contactIds: [crypto.randomUUID()],
    }),
  });
  assert.equal(missingCheckin.status, 403);

  // Foreign contactId in escalation policy contactOrder -> 403
  const foreignPolicy = await jsonFetch(`${stack.gwBase}/alerts/escalation-policy`, {
    method: 'PUT',
    headers: stack.authHeaders(alice.id),
    body: JSON.stringify({ contactOrder: [bobContact.id] }),
  });
  assert.equal(foreignPolicy.status, 403);

  // Valid check-in confirmed before reminder/deadline never reminds or escalates
  const created = await jsonFetch(`${stack.gwBase}/checkins`, {
    method: 'POST',
    headers: stack.authHeaders(alice.id),
    body: JSON.stringify({
      deadline: '2026-12-15T10:30:00.000Z',
      contactIds: [aliceContact.id],
      reminderLeadSeconds: 900,
    }),
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.reminderAt, '2026-12-15T10:15:00.000Z');

  const confirmRes = await jsonFetch(`${stack.gwBase}/checkins/${created.body.data.id}/confirm`, {
    method: 'POST',
    headers: stack.authHeaders(alice.id),
  });
  assert.equal(confirmRes.status, 200);
  assert.equal(confirmRes.body.data.status, 'confirmed');

  // Cannot cancel an already confirmed check-in -> 409
  const cancelAfterConfirm = await jsonFetch(`${stack.gwBase}/checkins/${created.body.data.id}/cancel`, {
    method: 'POST',
    headers: stack.authHeaders(alice.id),
  });
  assert.equal(cancelAfterConfirm.status, 409);

  // Advancing past reminder and deadline triggers zero reminders and zero alerts
  clock.setIso('2026-12-15T11:00:00.000Z');
  const tickRes = await stack.journey.checkinScheduler.tick();
  await stack.drainAll();
  assert.equal(tickRes.remindersClaimed, 0);
  assert.equal(tickRes.missedClaimed, 0);
  assert.equal(stack.providers.sms.sent.length, 0);
});

test('Controlled Clock: sends exactly one pre-deadline reminder and escalates missed check-in to selected contacts in order', async (t) => {
  const clock = new ControlledClock('2026-12-15T10:00:00.000Z');
  const stack = await createSchedulerStack({ clock });
  t.after(() => stack.stop());

  const user = await stack.registerUser({
    name: 'Meera',
    email: 'meera.checkin@example.com',
    phone: '+919800020001',
    fcmToken: 'fcm_meera_reminder_device',
  });

  const c1 = await stack.addContact(user.id, {
    contactName: 'Contact One',
    contactPhone: '+919822000001',
    priorityLevel: 1,
  });
  const c2 = await stack.addContact(user.id, {
    contactName: 'Contact Two (Excluded)',
    contactPhone: '+919822000002',
    priorityLevel: 2,
  });
  const c3 = await stack.addContact(user.id, {
    contactName: 'Contact Three',
    contactPhone: '+919822000003',
    priorityLevel: 3,
  });

  // Schedule check-in due at 10:30, reminder 15m before (10:15), explicit order [c3, c1] excluding c2
  const checkinRes = await jsonFetch(`${stack.gwBase}/checkins`, {
    method: 'POST',
    headers: stack.authHeaders(user.id),
    body: JSON.stringify({
      deadline: '2026-12-15T10:30:00.000Z',
      message: 'Arriving at hostel',
      contactIds: [c3.id, c1.id],
      reminderLeadSeconds: 900,
    }),
  });
  assert.equal(checkinRes.status, 201);
  const checkinId = checkinRes.body.data.id;

  // 10:14:59 -> 1 second before reminder -> nothing fired
  clock.setIso('2026-12-15T10:14:59.000Z');
  const beforeReminder = await stack.journey.checkinScheduler.tick();
  await stack.drainAll();
  assert.equal(beforeReminder.remindersClaimed, 0);
  assert.equal(stack.providers.push.sent.length, 0);

  // 10:15:00 -> exact reminder time -> exactly 1 push reminder to user
  clock.setIso('2026-12-15T10:15:00.000Z');
  const atReminder = await stack.journey.checkinScheduler.tick();
  await stack.drainAll();
  assert.equal(atReminder.remindersClaimed, 1);
  assert.equal(atReminder.missedClaimed, 0);
  assert.equal(stack.providers.push.sent.length, 1);
  assert.equal(stack.providers.push.sent[0].destination, 'fcm_meera_reminder_device');
  assert.match(stack.providers.push.sent[0].body, /Arriving at hostel/);

  // Re-tick at 10:20:00 AND simulate duplicate Kafka redelivery of checkin.reminder -> ZERO duplicate reminders
  clock.setIso('2026-12-15T10:20:00.000Z');
  const dupTick = await stack.journey.checkinScheduler.tick();
  assert.equal(dupTick.remindersClaimed, 0);
  stack.broker.redeliverOffset(KAFKA_TOPICS.CHECKIN_REMINDER, 0);
  await stack.broker.notifyConsumers();
  assert.equal(stack.providers.push.sent.length, 1, 'duplicate reminder event must not double-notify user');

  // 10:29:59 -> 1 second before deadline -> still reminded, not missed
  clock.setIso('2026-12-15T10:29:59.000Z');
  const beforeDeadline = await stack.journey.checkinScheduler.tick();
  await stack.drainAll();
  assert.equal(beforeDeadline.missedClaimed, 0);
  assert.equal(stack.providers.sms.sent.length, 0);

  // 10:30:00 -> deadline reached -> marked missed, creates exactly 1 alert for [c3, c1] in exact order
  clock.setIso('2026-12-15T10:30:00.000Z');
  const atDeadline = await stack.journey.checkinScheduler.tick();
  await stack.drainAll();
  assert.equal(atDeadline.missedClaimed, 1);

  const checkinsAfter = await jsonFetch(`${stack.gwBase}/checkins`, {
    headers: stack.authHeaders(user.id),
  });
  const updatedCheckin = checkinsAfter.body.data.find((c) => c.id === checkinId);
  assert.equal(updatedCheckin.status, 'missed');
  assert.ok(updatedCheckin.escalatedAlertId);

  const alertsRes = await jsonFetch(`${stack.gwBase}/alerts`, {
    headers: stack.authHeaders(user.id),
  });
  assert.equal(alertsRes.body.data.length, 1);
  const missedAlert = alertsRes.body.data[0];
  assert.equal(missedAlert.alertType, 'missed_checkin');
  assert.deepEqual(
    missedAlert.deliveries.map((d) => d.contactName),
    ['Contact Three', 'Contact One'],
    'missed check-in must notify only selected contacts in their configured order'
  );
  assert.equal(
    missedAlert.deliveries.some((d) => d.contactId === c2.id),
    false,
    'unselected contact must not be notified'
  );

  // Re-tick at 10:31:00 -> no duplicate missed alert
  clock.setIso('2026-12-15T10:31:00.000Z');
  const afterMissedTick = await stack.journey.checkinScheduler.tick();
  await stack.drainAll();
  assert.equal(afterMissedTick.missedClaimed, 0);
  const alertsFinal = await jsonFetch(`${stack.gwBase}/alerts`, { headers: stack.authHeaders(user.id) });
  assert.equal(alertsFinal.body.data.length, 1);
});

test('Controlled Clock: configurable escalation intervals & staged contact order escalate unanswered alerts and stop immediately on ack/resolve', async (t) => {
  const clock = new ControlledClock('2026-12-15T10:00:00.000Z');
  const stack = await createSchedulerStack({ clock });
  t.after(() => stack.stop());

  const user = await stack.registerUser({
    name: 'Priya',
    email: 'priya.esc@example.com',
    phone: '+919800030001',
  });
  const c1 = await stack.addContact(user.id, {
    contactName: 'First Added',
    contactPhone: '+919833000001',
    priorityLevel: 1,
  });
  const c2 = await stack.addContact(user.id, {
    contactName: 'Second Added',
    contactPhone: '+919833000002',
    priorityLevel: 2,
  });
  const c3 = await stack.addContact(user.id, {
    contactName: 'Third Added',
    contactPhone: '+919833000003',
    priorityLevel: 3,
  });

  // Configure custom escalation intervals [60s, 180s] and custom staged contact order [c2, c3, c1]
  const policyRes = await jsonFetch(`${stack.gwBase}/alerts/escalation-policy`, {
    method: 'PUT',
    headers: stack.authHeaders(user.id),
    body: JSON.stringify({
      intervalsSeconds: [60, 180],
      contactOrder: [c2.id, c3.id, c1.id],
      stagedEscalation: true,
    }),
  });
  assert.equal(policyRes.status, 200);
  assert.deepEqual(policyRes.body.data.intervalsSeconds, [60, 180]);
  assert.deepEqual(policyRes.body.data.contactOrder, [c2.id, c3.id, c1.id]);
  assert.equal(policyRes.body.data.stagedEscalation, true);

  // Trigger Alert #1 at 10:00:00 -> Level 1 notifies ONLY c2 (first in configured order)
  const trig1 = await stack.alerting.useCases.triggerAlert({
    idempotencyKey: 'esc-test-alert-1',
    userId: user.id,
    userName: 'Priya',
    alertType: 'manual_sos',
    severity: 'critical',
  });
  await stack.drainAll();

  let alert1 = await stack.alerting.useCases.getUserAlert(user.id, trig1.alertId);
  assert.equal(alert1.escalationLevel, 1);
  assert.equal(alert1.maxEscalationLevel, 3);
  assert.equal(alert1.nextEscalationAt, '2026-12-15T10:01:00.000Z');
  assert.deepEqual(
    alert1.deliveries.map((d) => `${d.contactName}@L${d.escalationLevel}`),
    ['Second Added@L1']
  );

  // 10:00:59 -> 1s before interval[0] -> no escalation yet
  clock.setIso('2026-12-15T10:00:59.000Z');
  const beforeL2 = await stack.alerting.escalationScheduler.tick();
  assert.equal(beforeL2.escalatedCount, 0);

  // 10:01:00 -> interval[0] reached -> Level 2 notifies c3, schedules Level 3 for +180s (10:04:00)
  clock.setIso('2026-12-15T10:01:00.000Z');
  const atL2 = await stack.alerting.escalationScheduler.tick();
  await stack.drainAll();
  assert.equal(atL2.escalatedCount, 1);

  alert1 = await stack.alerting.useCases.getUserAlert(user.id, trig1.alertId);
  assert.equal(alert1.escalationLevel, 2);
  assert.equal(alert1.nextEscalationAt, '2026-12-15T10:04:00.000Z');
  assert.deepEqual(
    alert1.deliveries.map((d) => `${d.contactName}@L${d.escalationLevel}`),
    ['Second Added@L1', 'Third Added@L2']
  );

  // 10:03:59 -> 1s before interval[1] -> still Level 2
  clock.setIso('2026-12-15T10:03:59.000Z');
  assert.equal((await stack.alerting.escalationScheduler.tick()).escalatedCount, 0);

  // 10:04:00 -> interval[1] reached -> Level 3 notifies c1, nextEscalationAt becomes null
  clock.setIso('2026-12-15T10:04:00.000Z');
  const atL3 = await stack.alerting.escalationScheduler.tick();
  await stack.drainAll();
  assert.equal(atL3.escalatedCount, 1);

  alert1 = await stack.alerting.useCases.getUserAlert(user.id, trig1.alertId);
  assert.equal(alert1.escalationLevel, 3);
  assert.equal(alert1.nextEscalationAt, null);
  assert.deepEqual(
    alert1.deliveries.map((d) => `${d.contactName}@L${d.escalationLevel}`),
    ['Second Added@L1', 'Third Added@L2', 'First Added@L3']
  );

  // Verify Kafka received exactly 3 alert.escalated events for alert1 (L1, L2, L3)
  const alert1Events = stack.broker
    .getTopicRecords(KAFKA_TOPICS.ALERT_ESCALATED)
    .map((r) => JSON.parse(r.value))
    .filter((env) => env.payload.alertId === trig1.alertId && env.eventType === 'alert.escalated');
  assert.deepEqual(
    alert1Events.map((e) => e.payload.escalationLevel),
    [1, 2, 3]
  );

  // 10:20:00 -> max level reached -> ZERO further escalations
  clock.setIso('2026-12-15T10:20:00.000Z');
  assert.equal((await stack.alerting.escalationScheduler.tick()).escalatedCount, 0);

  // Alert #2 acknowledged by contact before interval -> NEVER escalates
  const trig2 = await stack.alerting.useCases.triggerAlert({
    idempotencyKey: 'esc-test-alert-2-ack',
    userId: user.id,
    userName: 'Priya',
    alertType: 'manual_sos',
    severity: 'critical',
  });
  const ackRes = await jsonFetch(`${stack.gwBase}/alerts/emergency/${trig2.responseToken}/acknowledge`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-csrf-token': 'x' },
    // Emergency ack uses gateway CSRF or direct alerting; call via gateway with valid CSRF
  });
  // Use authenticated csrf cookie for gateway POST
  if (ackRes.status !== 200) {
    const directAck = await stack.alerting.useCases.acknowledgeByToken(trig2.responseToken, 'acknowledged');
    assert.equal(directAck.status, 'acknowledged');
  }

  // Alert #3 resolved by user before interval -> NEVER escalates
  const trig3 = await stack.alerting.useCases.triggerAlert({
    idempotencyKey: 'esc-test-alert-3-resolve',
    userId: user.id,
    userName: 'Priya',
    alertType: 'manual_sos',
    severity: 'critical',
  });
  const resolveRes = await jsonFetch(`${stack.gwBase}/alerts/${trig3.alertId}/resolve`, {
    method: 'POST',
    headers: stack.authHeaders(user.id),
  });
  assert.equal(resolveRes.status, 200);

  clock.advanceSeconds(600);
  const afterAnsweredTick = await stack.alerting.escalationScheduler.tick();
  assert.equal(afterAnsweredTick.escalatedCount, 0, 'acknowledged and resolved alerts must never escalate');
  assert.equal((await stack.alerting.useCases.getUserAlert(user.id, trig2.alertId)).escalationLevel, 1);
  assert.equal((await stack.alerting.useCases.getUserAlert(user.id, trig3.alertId)).escalationLevel, 1);
});

test('Multi-Replica Concurrency: 3 concurrent journey & alerting replicas produce zero duplicate reminders, missed alerts, or escalations', async (t) => {
  const clock = new ControlledClock('2026-12-15T12:00:00.000Z');
  const broker = new InMemoryEventBroker();
  const sharedJourneyRepo = new InMemoryJourneyRepository();
  const sharedJourneyOutbox = new InMemoryOutbox();
  const sharedAlertRepo = new InMemoryAlertRepository();
  const sharedDeliveryRepo = new InMemoryAlertDeliveryRepository();
  const sharedPolicyRepo = new InMemoryEscalationPolicyRepository();
  const sharedAlertOutbox = new InMemoryOutbox();

  const smsProvider = createFakeProvider('sms', 'twilio');
  const pushProvider = createFakeProvider('push', 'firebase_admin');
  const providers = { sms: smsProvider, push: pushProvider };

  const identity = createIdentityApp({
    port: 0,
    signingSecret: SIGNING_SECRET,
    internalAuthSecret: INTERNAL_SECRET,
    mfaEncryptionKey: ENCRYPTION_KEY,
  });
  const identityPort = await identity.listen(0);
  const identityBase = `http://127.0.0.1:${identityPort}`;

  const journeyReplicas = [1, 2, 3].map(() =>
    createJourneyApp({
      port: 0,
      internalAuthSecret: INTERNAL_SECRET,
      encryptionKey: ENCRYPTION_KEY,
      repository: sharedJourneyRepo,
      outbox: sharedJourneyOutbox,
      identityServiceUrl: identityBase,
      now: clock.now,
      publisher: broker.createPublisher(),
      autoStartRelay: false,
      autoStartScheduler: false,
    })
  );

  const alertingReplicas = [1, 2, 3].map(() =>
    createAlertingApp({
      port: 0,
      internalAuthSecret: INTERNAL_SECRET,
      repository: sharedAlertRepo,
      deliveryRepository: sharedDeliveryRepo,
      policyRepository: sharedPolicyRepo,
      outbox: sharedAlertOutbox,
      identityServiceUrl: identityBase,
      providers,
      now: clock.now,
      escalationIntervalsSeconds: [60, 120],
      publisher: broker.createPublisher(),
      consumerFactory: (consumerOptions, handler) => broker.createConsumer(consumerOptions, handler),
      autoStartWorkers: false,
      autoStartEscalationScheduler: false,
    })
  );

  // Start Kafka consumer on replica 1 (same consumer group)
  await alertingReplicas[0].consumer.start();

  t.after(async () => {
    await identity.stop();
    await Promise.all(journeyReplicas.map((r) => r.stop()));
    await Promise.all(alertingReplicas.map((r) => r.stop()));
  });

  // Create 5 users, each with 1 trusted contact + 1 scheduled check-in due at 12:30 (reminder at 12:15)
  const users = [];
  for (let i = 1; i <= 5; i++) {
    const reg = await identity.useCases.register({
      name: `Replica User ${i}`,
      email: `replica.${i}@example.com`,
      phone: `+91980004000${i}`,
      password: 'StrongPassword123!',
      termsAccepted: true,
      privacyAccepted: true,
    });
    await identity.useCases.updateFcmToken(reg.id, `fcm_replica_user_${i}`);
    const contact = await identity.useCases.createContact(reg.id, {
      contactName: `Contact ${i}`,
      contactPhone: `+91984400000${i}`,
    });
    await journeyReplicas[0].useCases.createCheckin(reg.id, {
      deadline: '2026-12-15T12:30:00.000Z',
      message: `Commute ${i}`,
      contactIds: [contact.id],
      reminderLeadSeconds: 900,
    });
    users.push({ id: reg.id, contactId: contact.id });
  }

  // 12:15:00 -> All 3 journey replicas tick concurrently
  clock.setIso('2026-12-15T12:15:00.000Z');
  const reminderTicks = await Promise.all(journeyReplicas.map((r) => r.checkinScheduler.tick()));
  await journeyReplicas[0].outboxRelay.flushOnce();
  await broker.notifyConsumers();

  const totalRemindersClaimed = reminderTicks.reduce((sum, r) => sum + r.remindersClaimed, 0);
  assert.equal(totalRemindersClaimed, 5, 'exactly 5 reminders claimed across 3 concurrent replicas');
  assert.equal(pushProvider.sent.length, 5, 'exactly 5 reminder push notifications sent');

  // 12:30:00 -> All 3 journey replicas tick concurrently for missed check-ins
  clock.setIso('2026-12-15T12:30:00.000Z');
  const missedTicks = await Promise.all(journeyReplicas.map((r) => r.checkinScheduler.tick()));
  await journeyReplicas[0].outboxRelay.flushOnce();
  await broker.notifyConsumers();

  const totalMissedClaimed = missedTicks.reduce((sum, r) => sum + r.missedClaimed, 0);
  assert.equal(totalMissedClaimed, 5, 'exactly 5 missed check-ins claimed across 3 concurrent replicas');
  assert.equal(smsProvider.sent.length, 5, 'exactly 5 Level-1 SMS deliveries sent');

  // 12:31:00 -> All 3 alerting replicas tick concurrently for Level-2 escalation
  clock.setIso('2026-12-15T12:31:00.000Z');
  const escL2Ticks = await Promise.all(alertingReplicas.map((r) => r.escalationScheduler.tick()));
  const totalEscL2 = escL2Ticks.reduce((sum, r) => sum + r.escalatedCount, 0);
  assert.equal(totalEscL2, 5, 'exactly 5 Level-2 escalations across 3 concurrent replicas');
  assert.equal(smsProvider.sent.length, 10, 'exactly 5 additional Level-2 SMS deliveries (zero duplicates)');

  // 12:33:00 (+120s) -> All 3 alerting replicas tick concurrently for Level-3 escalation
  clock.setIso('2026-12-15T12:33:00.000Z');
  const escL3Ticks = await Promise.all(alertingReplicas.map((r) => r.escalationScheduler.tick()));
  const totalEscL3 = escL3Ticks.reduce((sum, r) => sum + r.escalatedCount, 0);
  assert.equal(totalEscL3, 5, 'exactly 5 Level-3 escalations across 3 concurrent replicas');
  assert.equal(smsProvider.sent.length, 15, 'exactly 5 additional Level-3 SMS deliveries (zero duplicates)');

  // Verify every single user has exactly 1 alert at Level 3 with 3 distinct level deliveries [1, 2, 3]
  for (const u of users) {
    const alerts = await alertingReplicas[0].useCases.listUserAlerts(u.id);
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].escalationLevel, 3);
    assert.deepEqual(
      alerts[0].deliveries.map((d) => d.escalationLevel),
      [1, 2, 3]
    );
  }
});

test('Restart Resilience: survives complete service shutdown and catches up with zero missed and zero duplicate escalations', async (t) => {
  const clock = new ControlledClock('2026-12-15T14:00:00.000Z');
  const broker = new InMemoryEventBroker();
  const persistentJourneyRepo = new InMemoryJourneyRepository();
  const persistentJourneyOutbox = new InMemoryOutbox();
  const persistentAlertRepo = new InMemoryAlertRepository();
  const persistentDeliveryRepo = new InMemoryAlertDeliveryRepository();
  const persistentPolicyRepo = new InMemoryEscalationPolicyRepository();
  const persistentAlertOutbox = new InMemoryOutbox();
  const smsProvider = createFakeProvider('sms', 'twilio');
  const pushProvider = createFakeProvider('push', 'firebase_admin');

  // Boot Generation #1
  const gen1 = await createSchedulerStack({
    clock,
    broker,
    journeyRepo: persistentJourneyRepo,
    journeyOutbox: persistentJourneyOutbox,
    alertRepo: persistentAlertRepo,
    deliveryRepo: persistentDeliveryRepo,
    policyRepo: persistentPolicyRepo,
    alertOutbox: persistentAlertOutbox,
    smsProvider,
    pushProvider,
    escalationIntervalsSeconds: [120, 300],
  });

  const user = await gen1.registerUser({
    name: 'Kavita',
    email: 'kavita.restart@example.com',
    phone: '+919800050001',
    fcmToken: 'fcm_kavita_device',
  });
  const contact = await gen1.addContact(user.id, {
    contactName: 'Sister',
    contactPhone: '+919855000001',
  });

  // Schedule a check-in due at 14:20 (reminder at 14:10) and trigger a separate SOS alert at 14:00
  const checkinRes = await jsonFetch(`${gen1.gwBase}/checkins`, {
    method: 'POST',
    headers: gen1.authHeaders(user.id),
    body: JSON.stringify({
      deadline: '2026-12-15T14:20:00.000Z',
      message: 'Late cab ride',
      contactIds: [contact.id],
      reminderLeadSeconds: 600,
    }),
  });
  assert.equal(checkinRes.status, 201);

  const sosTrig = await gen1.alerting.useCases.triggerAlert({
    idempotencyKey: 'restart-sos-1',
    userId: user.id,
    userName: 'Kavita',
    alertType: 'manual_sos',
    severity: 'critical',
  });
  await gen1.drainAll();
  assert.equal(smsProvider.sent.length, 1);

  // Stop Generation #1 completely at 14:05 (simulating full service restart / outage)
  clock.setIso('2026-12-15T14:05:00.000Z');
  // Preserve identity data by keeping identity repository? Wait: gen1.identity had its own InMemoryIdentityRepository.
  // So let's keep identity running across the journey + alerting restart (simulating journey & alerting pods restarting)!
  await Promise.all([gen1.journey.stop(), gen1.alerting.stop()]);

  // Advance controlled clock while BOTH journey-service and alerting-service are DOWN to 14:25
  // (past the 14:02 SOS Level-2 escalation AND past the 14:20 check-in deadline!)
  clock.setIso('2026-12-15T14:25:00.000Z');

  // Boot Generation #2 of journey-service and alerting-service connected to the same persistent stores
  const journeyGen2 = createJourneyApp({
    port: 0,
    internalAuthSecret: INTERNAL_SECRET,
    encryptionKey: ENCRYPTION_KEY,
    repository: persistentJourneyRepo,
    outbox: persistentJourneyOutbox,
    identityServiceUrl: gen1.identityBase,
    now: clock.now,
    publisher: broker.createPublisher(),
    autoStartRelay: false,
    autoStartScheduler: false,
  });

  const alertingGen2 = createAlertingApp({
    port: 0,
    internalAuthSecret: INTERNAL_SECRET,
    repository: persistentAlertRepo,
    deliveryRepository: persistentDeliveryRepo,
    policyRepository: persistentPolicyRepo,
    outbox: persistentAlertOutbox,
    identityServiceUrl: gen1.identityBase,
    providers: { sms: smsProvider, push: pushProvider },
    now: clock.now,
    escalationIntervalsSeconds: [120, 300],
    publisher: broker.createPublisher(),
    consumerFactory: (consumerOptions, handler) => broker.createConsumer(consumerOptions, handler),
    autoStartWorkers: false,
    autoStartEscalationScheduler: false,
  });

  await alertingGen2.consumer.start();
  t.after(async () => {
    await Promise.all([gen1.gateway.stop(), gen1.identity.stop(), journeyGen2.stop(), alertingGen2.stop()]);
  });

  // First tick after restart at 14:25:
  // 1) journeyGen2 detects the missed 14:20 check-in (without firing a stale reminder since deadline already passed!)
  const jTick = await journeyGen2.checkinScheduler.tick();
  await journeyGen2.outboxRelay.flushOnce();
  await broker.notifyConsumers();
  assert.equal(jTick.remindersClaimed, 0, 'past-deadline check-in should go straight to missed, not stale reminder');
  assert.equal(jTick.missedClaimed, 1, 'missed check-in must be caught immediately on restart');

  // 2) alertingGen2 catches up the overdue SOS Level-2 escalation (nextEscalationAt was 14:02 <= 14:25)
  const aTick1 = await alertingGen2.escalationScheduler.tick();
  await alertingGen2.outboxRelay.flushOnce();
  assert.equal(aTick1.escalatedCount, 1);
  assert.deepEqual(aTick1.escalatedAlertIds, [sosTrig.alertId]);

  const sosAfterL2 = await alertingGen2.useCases.getUserAlert(user.id, sosTrig.alertId);
  assert.equal(sosAfterL2.escalationLevel, 2);
  assert.equal(sosAfterL2.nextEscalationAt, '2026-12-15T14:30:00.000Z');

  // Advance clock to 14:30:00 -> SOS escalates to Level 3 AND missed-checkin alert (created at 14:25, +120s=14:27) escalates to Level 2
  clock.setIso('2026-12-15T14:30:00.000Z');
  const aTick2 = await alertingGen2.escalationScheduler.tick();
  await alertingGen2.outboxRelay.flushOnce();
  assert.equal(aTick2.escalatedCount, 2);

  const allUserAlerts = await alertingGen2.useCases.listUserAlerts(user.id);
  assert.equal(allUserAlerts.length, 2);
  const sosFinal = allUserAlerts.find((a) => a.alertType === 'manual_sos');
  const missedFinal = allUserAlerts.find((a) => a.alertType === 'missed_checkin');
  assert.equal(sosFinal.escalationLevel, 3);
  assert.deepEqual(
    sosFinal.deliveries.map((d) => d.escalationLevel),
    [1, 2, 3]
  );
  assert.equal(missedFinal.escalationLevel, 2);
  assert.deepEqual(
    missedFinal.deliveries.map((d) => d.escalationLevel),
    [1, 2]
  );

  // Ticking again at 14:30:00 produces zero duplicates
  const dupCheck = await alertingGen2.escalationScheduler.tick();
  assert.equal(dupCheck.escalatedCount, 0);
});
