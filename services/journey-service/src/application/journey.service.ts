import crypto from 'node:crypto';
import {
  buildCursorPage,
  ConflictError,
  ForbiddenError,
  KAFKA_TOPICS,
  NotFoundError,
  PostgresOutboxStore,
  ValidationError,
  type CursorPage,
  type JourneyLifecyclePayload,
  type LocationSignalPayload,
  type OutboxFlushResult,
  type OutboxStore,
  type SqlExecutor,
} from '@saferoam/contracts';
import {
  CoordinateCipher,
  hashShareToken,
  type AdminListSessionsOptions,
  type Checkin,
  type JourneyRepository,
  type ListSessionsOptions,
  type TravelSession,
} from '../domain/models.js';
import { PostgresJourneyRepository } from '../infrastructure/repositories.js';
import type { ContactOwnershipVerifier } from './checkin-scheduler.js';

const MAX_CHECKIN_HORIZON_MS = 90 * 24 * 60 * 60 * 1000; // 90 days
export const ENDED_SHARE_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const MAX_BATCH_PINGS = 100;

function validateCoordinates(lat: unknown, lng: unknown, contextLabel = 'Ping'): { lat: number; lng: number } {
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    throw new ValidationError(`${contextLabel}: numeric finite lat and lng coordinates are required.`);
  }
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw new ValidationError(`${contextLabel}: lat must be between -90 and 90 and lng between -180 and 180.`);
  }
  return { lat, lng };
}

export interface JourneyServiceRuntimeHooks {
  readonly db?: SqlExecutor;
  readonly flushOutbox?: () => Promise<OutboxFlushResult & { readonly lastError?: string }>;
  readonly contactVerifier?: ContactOwnershipVerifier | null;
  readonly now?: () => number;
  readonly defaultReminderLeadSeconds?: number;
}

export interface ManualSosResult {
  readonly alertId: string;
  readonly idempotencyKey: string;
  readonly deduplicated: boolean;
  readonly deliveryStatus: 'dispatched' | 'queued_for_retry';
  readonly deliveryError?: string;
}

export class JourneyApplicationService {
  private readonly sessionLocks = new Map<string, Promise<unknown>>();

  constructor(
    private readonly repo: JourneyRepository,
    private readonly outbox: OutboxStore,
    private readonly cipher: CoordinateCipher,
    private readonly hooks: JourneyServiceRuntimeHooks = {}
  ) {}

  private withSessionLock<T>(sessionId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.sessionLocks.get(sessionId) ?? Promise.resolve();
    const next = prev.then(fn);
    const tracked = next.then(
      () => undefined,
      () => undefined
    );
    void tracked.then(() => {
      if (this.sessionLocks.get(sessionId) === tracked) {
        this.sessionLocks.delete(sessionId);
      }
    });
    this.sessionLocks.set(sessionId, tracked);
    return next;
  }

  public async getPublicTrackingView(rawShareToken: string) {
    const tokenHash = hashShareToken(rawShareToken);
    const session = await this.repo.findActiveSessionByShareTokenHash(tokenHash);
    if (session) {
      const coords = session.encryptedLastLocation ? this.cipher.decrypt(session.encryptedLastLocation) : null;
      return {
        sessionId: session.sessionId,
        status: session.status,
        lastLat: coords ? String(coords.lat) : null,
        lastLng: coords ? String(coords.lng) : null,
        lastPingAt: session.lastPingAt,
        destAddress: session.destAddress,
        hasAlert: session.hasAlert,
      };
    }

    if (this.repo.findEndedSessionByShareTokenHash) {
      const nowMs = this.hooks.now ? this.hooks.now() : Date.now();
      const sinceIso = new Date(nowMs - ENDED_SHARE_TOKEN_TTL_MS).toISOString();
      const ended = await this.repo.findEndedSessionByShareTokenHash(tokenHash, sinceIso);
      if (ended && ended.endedAt) {
        return {
          status: 'completed' as const,
          endedAt: ended.endedAt,
          hasAlert: Boolean(ended.hasAlert),
        };
      }
    }

    throw new NotFoundError('Tracking link expired or invalid.');
  }

