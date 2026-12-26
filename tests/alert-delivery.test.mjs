import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { InMemoryEventBroker, signSessionToken } from '../packages/contracts/dist/index.js';
import { createAlertingApp } from '../services/alerting-service/dist/app.js';
import {
  FirebaseAdminPushAdapter,
  ProviderDeliveryError,
  SendGridEmailAdapter,
  SmtpEmailAdapter,
  TwilioSmsAdapter,
  createNotificationProvidersFromEnv,
} from '../services/alerting-service/dist/infrastructure/providers.js';
import { createApiGatewayApp } from '../services/api-gateway/dist/app.js';
import { createIdentityApp } from '../services/identity-service/dist/app.js';
import { createJourneyApp } from '../services/journey-service/dist/app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

const SIGNING_SECRET = 'delivery-test-jwt-signing-secret-32c!!';
const INTERNAL_SECRET = 'delivery-test-internal-svc-secret-32!!';
const ENCRYPTION_KEY = crypto.randomBytes(32);
const TWILIO_AUTH_TOKEN = 'test-twilio-auth-token-for-hmac-verification';
const SENDGRID_WEBHOOK_SECRET = 'test-sendgrid-webhook-shared-secret-32chars!';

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

async function waitFor(predicate, { timeoutMs = 4_000, intervalMs = 25, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for ${label}.`);
}

function computeTwilioSignature(authToken, fullUrl, params) {
  const sortedKeys = Object.keys(params).sort();
  let data = fullUrl;
  for (const key of sortedKeys) {
    data += `${key}${params[key] ?? ''}`;
  }
  return crypto.createHmac('sha1', authToken).update(data, 'utf8').digest('base64');
}

function createFakeProvider(channel, providerName, handler) {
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
      if (handler) {
        return handler(request, seq);
      }
      return {
        provider: providerName,
        providerMessageId: `${providerName}_msg_${seq}`,
        status: 'sent',
      };
    },
  };
}

async function createDeliveryStack(options = {}) {
  const broker = new InMemoryEventBroker();
  const journeyPublisher = broker.createPublisher();
  const alertingPublisher = broker.createPublisher();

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
    publisher: journeyPublisher,
    outboxPollIntervalMs: 25,
    outboxBaseBackoffMs: 20,
    outboxMaxBackoffMs: 60,
  });

  const alerting = createAlertingApp({
    port: 0,
    internalAuthSecret: INTERNAL_SECRET,
    identityServiceUrl: identityBase,
    providers: options.providers,
    twilioAuthToken: options.twilioAuthToken ?? TWILIO_AUTH_TOKEN,
    sendGridWebhookSecret: options.sendGridWebhookSecret ?? SENDGRID_WEBHOOK_SECRET,
    deliveryMaxAttempts: options.deliveryMaxAttempts ?? 3,
    deliveryRetryBaseDelayMs: options.deliveryRetryBaseDelayMs ?? 15,
    deliveryRetryMaxDelayMs: options.deliveryRetryMaxDelayMs ?? 40,
    deliveryRetryPollIntervalMs: options.deliveryRetryPollIntervalMs ?? 25,
    publisher: alertingPublisher,
    consumerFactory: (consumerOptions, handler) => broker.createConsumer(consumerOptions, handler),
    outboxPollIntervalMs: 25,
    autoStartWorkers: false,
  });

  await alerting.startWorkers();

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
        name: 'Delivery Test User',
        role: 'user',
        isAdmin: false,
        isDuress: false,
        jti: crypto.randomUUID(),
      },
      SIGNING_SECRET,
      900
    );
    return {
      'content-type': 'application/json',
      'x-csrf-token': csrfToken,
      cookie: `sr_csrf=${csrfToken}; sr_access=${encodeURIComponent(token)}`,
      ...extra,
    };
  };

  const registerUser = async ({ name, email, phone, password = 'StrongPassword123!' }) => {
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
        password,
        termsAccepted: true,
        privacyAccepted: true,
      }),
    });
    assert.equal(res.status, 201, `register failed: ${JSON.stringify(res.body)}`);
    return res.body.data;
  };

  const addContact = async (userId, contact) => {
    const res = await jsonFetch(`${gwBase}/contacts`, {
      method: 'POST',
      headers: authHeaders(userId),
      body: JSON.stringify(contact),
    });
    assert.equal(res.status, 201, `add contact failed: ${JSON.stringify(res.body)}`);
    return res.body.data;
  };

  const startSessionAndSos = async (userId) => {
    const startRes = await jsonFetch(`${gwBase}/sessions/start`, {
      method: 'POST',
      headers: authHeaders(userId),
      body: JSON.stringify({
        originLat: 12.9716,
        originLng: 77.5946,
        destAddress: 'MG Road',
        expectedDurationS: 1200,
      }),
    });
    assert.equal(startRes.status, 201);
    const { sessionId } = startRes.body.data;

    const sosRes = await jsonFetch(`${gwBase}/sessions/${sessionId}/sos`, {
      method: 'POST',
      headers: authHeaders(userId, { 'x-idempotency-key': `sos-${crypto.randomUUID()}` }),
    });
    assert.equal(sosRes.status, 201);
    return { sessionId, alertId: sosRes.body.data.alertId };
  };

  const stop = async () => {
    await Promise.all([gateway.stop(), identity.stop(), journey.stop(), alerting.stop()]);
  };

  return {
    broker,
    identity,
    journey,
    alerting,
    gateway,
    gwBase,
    alertingBase: `http://127.0.0.1:${alertingPort}`,
    authHeaders,
    registerUser,
    addContact,
    startSessionAndSos,
    stop,
  };
}

