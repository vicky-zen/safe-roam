import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';

import { AlertDeliveryOrchestrator } from '../services/alerting-service/dist/application/delivery.service.js';
import {
  InMemoryAlertDeliveryRepository,
  InMemoryAlertRepository,
} from '../services/alerting-service/dist/infrastructure/repositories.js';
import { JourneyApplicationService } from '../services/journey-service/dist/application/journey.service.js';
import { CoordinateCipher } from '../services/journey-service/dist/domain/models.js';
import { InMemoryJourneyRepository } from '../services/journey-service/dist/infrastructure/repositories.js';

function createFakeProvider(channel, providerName, sink) {
  return {
    channel,
    providerName,
    isConfigured: () => true,
    async send(request) {
      sink.push({ channel, ...request });
      return {
        provider: providerName,
        providerMessageId: `${providerName}_${sink.length}`,
        status: 'sent',
      };
    },
  };
}

function makeAlert(overrides = {}) {
  return {
    id: crypto.randomUUID(),
    userId: '00000000-0000-4000-8000-000000000001',
    userName: 'Asha',
    sessionId: '00000000-0000-4000-8000-000000000002',
    alertType: 'manual_sos',
    severity: 'critical',
    status: 'active',
    isCovert: false,
    isRead: false,
    lastLat: null,
    lastLng: null,
    escalationLevel: 1,
    targetContactIds: [],
    createdAt: new Date().toISOString(),
    acknowledgedAt: null,
    resolvedAt: null,
    ...overrides,
  };
}

function createOrchestrator(sent) {
  const alertRepo = new InMemoryAlertRepository();
  const deliveryRepo = new InMemoryAlertDeliveryRepository();
  const providers = {
    sms: createFakeProvider('sms', 'fake-sms', sent),
    email: createFakeProvider('email', 'fake-email', sent),
    push: createFakeProvider('push', 'fake-push', sent),
  };
  const targetResolver = {
    async resolveForUser() {
      return {
        userName: 'Asha',
        userEmail: 'asha@example.com',
        userPhone: '+919900000001',
        userFcmToken: null,
        contacts: [
          {
            id: 'c-1',
            contactName: 'Priya',
            contactPhone: '+919900000002',
            contactEmail: null,
            fcmToken: null,
            priorityLevel: 1,
          },
          {
            id: 'c-2',
            contactName: 'Rohan',
            contactPhone: null,
            contactEmail: 'rohan@example.com',
            fcmToken: null,
            priorityLevel: 2,
          },
        ],
      };
    },
  };
  return {
    alertRepo,
    orchestrator: new AlertDeliveryOrchestrator(alertRepo, deliveryRepo, providers, targetResolver, {
      publicAppUrl: 'https://saferoam.test',
      maxAttempts: 1,
      retryBaseDelayMs: 0,
      retryMaxDelayMs: 0,
    }),
  };
}

test('AlertDeliveryOrchestrator formats SMS and email wording for null, NaN, (0,0), and normal coordinates', async () => {
  const cases = [
    {
      name: 'null coordinates',
      lastLat: null,
      lastLng: null,
      expectUnknown: true,
      expectQuery: null,
    },
    {
      name: 'NaN latitude',
      lastLat: 'NaN',
      lastLng: '77.5946',
      expectUnknown: true,
      expectQuery: null,
    },
    {
      name: 'empty string coordinates',
      lastLat: '',
      lastLng: '   ',
      expectUnknown: true,
      expectQuery: null,
    },
    {
      name: 'valid (0, 0) coordinates',
      lastLat: '0',
      lastLng: '0',
      expectUnknown: false,
      expectQuery: 'query=0%2C0',
    },
    {
      name: 'normal coordinates',
      lastLat: '13.0827',
      lastLng: '80.2707',
      expectUnknown: false,
      expectQuery: 'query=13.0827%2C80.2707',
    },
  ];

  for (const tc of cases) {
    const sent = [];
    const { alertRepo, orchestrator } = createOrchestrator(sent);
    const alert = makeAlert({ lastLat: tc.lastLat, lastLng: tc.lastLng });
    await alertRepo.create(alert);
    await orchestrator.dispatchForAlert(alert, 'resp-token-1');

    assert.equal(sent.length, 2, `${tc.name}: expected SMS and email dispatch`);
    for (const msg of sent) {
      if (tc.expectUnknown) {
        assert.match(msg.body, /Location unknown \(not shared\)\./, `${tc.name} (${msg.channel})`);
        assert.doesNotMatch(msg.body, /google\.com\/maps/, `${tc.name} (${msg.channel})`);
      } else {
        assert.doesNotMatch(msg.body, /Location unknown/, `${tc.name} (${msg.channel})`);
        assert.ok(msg.body.includes(tc.expectQuery), `${tc.name} (${msg.channel}): expected ${tc.expectQuery} in ${msg.body}`);
      }
    }
  }
});

test('JourneyApplicationService handles null last location cleanly across tracking, internal, admin, history, and SOS paths', async () => {
  const repo = new InMemoryJourneyRepository();
  const queued = [];
  const outbox = {
    async enqueue(_producer, _topic, eventType, _aggType, _aggId, payload) {
      queued.push({ eventType, payload });
    },
    async listPending() {
      return queued;
    },
    async markPublished() {},
    async markFailed() {},
  };
  const cipher = new CoordinateCipher(crypto.randomBytes(32));
  const service = new JourneyApplicationService(repo, outbox, cipher);

  const userId = '00000000-0000-4000-8000-000000000010';
  const started = await service.startSession(userId, {
    destAddress: 'Central Station',
    expectedDurationS: 1800,
    clientPlatform: 'web',
  });

  const active = await service.getActiveSession(userId);
  assert.ok(active);
  assert.equal(active.lastLat, null);
  assert.equal(active.lastLng, null);
  assert.equal(active.lastPingAt, null);
  assert.equal(active.pingCount, 0);

  const tracking = await service.getPublicTrackingView(started.shareToken);
  assert.equal(tracking.lastLat, null);
  assert.equal(tracking.lastLng, null);
  assert.equal(tracking.lastPingAt, null);

  const internalSessions = await service.listInternalActiveSessions();
  assert.equal(internalSessions.length, 1);
  assert.equal(internalSessions[0].lastPing, null);

  const adminList = await service.listSessionsForAdmin({ includeLocation: true });
  assert.equal(adminList.items.length, 1);
  assert.equal(adminList.items[0].lastLat, null);
  assert.equal(adminList.items[0].lastLng, null);

  const adminDetail = await service.getSessionForAdmin(started.sessionId, true);
  assert.equal(adminDetail.lastLat, null);
  assert.equal(adminDetail.lastLng, null);

  const sos = await service.triggerManualSos(userId, started.sessionId, 'SOS without location', 'sos-null-key-1');
  assert.ok(sos.alertId);
  const sosEvent = queued.find((e) => e.eventType === 'anomaly.created');
  assert.ok(sosEvent);
  assert.equal(sosEvent.payload.lastLat, null);
  assert.equal(sosEvent.payload.lastLng, null);

  await service.endSession(userId, started.sessionId);
  const history = await service.getSessionHistory(userId);
  assert.equal(history.items.length, 1);
  assert.equal(history.items[0].pingCount, 0);
});