  public async cleanupExpiredEndedShareTokens(nowMs?: number): Promise<number> {
    if (!this.repo.clearExpiredEndedShareTokens) return 0;
    const effectiveNow = nowMs ?? (this.hooks.now ? this.hooks.now() : Date.now());
    const cutoffIso = new Date(effectiveNow - ENDED_SHARE_TOKEN_TTL_MS).toISOString();
    return this.repo.clearExpiredEndedShareTokens(cutoffIso);
  }

  public async listInternalActiveSessions() {
    const active = await this.repo.listAllActiveSessions();
    return active.map((s) => {
      const coords = s.encryptedLastLocation ? this.cipher.decrypt(s.encryptedLastLocation) : null;
      return {
        sessionId: s.sessionId,
        userId: s.userId,
        clientPlatform: s.clientPlatform,
        expectedEndAt: s.expectedEndAt ? Math.floor(Date.parse(s.expectedEndAt) / 1000) : null,
        lastPingAt: s.lastPingAt ? Math.floor(Date.parse(s.lastPingAt) / 1000) : null,
        isSnoozed: Boolean(s.snoozedUntil && s.snoozedUntil > Date.now()),
        atKnownStop: false,
        lastPing: coords,
      };
    });
  }

  public async startSession(
    userId: string,
    input: {
      originLat?: number;
      originLng?: number;
      destAddress?: string;
      expectedDurationS?: number;
      clientPlatform?: 'android' | 'ios_pwa' | 'web';
    },
    traceparent?: string
  ) {
    const existingActive = await this.repo.findActiveSessionByUser(userId);
    if (existingActive) {
      throw new ConflictError(
        'An active journey already exists for this user. End your current journey before starting a new one.'
      );
    }

    const hasOrigin = input.originLat !== undefined || input.originLng !== undefined;
    if (hasOrigin) {
      validateCoordinates(input.originLat, input.originLng, 'Origin coordinates');
    }

    const nowMs = this.hooks.now ? this.hooks.now() : Date.now();
    const sessionId = crypto.randomUUID();
    const shareToken = crypto.randomBytes(32).toString('hex');
    const startedAt = new Date(nowMs).toISOString();
    const durationS = typeof input.expectedDurationS === 'number' && input.expectedDurationS > 0 ? input.expectedDurationS : 1800;
    const expectedEndAt = new Date(nowMs + durationS * 1000).toISOString();

    const session: TravelSession = {
      sessionId,
      userId,
      status: 'active',
      clientPlatform: input.clientPlatform ?? 'web',
      startedAt,
      expectedEndAt,
      destAddress: input.destAddress ?? null,
      snoozedUntil: null,
      encryptedLastLocation: hasOrigin ? this.cipher.encrypt(input.originLat!, input.originLng!) : null,
      lastPingAt: hasOrigin ? startedAt : null,
      pingCount: hasOrigin ? 1 : 0,
      shareTokenHash: hashShareToken(shareToken),
      hasAlert: false,
    };

    const lifecycle: JourneyLifecyclePayload = {
      sessionId,
      userId,
      action: 'started',
      expectedEndAt,
      destAddress: session.destAddress,
      occurredAt: startedAt,
    };

    const persistStart = async (repo: JourneyRepository, outbox: OutboxStore): Promise<void> => {
      await repo.createSession(session);
      await outbox.enqueue(
        'journey-service',
        KAFKA_TOPICS.JOURNEY_LIFECYCLE,
        'journey.started',
        'session',
        sessionId,
        lifecycle,
        `journey:start:${sessionId}`,
        traceparent
      );
    };

    if (this.hooks.db) {
      await this.hooks.db.withTransaction(async (tx) => {
        const txRepo = new PostgresJourneyRepository(tx);
        const txOutbox = new PostgresOutboxStore(tx, { supportsRetryMetadata: true });
        await persistStart(txRepo, txOutbox);
      });
    } else {
      await persistStart(this.repo, this.outbox);
    }

    return { sessionId, shareToken };
  }