test('Delivery E2E: manual SOS delivers via SMS, Push, and Email and updates status truthfully on signed receipts', async (t) => {
  const smsProvider = createFakeProvider('sms', 'twilio');
  const emailProvider = createFakeProvider('email', 'sendgrid');
  const pushProvider = createFakeProvider('push', 'firebase_admin');

  const stack = await createDeliveryStack({
    providers: { sms: smsProvider, email: emailProvider, push: pushProvider },
  });
  t.after(() => stack.stop());

  const user = await stack.registerUser({
    name: 'Meera Nair',
    email: 'meera.delivery@example.com',
    phone: '+919800001001',
  });

  // Register a second SafeRoam user with an FCM token so Contact 2 resolves a push target
  const friendUser = await stack.registerUser({
    name: 'Kavya Rao',
    email: 'kavya.push@example.com',
    phone: '+919800001002',
  });
  const fcmRes = await jsonFetch(`${stack.gwBase}/users/fcm-token`, {
    method: 'PUT',
    headers: stack.authHeaders(friendUser.id),
    body: JSON.stringify({ fcmToken: 'fcm_device_token_kavya_001' }),
  });
  assert.equal(fcmRes.status, 200);

  // Contact 1: Phone + Email -> highest priority channel is SMS
  await stack.addContact(user.id, {
    contactName: 'Riya (Sister)',
    contactPhone: '+919811112222',
    contactEmail: 'riya@example.com',
    priorityLevel: 1,
  });
  // Contact 2: Registered SafeRoam user email only -> resolves FCM token -> Push
  await stack.addContact(user.id, {
    contactName: 'Kavya (App Contact)',
    contactEmail: 'kavya.push@example.com',
    priorityLevel: 2,
  });
  // Contact 3: Email only -> SendGrid Email
  await stack.addContact(user.id, {
    contactName: 'Arjun (Colleague)',
    contactEmail: 'arjun@example.com',
    priorityLevel: 3,
  });

  const { alertId } = await stack.startSessionAndSos(user.id);

  await waitFor(
    async () => {
      const res = await jsonFetch(`${stack.gwBase}/alerts/${alertId}/deliveries`, {
        headers: stack.authHeaders(user.id),
      });
      return res.status === 200 && res.body.data.deliveries.length === 3;
    },
    { label: 'all 3 trusted contact deliveries created' }
  );

  // Before receipts arrive, status MUST be 'sent' (never 'delivered')
  const beforeReceipts = await jsonFetch(`${stack.gwBase}/alerts/${alertId}`, {
    headers: stack.authHeaders(user.id),
  });
  assert.equal(beforeReceipts.status, 200);
  assert.equal(beforeReceipts.body.data.deliverySummary.overallStatus, 'sent');
  assert.equal(beforeReceipts.body.data.deliverySummary.totalContacts, 3);
  assert.equal(beforeReceipts.body.data.deliverySummary.sentContacts, 3);
  assert.equal(beforeReceipts.body.data.deliverySummary.deliveredContacts, 0);
  assert.equal(beforeReceipts.body.data.deliveries.length, 3);

  const smsDelivery = beforeReceipts.body.data.deliveries.find((d) => d.channel === 'sms');
  const pushDelivery = beforeReceipts.body.data.deliveries.find((d) => d.channel === 'push');
  const emailDelivery = beforeReceipts.body.data.deliveries.find((d) => d.channel === 'email');
  assert.ok(smsDelivery && pushDelivery && emailDelivery);
  assert.equal(smsDelivery.provider, 'twilio');
  assert.equal(smsDelivery.attempts, 1);
  assert.ok(smsDelivery.providerMessageId);
  assert.equal(pushDelivery.provider, 'firebase_admin');
  assert.equal(pushDelivery.destination, 'fcm_device_token_kavya_001');
  assert.equal(emailDelivery.provider, 'sendgrid');

  // 1) Signed Twilio StatusCallback receipt -> Contact 1 delivered -> overall partially_delivered
  const twilioUrl = `${stack.gwBase}/notifications/webhooks/twilio`;
  const twilioParams = {
    MessageSid: smsDelivery.providerMessageId,
    MessageStatus: 'delivered',
  };
  const twilioSig = computeTwilioSignature(TWILIO_AUTH_TOKEN, twilioUrl, twilioParams);
  const twilioHookRes = await jsonFetch(twilioUrl, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      'x-twilio-signature': twilioSig,
    },
    body: new URLSearchParams(twilioParams).toString(),
  });
  assert.equal(twilioHookRes.status, 200);
  assert.equal(twilioHookRes.body.data.updated, true);

  const afterSmsReceipt = await jsonFetch(`${stack.gwBase}/alerts/${alertId}`, {
    headers: stack.authHeaders(user.id),
  });
  assert.equal(afterSmsReceipt.body.data.deliverySummary.overallStatus, 'sent');
  assert.equal(afterSmsReceipt.body.data.deliverySummary.deliveredContacts, 1);
  assert.equal(afterSmsReceipt.body.data.deliverySummary.sentContacts, 2);

  // 2) Signed SendGrid Event Webhook -> Contact 3 delivered
  const sgHookRes = await jsonFetch(`${stack.gwBase}/notifications/webhooks/sendgrid`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-saferoam-webhook-secret': SENDGRID_WEBHOOK_SECRET,
    },
    body: JSON.stringify([
      {
        event: 'delivered',
        deliveryId: emailDelivery.id,
        sg_message_id: `${emailDelivery.providerMessageId}.filter001`,
      },
    ]),
  });
  assert.equal(sgHookRes.status, 200);
  assert.equal(sgHookRes.body.data.updated, 1);

  // 3) Internal delivery receipt for Push -> all 3 contacts confirmed delivered
  const pushReceiptRes = await jsonFetch(`${stack.alertingBase}/internal/v1/alerts/deliveries/receipt`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-saferoam-internal-token': INTERNAL_SECRET,
    },
    body: JSON.stringify({
      provider: 'firebase_admin',
      providerMessageId: pushDelivery.providerMessageId,
      status: 'delivered',
    }),
  });
  assert.equal(pushReceiptRes.status, 200);
  assert.equal(pushReceiptRes.body.data.updated, true);

  const afterAllReceipts = await jsonFetch(`${stack.gwBase}/alerts/${alertId}`, {
    headers: stack.authHeaders(user.id),
  });
  assert.equal(afterAllReceipts.body.data.deliverySummary.overallStatus, 'delivered');
  assert.equal(afterAllReceipts.body.data.deliverySummary.deliveredContacts, 3);
  assert.equal(afterAllReceipts.body.data.deliverySummary.failedContacts, 0);

  // Out-of-order late 'sent' webhook must NEVER downgrade an already-'delivered' row
  const lateSentParams = {
    MessageSid: smsDelivery.providerMessageId,
    MessageStatus: 'sent',
  };
  const lateSig = computeTwilioSignature(TWILIO_AUTH_TOKEN, twilioUrl, lateSentParams);
  const lateRes = await jsonFetch(twilioUrl, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      'x-twilio-signature': lateSig,
    },
    body: new URLSearchParams(lateSentParams).toString(),
  });
  assert.equal(lateRes.status, 200);
  assert.equal(lateRes.body.data.updated, false);

  const verifyNoDowngrade = await jsonFetch(`${stack.gwBase}/alerts/${alertId}/deliveries`, {
    headers: stack.authHeaders(user.id),
  });
  const smsAfterLate = verifyNoDowngrade.body.data.deliveries.find((d) => d.id === smsDelivery.id);
  assert.equal(smsAfterLate.status, 'delivered');
});

