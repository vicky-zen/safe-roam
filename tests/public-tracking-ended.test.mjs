import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { InMemoryOutbox, NotFoundError } from '../packages/contracts/dist/index.js';
import {
  ENDED_SHARE_TOKEN_TTL_MS,
  JourneyApplicationService,
} from '../services/journey-service/dist/application/journey.service.js';
import { CoordinateCipher } from '../services/journey-service/dist/domain/models.js';
import { InMemoryJourneyRepository } from '../services/journey-service/dist/infrastructure/repositories.js';
import { JOURNEY_MIGRATIONS } from '../services/journey-service/dist/infrastructure/migrations.js';

function setup(initialNowMs = Date.parse('2026-12-26T10:00:00.000Z')) {
  let nowMs = initialNowMs;
  const repo = new InMemoryJourneyRepository();
  const outbox = new InMemoryOutbox();
  const cipher = new CoordinateCipher(crypto.randomBytes(32));
  const service = new JourneyApplicationService(repo, outbox, cipher, {
    now: () => nowMs,
  });
  return {
    repo,
    service,
    setNow: (ms) => {
      nowMs = ms;
    },
    advanceMs: (ms) => {
      nowMs += ms;
    },
  };
}

test('migration 006 adds ended_share_token_hash and ended_at without touching 001–005', () => {
  const versions = JOURNEY_MIGRATIONS.map((m) => m.version);
  assert.ok(versions.includes('006_add_ended_share_token_hash'));
  assert.equal(versions.at(-1), '006_add_ended_share_token_hash');
  const m6 = JOURNEY_MIGRATIONS.find((m) => m.version === '006_add_ended_share_token_hash');
  assert.match(m6.upSql, /ended_share_token_hash/);
  assert.match(m6.upSql, /ended_at/);
  assert.match(m6.upSql, /WHERE status = 'completed' AND ended_share_token_hash IS NOT NULL/);
});

test('ended link returns 200 completed with no location, destination, or ping leak', async () => {
  const { repo, service, advanceMs } = setup();
  const userId = '00000000-0000-4000-8000-000000000021';

  const started = await service.startSession(userId, {
    originLat: 12.9716,
    originLng: 77.5946,
    destAddress: 'Indiranagar Metro',
    expectedDurationS: 1800,
    clientPlatform: 'web',
  });
  await service.recordPing(userId, started.sessionId, 'ping-ended-1', {
    lat: 12.975,
    lng: 77.601,
  });

  advanceMs(5 * 60 * 1000);
  await service.endSession(userId, started.sessionId);

  // Active share_token_hash MUST be cleared so active lookup can never match.
  const stored = await repo.findSessionById(started.sessionId);
  assert.equal(stored.shareTokenHash, '');
  assert.ok(stored.endedShareTokenHash);
  assert.equal(stored.status, 'completed');

  const view = await service.getPublicTrackingView(started.shareToken);
  assert.deepEqual(Object.keys(view).sort(), ['endedAt', 'hasAlert', 'status']);
  assert.equal(view.status, 'completed');
  assert.equal(view.hasAlert, false);
  assert.equal(view.endedAt, stored.endedAt);
  assert.equal('lastLat' in view, false);
  assert.equal('lastLng' in view, false);
  assert.equal('lastPingAt' in view, false);
  assert.equal('destAddress' in view, false);
  assert.equal('userName' in view, false);
  assert.equal('sessionId' in view, false);
});

test('ended link with alert preserves hasAlert true and still leaks no location data', async () => {
  const { repo, service } = setup();
  const userId = '00000000-0000-4000-8000-000000000022';

  const started = await service.startSession(userId, {
    originLat: 12.9716,
    originLng: 77.5946,
    destAddress: 'MG Road',
    expectedDurationS: 1800,
    clientPlatform: 'web',
  });
  const stored = await repo.findSessionById(started.sessionId);
  stored.hasAlert = true;
  await repo.updateSession(stored);

  await service.endSession(userId, started.sessionId);

  const view = await service.getPublicTrackingView(started.shareToken);
  assert.deepEqual(Object.keys(view).sort(), ['endedAt', 'hasAlert', 'status']);
  assert.equal(view.status, 'completed');
  assert.equal(view.hasAlert, true);
});

test('bogus link returns 404 with the same message', async () => {
  const { service } = setup();
  await assert.rejects(
    () => service.getPublicTrackingView('definitely-not-a-real-token'),
    (err) => err instanceof NotFoundError && err.message === 'Tracking link expired or invalid.'
  );
});

test('ended link past 24h window returns 404 and cleanup job clears expired hashes', async () => {
  const { repo, service, advanceMs } = setup();
  const userId = '00000000-0000-4000-8000-000000000023';

  const started = await service.startSession(userId, {
    destAddress: 'Koramangala',
    expectedDurationS: 1800,
    clientPlatform: 'web',
  });
  await service.endSession(userId, started.sessionId);

  // Just inside 24h window -> still returns 200 completed
  advanceMs(ENDED_SHARE_TOKEN_TTL_MS - 1000);
  const stillValid = await service.getPublicTrackingView(started.shareToken);
  assert.equal(stillValid.status, 'completed');

  // Cleanup inside 24h window must NOT clear it
  assert.equal(await service.cleanupExpiredEndedShareTokens(), 0);

  // Past 24h window -> returns 404 with exact same message
  advanceMs(2000);
  await assert.rejects(
    () => service.getPublicTrackingView(started.shareToken),
    (err) => err instanceof NotFoundError && err.message === 'Tracking link expired or invalid.'
  );

  // Cleanup past 24h window clears endedShareTokenHash
  assert.equal(await service.cleanupExpiredEndedShareTokens(), 1);
  const afterCleanup = await repo.findSessionById(started.sessionId);
  assert.equal(afterCleanup.endedShareTokenHash, null);
});