  public async getActiveSession(userId: string) {
    const session = await this.repo.findActiveSessionByUser(userId);
    if (!session) return null;
    const coords = session.encryptedLastLocation ? this.cipher.decrypt(session.encryptedLastLocation) : null;
    return {
      ...session,
      lastLat: coords ? String(coords.lat) : null,
      lastLng: coords ? String(coords.lng) : null,
    };
  }

  public async getSessionHistory(
    userId: string,
    options?: ListSessionsOptions
  ): Promise<CursorPage<TravelSession>> {
    const limit = Math.min(Math.max(Math.trunc(options?.limit ?? 25) || 25, 1), 100);
    const rows = await this.repo.listCompletedSessionsByUser(userId, { ...options, limit });
    return buildCursorPage(rows, limit, (s) => ({ ts: s.startedAt, id: s.sessionId }));
  }

  public async listSessionsForAdmin(
    options: AdminListSessionsOptions & { readonly includeLocation?: boolean } = {}
  ) {
    const limit = Math.min(Math.max(Math.trunc(options.limit ?? 20) || 20, 1), 100);
    const includeLocation = Boolean(options.includeLocation);
    const [rows, total] = await Promise.all([
      this.repo.listAllSessions({
        status: options.status,
        userId: options.userId,
        limit,
        cursor: options.cursor,
      }),
      this.repo.countSessions({ status: options.status, userId: options.userId }),
    ]);
    const page = buildCursorPage(rows, limit, (s) => ({ ts: s.startedAt, id: s.sessionId }));
    const items = page.items.map((s) => {
      // Never decrypt or expose GPS coordinates unless caller explicitly holds locations:read_sensitive.
      const coords =
        includeLocation && s.encryptedLastLocation
          ? this.cipher.decrypt(s.encryptedLastLocation)
          : null;
      return {
        sessionId: s.sessionId,
        userId: s.userId,
        status: s.status,
        clientPlatform: s.clientPlatform,
        startedAt: s.startedAt,
        expectedEndAt: s.expectedEndAt,
        destAddress: s.destAddress,
        snoozedUntil: s.snoozedUntil,
        lastPingAt: s.lastPingAt,
        pingCount: s.pingCount,
        hasAlert: s.hasAlert,
        lastLat: includeLocation && coords ? String(coords.lat) : null,
        lastLng: includeLocation && coords ? String(coords.lng) : null,
        locationRedacted: !includeLocation,
        ...(!includeLocation ? { locationAccessDeniedReason: 'role_restricted' } : {}),
      };
    });
    return {
      items,
      meta: {
        ...page.meta,
        total,
      },
    };
  }

  public async getSessionForAdmin(sessionId: string, includeLocation = false) {
    const s = await this.repo.findSessionById(sessionId);
    if (!s) {
      throw new NotFoundError('Journey session not found.');
    }
    const coords =
      includeLocation && s.encryptedLastLocation
        ? this.cipher.decrypt(s.encryptedLastLocation)
        : null;
    return {
      sessionId: s.sessionId,
      userId: s.userId,
      status: s.status,
      startedAt: s.startedAt,
      lastLat: includeLocation && coords ? String(coords.lat) : null,
      lastLng: includeLocation && coords ? String(coords.lng) : null,
      locationRedacted: !includeLocation,
    };
  }