test('Delivery Outage: transient SMS outage retries with backoff, permanent outage falls back SMS -> Push -> Email, and carrier bounce triggers fallback', async (t) => {
  // Sub-case A: Transient SMS outage recovering on attempt 3
  let transientCalls = 0;
  const flakySms = createFakeProvider('sms', 'twilio', async (req) => {
    transientCalls += 1;
    if (transientCalls < 3) {
      throw new ProviderDeliveryError(`Twilio 503 outage attempt ${transientCalls}`, {
        retryable: true,
        statusCode: 503,
      });
    }
    return {
      provider: 'twilio',
      providerMessageId: `SM_RECOVERED_${req.deliveryId.slice(0, 8)}`,
      status: 'sent',
    };
  });

  const stackA = await createDeliveryStack({
    providers: { sms: flakySms },
    deliveryMaxAttempts: 3,
    deliveryRetryBaseDelayMs: 15,
    deliveryRetryMaxDelayMs: 30,
    deliveryRetryPollIntervalMs: 20,
  });
  t.after(() => stackA.stop());

  const userA = await stackA.registerUser({
    name: 'Anjali Verma',
    email: 'anjali.retry@example.com',
    phone: '+919800002001',
  });
  await stackA.addContact(userA.id, {
    contactName: 'Mom',
    contactPhone: '+919822220001',
    contactEmail: 'mom@example.com',
    priorityLevel: 1,
  });

  const { alertId: alertA } = await stackA.startSessionAndSos(userA.id);

  await waitFor(
    async () => {
      const res = await jsonFetch(`${stackA.gwBase}/alerts/${alertA}/deliveries`, {
        headers: stackA.authHeaders(userA.id),
      });
      return res.status === 200 && res.body.data.deliveries[0]?.status === 'sent';
    },
    { label: 'transient SMS recovery on attempt 3' }
  );

  const resA = await jsonFetch(`${stackA.gwBase}/alerts/${alertA}/deliveries`, {
    headers: stackA.authHeaders(userA.id),
  });
  assert.equal(resA.body.data.deliveries.length, 1);
  assert.equal(resA.body.data.deliveries[0].channel, 'sms');
  assert.equal(resA.body.data.deliveries[0].attempts, 3);
  assert.equal(resA.body.data.deliveries[0].status, 'sent');
  assert.equal(resA.body.data.deliveries[0].failureReason, null);

  // Sub-case B: Permanent SMS outage -> Push permanent outage -> Email fallback succeeds
  const deadSms = createFakeProvider('sms', 'twilio', async () => {
    throw new ProviderDeliveryError('Twilio regional outage (permanent)', {
      retryable: false,
      statusCode: 400,
    });
  });
  const deadPush = createFakeProvider('push', 'firebase_admin', async () => {
    throw new ProviderDeliveryError('UNREGISTERED device token', {
      retryable: false,
      statusCode: 404,
    });
  });
  const healthyEmail = createFakeProvider('email', 'sendgrid');

  const stackB = await createDeliveryStack({
    providers: { sms: deadSms, push: deadPush, email: healthyEmail },
  });
  t.after(() => stackB.stop());

  const userB = await stackB.registerUser({
    name: 'Diya Sen',
    email: 'diya.fallback@example.com',
    phone: '+919800002002',
  });
  const pushTargetUser = await stackB.registerUser({
    name: 'Neha Friend',
    email: 'neha.fallback@example.com',
    phone: '+919800002003',
  });
  await jsonFetch(`${stackB.gwBase}/users/fcm-token`, {
    method: 'PUT',
    headers: stackB.authHeaders(pushTargetUser.id),
    body: JSON.stringify({ fcmToken: 'stale_fcm_token_neha' }),
  });

  await stackB.addContact(userB.id, {
    contactName: 'Neha',
    contactPhone: '+919822220002',
    contactEmail: 'neha.fallback@example.com',
    priorityLevel: 1,
  });

  const { alertId: alertB } = await stackB.startSessionAndSos(userB.id);

  await waitFor(
    async () => {
      const res = await jsonFetch(`${stackB.gwBase}/alerts/${alertB}/deliveries`, {
        headers: stackB.authHeaders(userB.id),
      });
      return (
        res.status === 200 &&
        res.body.data.deliveries.some((d) => d.channel === 'email' && d.status === 'sent')
      );
    },
    { label: 'SMS -> Push -> Email fallback chain' }
  );

  const resB = await jsonFetch(`${stackB.gwBase}/alerts/${alertB}/deliveries`, {
    headers: stackB.authHeaders(userB.id),
  });
  assert.equal(resB.body.data.deliveries.length, 3);
  const [smsRow, pushRow, emailRow] = resB.body.data.deliveries;
  assert.equal(smsRow.channel, 'sms');
  assert.equal(smsRow.status, 'failed');
  assert.match(smsRow.failureReason, /Twilio regional outage/);

  assert.equal(pushRow.channel, 'push');
  assert.equal(pushRow.status, 'failed');
  assert.equal(pushRow.fallbackFromDeliveryId, smsRow.id);
  assert.match(pushRow.failureReason, /UNREGISTERED/);

  assert.equal(emailRow.channel, 'email');
  assert.equal(emailRow.status, 'sent');
  assert.equal(emailRow.fallbackFromDeliveryId, pushRow.id);
  assert.equal(resB.body.data.deliverySummary.overallStatus, 'sent');
  assert.equal(resB.body.data.deliverySummary.totalContacts, 1);

  // Sub-case C: SMS initially accepted ('sent'), then carrier reports 'undelivered' -> triggers Email fallback
  const bounceSms = createFakeProvider('sms', 'twilio');
  const bounceFallbackEmail = createFakeProvider('email', 'sendgrid');
  const stackC = await createDeliveryStack({
    providers: { sms: bounceSms, email: bounceFallbackEmail },
  });
  t.after(() => stackC.stop());

  const userC = await stackC.registerUser({
    name: 'Tara Das',
    email: 'tara.bounce@example.com',
    phone: '+919800002004',
  });
  await stackC.addContact(userC.id, {
    contactName: 'Dad',
    contactPhone: '+919822220003',
    contactEmail: 'dad.fallback@example.com',
    priorityLevel: 1,
  });

  const { alertId: alertC } = await stackC.startSessionAndSos(userC.id);
  await waitFor(
    async () => {
      const res = await jsonFetch(`${stackC.gwBase}/alerts/${alertC}/deliveries`, {
        headers: stackC.authHeaders(userC.id),
      });
      return res.status === 200 && res.body.data.deliveries.length === 1;
    },
    { label: 'initial SMS sent before carrier bounce' }
  );

  const initialC = await jsonFetch(`${stackC.gwBase}/alerts/${alertC}/deliveries`, {
    headers: stackC.authHeaders(userC.id),
  });
  const initialSms = initialC.body.data.deliveries[0];
  assert.equal(initialSms.status, 'sent');

  const twilioUrlC = `${stackC.gwBase}/notifications/webhooks/twilio`;
  const bounceParams = {
    MessageSid: initialSms.providerMessageId,
    MessageStatus: 'undelivered',
    ErrorCode: '30006',
    ErrorMessage: 'Landline or unreachable carrier',
  };
  const bounceSig = computeTwilioSignature(TWILIO_AUTH_TOKEN, twilioUrlC, bounceParams);
  const bounceHook = await jsonFetch(twilioUrlC, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      'x-twilio-signature': bounceSig,
    },
    body: new URLSearchParams(bounceParams).toString(),
  });
  assert.equal(bounceHook.status, 200);

  const afterBounce = await jsonFetch(`${stackC.gwBase}/alerts/${alertC}/deliveries`, {
    headers: stackC.authHeaders(userC.id),
  });
  assert.equal(afterBounce.body.data.deliveries.length, 2);
  const bouncedSms = afterBounce.body.data.deliveries.find((d) => d.channel === 'sms');
  const fallbackEmail = afterBounce.body.data.deliveries.find((d) => d.channel === 'email');
  assert.equal(bouncedSms.status, 'failed');
  assert.match(bouncedSms.failureReason, /Landline or unreachable carrier/);
  assert.equal(fallbackEmail.status, 'sent');
  assert.equal(fallbackEmail.fallbackFromDeliveryId, bouncedSms.id);
});

