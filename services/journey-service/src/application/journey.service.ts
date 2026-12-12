import crypto from 'node:crypto';
import {
  KAFKA_TOPICS,
  NotFoundError,
  ValidationError,
  type JourneyLifecyclePayload,
  type LocationSignalPayload,
  type OutboxStore,
} from '@saferoam/contracts';
import {
  CoordinateCipher,
  hashShareToken,
  type Checkin,
  type JourneyRepository,
  type TravelSession,
} from '../domain/models.js';

export class JourneyApplicationService {
  constructor(
    private readonly repo: JourneyRepository,
    private readonly outbox: OutboxStore,
    private readonly cipher: CoordinateCipher
  ) {}

  public async getPublicTrackingView(rawShareToken: string) {
    const session = await this.repo.findActiveSessionByShareTokenHash(hashShareToken(rawShareToken));
    if (!session) throw new NotFoundError('Tracking link expired or invalid.');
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
        snoozed: Boolean(s.snoozedUntil && s.snoozedUntil > Date.now()),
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
    const sessionId = crypto.randomUUID();
    const shareToken = crypto.randomBytes(32).toString('hex');
    const startedAt = new Date().toISOString();
    const durationS = typeof input.expectedDurationS === 'number' && input.expectedDurationS > 0 ? input.expectedDurationS : 1800;
    const expectedEndAt = new Date(Date.now() + durationS * 1000).toISOString();
    const hasOrigin = typeof input.originLat === 'number' && typeof input.originLng === 'number';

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

    await this.repo.createSession(session);
    const lifecycle: JourneyLifecyclePayload = {
      sessionId,
      userId,
      action: 'started',
      expectedEndAt,
      destAddress: session.destAddress,
      occurredAt: startedAt,
    };
    await this.outbox.enqueue(
      'journey-service',
      KAFKA_TOPICS.JOURNEY_LIFECYCLE,
      'journey.started',
      'session',
      sessionId,
      lifecycle,
      `journey:start:${sessionId}`,
      traceparent
    );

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

  public async getSessionHistory(userId: string) {
    return this.repo.listCompletedSessionsByUser(userId);
  }

  public async recordPing(
    userId: string,
    sessionId: string,
    idempotencyKey: string,
    input: { lat?: number; lng?: number; accuracy?: number; speed?: number; heading?: number },
    traceparent?: string
  ): Promise<{ accepted?: boolean; deduplicated?: boolean }> {
    const session = await this.repo.findSessionById(sessionId);
    if (!session || session.userId !== userId || session.status !== 'active') {
      throw new NotFoundError('Active session not found.');
    }

    if (await this.repo.hasProcessedPingKey(idempotencyKey)) {
      return { deduplicated: true };
    }

    if (typeof input.lat !== 'number' || typeof input.lng !== 'number') {
      throw new ValidationError('Numeric lat and lng coordinates are required.');
    }

    await this.repo.recordPingKey(idempotencyKey, sessionId);
    const nowIso = new Date().toISOString();
    session.encryptedLastLocation = this.cipher.encrypt(input.lat, input.lng);
    session.lastPingAt = nowIso;
    session.pingCount += 1;
    await this.repo.updateSession(session);

    const signal: LocationSignalPayload = {
      sessionId: session.sessionId,
      userId: session.userId,
      clientPlatform: session.clientPlatform,
      lat: input.lat,
      lng: input.lng,
      accuracyMeters: input.accuracy ?? null,
      speedMps: input.speed ?? null,
      headingDeg: input.heading ?? null,
      expectedEndAtEpochS: session.expectedEndAt ? Math.floor(Date.parse(session.expectedEndAt) / 1000) : null,
      isSnoozed: Boolean(session.snoozedUntil && session.snoozedUntil > Date.now()),
      isAtKnownStop: false,
      capturedAt: nowIso,
    };
    await this.outbox.enqueue(
      'journey-service',
      KAFKA_TOPICS.LOCATION_SIGNALS,
      'location.ping',
      'session',
      session.sessionId,
      signal,
      idempotencyKey,
      traceparent
    );

    return { accepted: true };
  }

  public async recordBatchPings(
    userId: string,
    sessionId: string,
    pings: Array<{ lat?: number; lng?: number; idempotencyKey?: string; accuracy?: number; speed?: number; heading?: number }>,
    traceparent?: string
  ): Promise<{ accepted: number; deduplicated: number }> {
    let accepted = 0;
    let deduplicated = 0;
    for (const ping of pings) {
      const key = ping.idempotencyKey || crypto.randomUUID();
      const result = await this.recordPing(userId, sessionId, key, ping, traceparent);
      if (result.deduplicated) deduplicated += 1;
      else accepted += 1;
    }
    return { accepted, deduplicated };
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

  public async triggerManualSos(userId: string, sessionId: string, traceparent?: string) {
    const session = await this.repo.findSessionById(sessionId);
    if (!session || session.userId !== userId || session.status !== 'active') {
      throw new NotFoundError('Active session not found.');
    }
    session.hasAlert = true;
    await this.repo.updateSession(session);
    const coords = session.encryptedLastLocation ? this.cipher.decrypt(session.encryptedLastLocation) : null;
    const alertId = crypto.randomUUID();
    await this.outbox.enqueue(
      'journey-service',
      KAFKA_TOPICS.ANOMALY_CREATED,
      'anomaly.created',
      'session',
      session.sessionId,
      {
        anomalyId: alertId,
        sessionId: session.sessionId,
        userId: session.userId,
        alertType: 'manual_sos',
        severity: 'critical',
        severityScore: 100,
        lastLat: coords?.lat ?? null,
        lastLng: coords?.lng ?? null,
      },
      `sos:${session.sessionId}:${alertId}`,
      traceparent
    );
    return { alertId };
  }

  public async endSession(userId: string, sessionId: string, traceparent?: string) {
    const session = await this.repo.findSessionById(sessionId);
    if (!session || session.userId !== userId) {
      throw new NotFoundError('Session not found.');
    }
    session.status = 'completed';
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
        occurredAt: new Date().toISOString(),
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
    input: { deadline?: string; message?: string | null; contactIds?: string[] }
  ): Promise<Checkin> {
    if (!input.deadline || !Array.isArray(input.contactIds) || input.contactIds.length === 0) {
      throw new ValidationError('Deadline and at least one trusted contact are required.');
    }
    const record: Checkin = {
      id: crypto.randomUUID(),
      userId,
      deadline: input.deadline,
      message: input.message ?? null,
      contactIds: input.contactIds.map(String),
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    return this.repo.createCheckin(record);
  }

  public async updateCheckin(userId: string, checkinId: string, action: 'confirm' | 'cancel'): Promise<Checkin> {
    const updated = await this.repo.updateCheckinStatus(
      userId,
      checkinId,
      action === 'confirm' ? 'confirmed' : 'cancelled'
    );
    if (!updated) throw new NotFoundError('Check-in not found.');
    return updated;
  }
}