  public async endSessionAsAdmin(
    sessionId: string,
    actorId: string,
    traceparent?: string
  ): Promise<{ sessionId: string; userId: string; status: 'completed'; alreadyEnded: boolean }> {
    const session = await this.repo.findSessionById(sessionId);
    if (!session) {
      throw new NotFoundError('Session not found.');
    }
    if (session.status === 'completed') {
      return { sessionId: session.sessionId, userId: session.userId, status: 'completed', alreadyEnded: true };
    }
    const endedAt = new Date(this.hooks.now ? this.hooks.now() : Date.now()).toISOString();
    session.status = 'completed';
    session.endedShareTokenHash = session.shareTokenHash || null;
    session.endedAt = endedAt;
    session.shareTokenHash = '';
    await this.repo.updateSession(session);
    await this.outbox.enqueue(
      'journey-service',
      KAFKA_TOPICS.JOURNEY_LIFECYCLE,
      'journey.ended',
      'session',
      session.sessionId,
      {
        sessionId: session.sessionId,
        userId: session.userId,
        action: 'ended',
        expectedEndAt: session.expectedEndAt,
        destAddress: session.destAddress,
        occurredAt: endedAt,
        endedByAdminId: actorId,
      },
      `journey:admin-end:${session.sessionId}`,
      traceparent
    );
    return { sessionId: session.sessionId, userId: session.userId, status: 'completed', alreadyEnded: false };
  }

  public async recordPing(
    userId: string,
    sessionId: string,
    idempotencyKey: string,
    input: { lat?: number; lng?: number; accuracy?: number; speed?: number; heading?: number },
    traceparent?: string
  ): Promise<{ accepted?: boolean; deduplicated?: boolean }> {
    const normalizedKey = idempotencyKey.trim();
    if (!normalizedKey) {
      throw new ValidationError('Idempotency key must be a non-empty string.');
    }
    const { lat, lng } = validateCoordinates(input.lat, input.lng, 'Ping');

    const executeSingle = async (
      repo: JourneyRepository,
      outbox: OutboxStore
    ): Promise<{ accepted?: boolean; deduplicated?: boolean }> => {
      const session = repo.findSessionByIdForUpdate
        ? await repo.findSessionByIdForUpdate(sessionId)
        : await repo.findSessionById(sessionId);
      if (!session || session.userId !== userId || session.status !== 'active') {
        throw new NotFoundError('Active session not found.');
      }

      const inserted = await repo.tryRecordPingKey(normalizedKey, sessionId);
      if (!inserted) {
        return { deduplicated: true };
      }

      const nowMs = this.hooks.now ? this.hooks.now() : Date.now();
      const nowIso = new Date(nowMs).toISOString();
      session.encryptedLastLocation = this.cipher.encrypt(lat, lng);
      session.lastPingAt = nowIso;
      session.pingCount += 1;
      await repo.updateSession(session);

      const signal: LocationSignalPayload = {
        sessionId: session.sessionId,
        userId: session.userId,
        clientPlatform: session.clientPlatform,
        lat,
        lng,
        accuracyMeters: input.accuracy ?? null,
        speedMps: input.speed ?? null,
        headingDeg: input.heading ?? null,
        expectedEndAtEpochS: session.expectedEndAt ? Math.floor(Date.parse(session.expectedEndAt) / 1000) : null,
        isSnoozed: Boolean(session.snoozedUntil && session.snoozedUntil > nowMs),
        isAtKnownStop: false,
        capturedAt: nowIso,
      };
      await outbox.enqueue(
        'journey-service',
        KAFKA_TOPICS.LOCATION_SIGNALS,
        'location.ping',
        'session',
        session.sessionId,
        signal,
        normalizedKey,
        traceparent
      );

      return { accepted: true };
    };

    if (this.hooks.db) {
      return this.hooks.db.withTransaction(async (tx) => {
        const txRepo = new PostgresJourneyRepository(tx);
        const txOutbox = new PostgresOutboxStore(tx, { supportsRetryMetadata: true });
        return executeSingle(txRepo, txOutbox);
      });
    }

    return this.withSessionLock(sessionId, () => executeSingle(this.repo, this.outbox));
  }