test('Delivery Partial & Total Failure: reports partially_delivered and failed truthfully without blocking SOS creation', async (t) => {
  const selectiveSms = createFakeProvider('sms', 'twilio', async (req) => {
    if (req.destination === '+919899999999') {
      throw new ProviderDeliveryError('Carrier rejected invalid destination number', {
        retryable: false,
        statusCode: 400,
      });
    }
    return {
      provider: 'twilio',
      providerMessageId: `SM_OK_${req.deliveryId.slice(0, 8)}`,
      status: 'sent',
    };
  });

  const stack = await createDeliveryStack({
    providers: { sms: selectiveSms },
  });
  t.after(() => stack.stop());

  const user = await stack.registerUser({
    name: 'Sana Khan',
    email: 'sana.partial@example.com',
    phone: '+919800003001',
  });
  await stack.addContact(user.id, {
    contactName: 'Reachable Contact',
    contactPhone: '+919833330001',
    priorityLevel: 1,
  });
  await stack.addContact(user.id, {
    contactName: 'Unreachable Contact',
    contactPhone: '+919899999999',
    priorityLevel: 2,
  });

  const { alertId } = await stack.startSessionAndSos(user.id);
  await waitFor(
    async () => {
      const res = await jsonFetch(`${stack.gwBase}/alerts/${alertId}/deliveries`, {
        headers: stack.authHeaders(user.id),
      });
      return res.status === 200 && res.body.data.deliveries.length === 2;
    },
    { label: 'partial failure deliveries recorded' }
  );

  const partialBeforeReceipt = await jsonFetch(`${stack.gwBase}/alerts/${alertId}`, {
    headers: stack.authHeaders(user.id),
  });
  assert.equal(partialBeforeReceipt.body.data.deliverySummary.overallStatus, 'partially_delivered');
  assert.equal(partialBeforeReceipt.body.data.deliverySummary.totalContacts, 2);
  assert.equal(partialBeforeReceipt.body.data.deliverySummary.sentContacts, 1);
  assert.equal(partialBeforeReceipt.body.data.deliverySummary.failedContacts, 1);
  assert.equal(partialBeforeReceipt.body.data.deliverySummary.deliveredContacts, 0);

  const reachableRow = partialBeforeReceipt.body.data.deliveries.find(
    (d) => d.contactName === 'Reachable Contact'
  );
  const failedRow = partialBeforeReceipt.body.data.deliveries.find(
    (d) => d.contactName === 'Unreachable Contact'
  );
  assert.equal(failedRow.status, 'failed');
  assert.match(failedRow.failureReason, /Carrier rejected invalid destination number/);

  // Confirm receipt for Reachable Contact -> still partially_delivered because Unreachable Contact failed
  const twilioUrl = `${stack.gwBase}/notifications/webhooks/twilio`;
  const params = { MessageSid: reachableRow.providerMessageId, MessageStatus: 'delivered' };
  const sig = computeTwilioSignature(TWILIO_AUTH_TOKEN, twilioUrl, params);
  await jsonFetch(twilioUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-twilio-signature': sig },
    body: new URLSearchParams(params).toString(),
  });

  const partialAfterReceipt = await jsonFetch(`${stack.gwBase}/alerts/${alertId}`, {
    headers: stack.authHeaders(user.id),
  });
  assert.equal(partialAfterReceipt.body.data.deliverySummary.overallStatus, 'partially_delivered');
  assert.equal(partialAfterReceipt.body.data.deliverySummary.deliveredContacts, 1);
  assert.equal(partialAfterReceipt.body.data.deliverySummary.failedContacts, 1);

  // Total failure user: single contact fails permanently -> SOS alert STILL created, overallStatus === 'failed'
  const totalFailUser = await stack.registerUser({
    name: 'Nisha Roy',
    email: 'nisha.totalfail@example.com',
    phone: '+919800003002',
  });
  await stack.addContact(totalFailUser.id, {
    contactName: 'Broken Number',
    contactPhone: '+919899999999',
    priorityLevel: 1,
  });

  const { alertId: failAlertId } = await stack.startSessionAndSos(totalFailUser.id);
  await waitFor(
    async () => {
      const res = await jsonFetch(`${stack.gwBase}/alerts/${failAlertId}`, {
        headers: stack.authHeaders(totalFailUser.id),
      });
      return res.status === 200 && res.body.data.deliveries.length === 1;
    },
    { label: 'total failure alert still persisted' }
  );

  const totalFailAlert = await jsonFetch(`${stack.gwBase}/alerts/${failAlertId}`, {
    headers: stack.authHeaders(totalFailUser.id),
  });
  assert.equal(totalFailAlert.status, 200);
  assert.equal(totalFailAlert.body.data.id, failAlertId);
  assert.equal(totalFailAlert.body.data.deliverySummary.overallStatus, 'failed');
  assert.equal(totalFailAlert.body.data.deliverySummary.deliveredContacts, 0);
  assert.equal(totalFailAlert.body.data.deliverySummary.failedContacts, 1);
});

test('Delivery Security: unconfigured/placeholder providers never fake success and unsigned webhooks return 401', async (t) => {
  const emptyProviders = createNotificationProvidersFromEnv({});
  assert.equal(emptyProviders.sms.isConfigured(), false);
  assert.equal(emptyProviders.email.isConfigured(), false);
  assert.equal(emptyProviders.push.isConfigured(), false);

  const placeholderProviders = createNotificationProvidersFromEnv({
    TWILIO_ACCOUNT_SID: 'REPLACE_WITH_TWILIO_SID',
    TWILIO_AUTH_TOKEN: 'REPLACE_WITH_TWILIO_TOKEN',
    TWILIO_PHONE_NUMBER: '+15551234567',
    SENDGRID_API_KEY: 'YOUR_SENDGRID_KEY',
    SENDGRID_FROM_EMAIL: 'alerts@example.com',
    SMTP_HOST: 'CHANGEME_SMTP_HOST',
    SMTP_FROM: 'alerts@example.com',
    FIREBASE_SERVICE_ACCOUNT_BASE64: 'REPLACE_WITH_BASE64',
  });
  assert.equal(placeholderProviders.sms.isConfigured(), false);
  assert.equal(placeholderProviders.email.isConfigured(), false);
  assert.equal(placeholderProviders.push.isConfigured(), false);

  const stack = await createDeliveryStack({ providers: emptyProviders });
  t.after(() => stack.stop());

  const user = await stack.registerUser({
    name: 'Pooja Nair',
    email: 'pooja.unconf@example.com',
    phone: '+919800004001',
  });
  await stack.addContact(user.id, {
    contactName: 'Emergency Contact',
    contactPhone: '+919844440001',
    contactEmail: 'emergency@example.com',
    priorityLevel: 1,
  });

  const { alertId } = await stack.startSessionAndSos(user.id);
  await waitFor(
    async () => {
      const res = await jsonFetch(`${stack.gwBase}/alerts/${alertId}/deliveries`, {
        headers: stack.authHeaders(user.id),
      });
      return res.status === 200 && res.body.data.deliveries.length === 2;
    },
    { label: 'unconfigured sms + email fallback recorded as failed' }
  );

  const unconfAlert = await jsonFetch(`${stack.gwBase}/alerts/${alertId}`, {
    headers: stack.authHeaders(user.id),
  });
  assert.equal(unconfAlert.body.data.deliverySummary.overallStatus, 'failed');
  assert.equal(
    unconfAlert.body.data.deliveries.every((d) => d.status === 'failed' && /No configured/.test(d.failureReason)),
    true
  );

  // Unsigned / forged Twilio webhook must be rejected with 401
  const badTwilio = await jsonFetch(`${stack.gwBase}/notifications/webhooks/twilio`, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      'x-twilio-signature': 'forged-signature',
    },
    body: new URLSearchParams({ MessageSid: 'SM_FORGED', MessageStatus: 'delivered' }).toString(),
  });
  assert.equal(badTwilio.status, 401);

  // Missing / wrong SendGrid webhook secret must be rejected with 401
  const badSendGrid = await jsonFetch(`${stack.gwBase}/notifications/webhooks/sendgrid`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-saferoam-webhook-secret': 'wrong-secret',
    },
    body: JSON.stringify([{ event: 'delivered', sg_message_id: 'sg_forged' }]),
  });
  assert.equal(badSendGrid.status, 401);
});