  public async recordBatchPings(
    userId: string,
    sessionId: string,
    pings: unknown,
    traceparent?: string
  ): Promise<{ accepted: number; deduplicated: number }> {
    if (!Array.isArray(pings)) {
      throw new ValidationError('pings must be an array.');
    }
    if (pings.length > MAX_BATCH_PINGS) {
      throw new ValidationError(
        `Batch ping limit exceeded: maximum ${MAX_BATCH_PINGS} pings per request (received ${pings.length}).`
      );
    }

    // Validate the entire batch upfront so a single invalid ping rejects the whole batch with zero writes
    const validated: Array<{
      lat: number;
      lng: number;
      key: string;
      accuracy: number | null;
      speed: number | null;
      heading: number | null;
    }> = [];
    for (let i = 0; i < pings.length; i += 1) {
      const raw = pings[i];
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new ValidationError(`Ping at index ${i} must be an object.`);
      }
      const p = raw as {
        lat?: unknown;
        lng?: unknown;
        idempotencyKey?: unknown;
        accuracy?: unknown;
        speed?: unknown;
        heading?: unknown;
      };
      const { lat, lng } = validateCoordinates(p.lat, p.lng, `Ping at index ${i}`);
      let key: string;
      if (p.idempotencyKey !== undefined && p.idempotencyKey !== null) {
        if (typeof p.idempotencyKey !== 'string' || !p.idempotencyKey.trim() || p.idempotencyKey.trim().length > 200) {
          throw new ValidationError(`Ping at index ${i} has an invalid idempotencyKey.`);
        }
        key = p.idempotencyKey.trim();
      } else {
        key = crypto.randomUUID();
      }
      validated.push({
        lat,
        lng,
        key,
        accuracy: typeof p.accuracy === 'number' && Number.isFinite(p.accuracy) ? p.accuracy : null,
        speed: typeof p.speed === 'number' && Number.isFinite(p.speed) ? p.speed : null,
        heading: typeof p.heading === 'number' && Number.isFinite(p.heading) ? p.heading : null,
      });
    }

    const executeBatch = async (
      repo: JourneyRepository,
      outbox: OutboxStore,
      rollbackOnError: boolean
    ): Promise<{ accepted: number; deduplicated: number }> => {
      const session = repo.findSessionByIdForUpdate
        ? await repo.findSessionByIdForUpdate(sessionId)
        : await repo.findSessionById(sessionId);
      if (!session || session.userId !== userId || session.status !== 'active') {
        throw new NotFoundError('Active session not found.');
      }

      if (validated.length === 0) {
        return { accepted: 0, deduplicated: 0 };
      }

      const prevSessionSnapshot: TravelSession = { ...session };
      const insertedKeys: string[] = [];
      let accepted = 0;
      let deduplicated = 0;

      try {
        const nowMs = this.hooks.now ? this.hooks.now() : Date.now();
        const nowIso = new Date(nowMs).toISOString();
        const stagedSignals: Array<{ key: string; signal: LocationSignalPayload }> = [];

        for (const ping of validated) {
          const inserted = await repo.tryRecordPingKey(ping.key, sessionId);
          if (!inserted) {
            deduplicated += 1;
            continue;
          }
          insertedKeys.push(ping.key);
          session.encryptedLastLocation = this.cipher.encrypt(ping.lat, ping.lng);
          session.lastPingAt = nowIso;
          session.pingCount += 1;
          accepted += 1;

          stagedSignals.push({
            key: ping.key,
            signal: {
              sessionId: session.sessionId,
              userId: session.userId,
              clientPlatform: session.clientPlatform,
              lat: ping.lat,
              lng: ping.lng,
              accuracyMeters: ping.accuracy,
              speedMps: ping.speed,
              headingDeg: ping.heading,
              expectedEndAtEpochS: session.expectedEndAt
                ? Math.floor(Date.parse(session.expectedEndAt) / 1000)
                : null,
              isSnoozed: Boolean(session.snoozedUntil && session.snoozedUntil > nowMs),
              isAtKnownStop: false,
              capturedAt: nowIso,
            },
          });
        }

        if (accepted > 0) {
          await repo.updateSession(session);
          for (const item of stagedSignals) {
            await outbox.enqueue(
              'journey-service',
              KAFKA_TOPICS.LOCATION_SIGNALS,
              'location.ping',
              'session',
              session.sessionId,
              item.signal,
              item.key,
              traceparent
            );
          }
        }

        return { accepted, deduplicated };
      } catch (err) {
        if (rollbackOnError) {
          if (insertedKeys.length > 0 && repo.deletePingKeys) {
            await repo.deletePingKeys(insertedKeys).catch(() => undefined);
          }
          await repo.updateSession(prevSessionSnapshot).catch(() => undefined);
        }
        throw err;
      }
    };

    if (this.hooks.db) {
      return this.hooks.db.withTransaction(async (tx) => {
        const txRepo = new PostgresJourneyRepository(tx);
        const txOutbox = new PostgresOutboxStore(tx, { supportsRetryMetadata: true });
        return executeBatch(txRepo, txOutbox, false);
      });
    }

    return this.withSessionLock(sessionId, () => executeBatch(this.repo, this.outbox, true));
  }

  public async snoozeSession(
    userId: string,
    sessionId: string,
    durationMinutes: number,
    traceparent?: string
  ) {
    const session = await this.repo.findSessionById(sessionId);
    if (!session || session.userId !== userId || session.status !== 'active') {
      throw new NotFoundError('Active session not found.');
    }
    const mins = Math.min(Math.max(durationMinutes || 15, 5), 120);
    session.snoozedUntil = Date.now() + mins * 60_000;
    await this.repo.updateSession(session);
    await this.outbox.enqueue(
      'journey-service',
      KAFKA_TOPICS.JOURNEY_LIFECYCLE,
      'journey.snoozed',
      'session',
      session.sessionId,
      {
        sessionId: session.sessionId,
        userId: session.userId,
        action: 'snoozed',
        expectedEndAt: session.expectedEndAt,
        destAddress: session.destAddress,
        occurredAt: new Date().toISOString(),
      },
      `journey:snooze:${session.sessionId}:${session.snoozedUntil}`,
      traceparent
    );
    return { snoozedUntil: new Date(session.snoozedUntil).toISOString() };
  }

  public async triggerManualSos(
    userId: string,
    sessionId: string,
    traceparent?: string,
    explicitIdempotencyKey?: string
  ): Promise<ManualSosResult> {
    const session = await this.repo.findSessionById(sessionId);
    if (!session || session.userId !== userId || session.status !== 'active') {
      throw new NotFoundError('Active session not found.');
    }

    const checkDeliveryStatus = async (
      key: string
    ): Promise<{ deliveryStatus: 'dispatched' | 'queued_for_retry'; deliveryError?: string }> => {
      if (!this.hooks.flushOutbox) {
        return {
          deliveryStatus: 'queued_for_retry',
          deliveryError: 'Event broker not configured; SOS persisted durably in outbox.',
        };
      }
      const flush = await this.hooks.flushOutbox();
      const record = this.outbox.getByIdempotencyKey
        ? await this.outbox.getByIdempotencyKey(key)
        : null;
      if (record) {
        if (record.status === 'published') {
          return { deliveryStatus: 'dispatched' };
        }
        return {
          deliveryStatus: 'queued_for_retry',
          deliveryError:
            record.lastError ??
            flush.lastError ??
            'Event broker unavailable; SOS persisted durably in outbox for automatic retry.',
        };
      }
      if (flush.published > 0 && flush.failed === 0) {
        return { deliveryStatus: 'dispatched' };
      }
      return {
        deliveryStatus: 'queued_for_retry',
        deliveryError:
          flush.lastError ?? 'Event broker unavailable; SOS persisted durably in outbox for automatic retry.',
      };
    };

    const normalizedKey = explicitIdempotencyKey?.trim();
    if (normalizedKey) {
      const existingAlertId = await this.repo.findSosAlertIdByKey(normalizedKey);
      if (existingAlertId) {
        const delivery = await checkDeliveryStatus(normalizedKey);
        return {
          alertId: existingAlertId,
          idempotencyKey: normalizedKey,
          deduplicated: true,
          ...delivery,
        };
      }
    }

    const candidateAlertId = crypto.randomUUID();
    const idempotencyKey = normalizedKey || `sos:${session.sessionId}:${candidateAlertId}`;
    const coords = session.encryptedLastLocation ? this.cipher.decrypt(session.encryptedLastLocation) : null;

    const persistSos = async (
      repo: JourneyRepository,
      outbox: OutboxStore
    ): Promise<{ alertId: string; deduplicated: boolean }> => {
      const keyResult = await repo.recordSosKey(idempotencyKey, session.sessionId, candidateAlertId);
      if (!keyResult.inserted) {
        return { alertId: keyResult.alertId, deduplicated: true };
      }

      session.hasAlert = true;
      await repo.updateSession(session);
      await outbox.enqueue(
        'journey-service',
        KAFKA_TOPICS.ANOMALY_CREATED,
        'anomaly.created',
        'session',
        session.sessionId,
        {
          anomalyId: keyResult.alertId,
          sessionId: session.sessionId,
          userId: session.userId,
          alertType: 'manual_sos',
          severity: 'critical',
          severityScore: 100,
          lastLat: coords?.lat ?? null,
          lastLng: coords?.lng ?? null,
        },
        idempotencyKey,
        traceparent
      );
      return { alertId: keyResult.alertId, deduplicated: false };
    };

    const persisted = this.hooks.db
      ? await this.hooks.db.withTransaction(async (tx) => {
          const txRepo = new PostgresJourneyRepository(tx);
          const txOutbox = new PostgresOutboxStore(tx, { supportsRetryMetadata: true });
          return persistSos(txRepo, txOutbox);
        })
      : await persistSos(this.repo, this.outbox);

    const delivery = await checkDeliveryStatus(idempotencyKey);
    return {
      alertId: persisted.alertId,
      idempotencyKey,
      deduplicated: persisted.deduplicated,
      ...delivery,
    };
  }

  public async endSession(userId: string, sessionId: string, traceparent?: string) {
    const session = await this.repo.findSessionById(sessionId);
    if (!session || session.userId !== userId) {
      throw new NotFoundError('Session not found.');
    }
    const endedAt = new Date(this.hooks.now ? this.hooks.now() : Date.now()).toISOString();
    session.status = 'completed';
    session.endedShareTokenHash = session.shareTokenHash || null;
    session.endedAt = endedAt;
    session.shareTokenHash = '';
    await this.repo.updateSession(session);
    await this.outbox.enqueue(
      'journey-service',
      KAFKA_TOPICS.JOURNEY_LIFECYCLE,
      'journey.ended',
      'session',
      session.sessionId,
      {
        sessionId: session.sessionId,
        userId: session.userId,
        action: 'ended',
        expectedEndAt: session.expectedEndAt,
        destAddress: session.destAddress,
        occurredAt: endedAt,
      },
      `journey:end:${session.sessionId}`,
      traceparent
    );
  }

  public async rotateTrackingToken(userId: string, sessionId: string) {
    const session = await this.repo.findSessionById(sessionId);
    if (!session || session.userId !== userId || session.status !== 'active') {
      throw new NotFoundError('Active session not found.');
    }
    const shareToken = crypto.randomBytes(32).toString('hex');
    session.shareTokenHash = hashShareToken(shareToken);
    await this.repo.updateSession(session);
    return { shareToken };
  }

  public async listCheckins(userId: string): Promise<Checkin[]> {
    return this.repo.listCheckinsByUser(userId);
  }

  public async createCheckin(
    userId: string,
    input: {
      deadline?: string;
      message?: string | null;
      contactIds?: string[];
      reminderLeadSeconds?: number;
    },
    traceparent?: string
  ): Promise<Checkin> {
    if (typeof input.deadline !== 'string' || !input.deadline.trim()) {
      throw new ValidationError('A valid future deadline timestamp is required.');
    }

    const deadlineMs = Date.parse(input.deadline.trim());
    if (!Number.isFinite(deadlineMs)) {
      throw new ValidationError('Invalid deadline timestamp; expected an ISO-8601 date string.');
    }

    const nowMs = this.hooks.now ? this.hooks.now() : Date.now();
    if (deadlineMs <= nowMs) {
      throw new ValidationError('Check-in deadline must be in the future.');
    }
    if (deadlineMs - nowMs > MAX_CHECKIN_HORIZON_MS) {
      throw new ValidationError('Check-in deadline cannot be more than 90 days in the future.');
    }

    if (!Array.isArray(input.contactIds) || input.contactIds.length === 0) {
      throw new ValidationError('At least one trusted contact is required.');
    }

    const orderedContactIds: string[] = [];
    const seen = new Set<string>();
    for (const rawId of input.contactIds) {
      if (typeof rawId !== 'string' || !rawId.trim()) {
        throw new ValidationError('Each contactId must be a non-empty string.');
      }
      const trimmed = rawId.trim();
      if (!seen.has(trimmed)) {
        seen.add(trimmed);
        orderedContactIds.push(trimmed);
      }
    }

    if (!this.hooks.contactVerifier) {
      throw new ForbiddenError('Trusted contact ownership verification is unavailable.');
    }

    const ownedContactIds = await this.hooks.contactVerifier.listOwnedContactIds(userId, traceparent);
    const unauthorizedIds = orderedContactIds.filter((id) => !ownedContactIds.has(id));
    if (unauthorizedIds.length > 0) {
      throw new ForbiddenError('One or more selected contacts do not belong to your account.');
    }

    const leadToDeadlineMs = deadlineMs - nowMs;
    let reminderAt: string | null = null;
    if (input.reminderLeadSeconds !== undefined) {
      if (
        typeof input.reminderLeadSeconds !== 'number' ||
        !Number.isFinite(input.reminderLeadSeconds) ||
        !Number.isInteger(input.reminderLeadSeconds) ||
        input.reminderLeadSeconds < 0
      ) {
        throw new ValidationError('reminderLeadSeconds must be a non-negative integer.');
      }
      if (input.reminderLeadSeconds > 0) {
        const leadMs = input.reminderLeadSeconds * 1000;
        if (leadMs >= leadToDeadlineMs) {
          throw new ValidationError('reminderLeadSeconds must be less than the time remaining until the deadline.');
        }
        reminderAt = new Date(deadlineMs - leadMs).toISOString();
      }
    } else {
      const defaultLeadSec = Math.max(0, this.hooks.defaultReminderLeadSeconds ?? 900);
      if (defaultLeadSec > 0 && leadToDeadlineMs >= 2_000) {
        const effectiveLeadMs = Math.min(defaultLeadSec * 1000, Math.floor(leadToDeadlineMs / 2));
        if (effectiveLeadMs > 0) {
          reminderAt = new Date(deadlineMs - effectiveLeadMs).toISOString();
        }
      }
    }

    const nowIso = new Date(nowMs).toISOString();
    const record: Checkin = {
      id: crypto.randomUUID(),
      userId,
      deadline: new Date(deadlineMs).toISOString(),
      message: typeof input.message === 'string' && input.message.trim() ? input.message.trim() : null,
      contactIds: orderedContactIds,
      status: 'pending',
      reminderAt,
      remindedAt: null,
      missedAt: null,
      escalatedAlertId: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    return this.repo.createCheckin(record);
  }

  public async updateCheckin(userId: string, checkinId: string, action: 'confirm' | 'cancel'): Promise<Checkin> {
    const nowIso = new Date(this.hooks.now ? this.hooks.now() : Date.now()).toISOString();
    const targetStatus = action === 'confirm' ? 'confirmed' : 'cancelled';
    const updated = await this.repo.updateCheckinStatus(userId, checkinId, targetStatus, nowIso);
    if (updated) return updated;

    const existing = await this.repo.findCheckinById(checkinId);
    if (!existing || existing.userId !== userId) {
      throw new NotFoundError('Check-in not found.');
    }
    if (existing.status === targetStatus) {
      return existing;
    }
    throw new ConflictError(`Cannot ${action} a check-in with status "${existing.status}".`);
  }
}