test('Provider Adapters: Twilio, SendGrid, SMTP, and Firebase Admin adapters format real requests and classify errors', async () => {
  const sampleReq = {
    deliveryId: 'del-001',
    alertId: 'alert-001',
    destination: '+919800009999',
    contactName: 'Riya',
    subject: '[SafeRoam CRITICAL] MANUAL SOS',
    body: 'Please check immediately',
    responseUrl: 'https://saferoam.app/respond/token123',
  };

  // 1. TwilioSmsAdapter wire format + error classification
  let capturedTwilio = null;
  const twilio = new TwilioSmsAdapter({
    accountSid: 'AC1234567890abcdef',
    authToken: 'secret-token-xyz',
    fromNumber: '+15550001111',
    statusCallbackUrl: 'https://api.saferoam.app/api/v1/notifications/webhooks/twilio',
    fetchImpl: async (url, init) => {
      capturedTwilio = { url: String(url), init };
      return new Response(JSON.stringify({ sid: 'SM999888777', status: 'queued' }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      });
    },
  });
  assert.equal(twilio.isConfigured(), true);
  const twilioOut = await twilio.send(sampleReq);
  assert.equal(twilioOut.provider, 'twilio');
  assert.equal(twilioOut.providerMessageId, 'SM999888777');
  assert.equal(twilioOut.status, 'sent');
  assert.match(capturedTwilio.url, /\/2010-04-01\/Accounts\/AC1234567890abcdef\/Messages\.json$/);
  assert.match(capturedTwilio.init.headers.Authorization, /^Basic /);
  assert.match(String(capturedTwilio.init.body), /StatusCallback=https%3A%2F%2Fapi\.saferoam\.app/);

  const twilio503 = new TwilioSmsAdapter({
    accountSid: 'AC123',
    authToken: 'tok',
    fromNumber: '+15550001111',
    fetchImpl: async () => new Response(JSON.stringify({ message: 'Service Unavailable' }), { status: 503 }),
  });
  await assert.rejects(
    () => twilio503.send(sampleReq),
    (err) => err instanceof ProviderDeliveryError && err.retryable === true && err.statusCode === 503
  );

  // 2. SendGridEmailAdapter wire format
  let capturedSg = null;
  const sendgrid = new SendGridEmailAdapter({
    apiKey: 'SG.test-key-123',
    fromEmail: 'alerts@saferoam.app',
    fetchImpl: async (url, init) => {
      capturedSg = { url: String(url), init };
      return new Response('', {
        status: 202,
        headers: { 'x-message-id': 'sg_msg_abc123' },
      });
    },
  });
  const sgOut = await sendgrid.send({ ...sampleReq, destination: 'riya@example.com' });
  assert.equal(sgOut.provider, 'sendgrid');
  assert.equal(sgOut.providerMessageId, 'sg_msg_abc123');
  assert.equal(capturedSg.init.headers.Authorization, 'Bearer SG.test-key-123');
  const sgBody = JSON.parse(String(capturedSg.init.body));
  assert.equal(sgBody.personalizations[0].custom_args.deliveryId, 'del-001');
  assert.equal(sgBody.personalizations[0].custom_args.alertId, 'alert-001');

  // 3. SmtpEmailAdapter transport + retryable vs permanent error classification
  let capturedMail = null;
  const smtp = new SmtpEmailAdapter({
    fromEmail: 'alerts@saferoam.app',
    transport: {
      async sendMail(mail) {
        capturedMail = mail;
        return { messageId: '<smtp-msg-001@saferoam.app>' };
      },
    },
  });
  assert.equal(smtp.isConfigured(), true);
  const smtpOut = await smtp.send({ ...sampleReq, destination: 'riya@example.com' });
  assert.equal(smtpOut.provider, 'smtp');
  assert.equal(smtpOut.providerMessageId, '<smtp-msg-001@saferoam.app>');
  assert.equal(capturedMail.headers['X-SafeRoam-Delivery-Id'], 'del-001');

  const smtpPermanentFail = new SmtpEmailAdapter({
    fromEmail: 'alerts@saferoam.app',
    transport: {
      async sendMail() {
        const err = new Error('550 User unknown');
        err.responseCode = 550;
        throw err;
      },
    },
  });
  await assert.rejects(
    () => smtpPermanentFail.send({ ...sampleReq, destination: 'bad@example.com' }),
    (err) => err instanceof ProviderDeliveryError && err.retryable === false && err.statusCode === 550
  );

  // 4. FirebaseAdminPushAdapter: RS256 OAuth JWT exchange + token cache + FCM HTTP v1
  const { privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const serviceAccountBase64 = Buffer.from(
    JSON.stringify({
      project_id: 'saferoam-test-project',
      client_email: 'firebase-admin@saferoam-test-project.iam.gserviceaccount.com',
      private_key: privateKey,
    }),
    'utf8'
  ).toString('base64');

  let oauthCalls = 0;
  let fcmCalls = 0;
  let lastFcmPayload = null;
  const fcm = new FirebaseAdminPushAdapter({
    serviceAccountBase64,
    fetchImpl: async (url, init) => {
      const target = String(url);
      if (target.includes('oauth2.googleapis.com/token')) {
        oauthCalls += 1;
        assert.match(String(init.body), /grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer/);
        return new Response(JSON.stringify({ access_token: 'ya29.test-fcm-token', expires_in: 3600 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      fcmCalls += 1;
      assert.equal(init.headers.Authorization, 'Bearer ya29.test-fcm-token');
      assert.match(target, /\/v1\/projects\/saferoam-test-project\/messages:send$/);
      lastFcmPayload = JSON.parse(String(init.body));
      return new Response(
        JSON.stringify({ name: `projects/saferoam-test-project/messages/fcm-${fcmCalls}` }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    },
  });
  assert.equal(fcm.isConfigured(), true);
  const push1 = await fcm.send({ ...sampleReq, destination: 'device-token-1' });
  const push2 = await fcm.send({ ...sampleReq, destination: 'device-token-2' });
  assert.equal(oauthCalls, 1, 'OAuth access token should be cached across consecutive sends');
  assert.equal(fcmCalls, 2);
  assert.equal(push1.providerMessageId, 'projects/saferoam-test-project/messages/fcm-1');
  assert.equal(push2.providerMessageId, 'projects/saferoam-test-project/messages/fcm-2');
  assert.equal(lastFcmPayload.message.android.priority, 'HIGH');
  assert.equal(lastFcmPayload.message.data.deliveryId, 'del-001');
});

test('Web Client UI Guard: never claims contacts were notified optimistically without delivery status', async () => {
  const appTsx = (
    await Promise.all([
      fs.readFile(path.join(REPO_ROOT, 'apps', 'web-client', 'src', 'app', 'AuthenticatedApp.tsx'), 'utf8'),
      fs.readFile(path.join(REPO_ROOT, 'apps', 'web-client', 'src', 'features', 'alerts', 'AlertsView.tsx'), 'utf8'),
      fs.readFile(path.join(REPO_ROOT, 'apps', 'web-client', 'src', 'features', 'journey', 'HomeView.tsx'), 'utf8'),
    ])
  ).join('\n');
  assert.equal(
    appTsx.includes('SOS alert dispatched to your active trusted contacts.'),
    false,
    'UI must never claim contacts were notified immediately on SOS trigger'
  );
  assert.equal(
    appTsx.includes('deliverySummary'),
    true,
    'UI must render trusted-contact notification status from backend deliverySummary'
  );
  assert.equal(
    appTsx.includes("case 'delivered':"),
    true,
    'UI must only show confirmed notified status when overallStatus is delivered'
  );
});
