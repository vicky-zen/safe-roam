/**
 * src/controllers/sessions.controller.ts
 *
 * Fully typed session lifecycle handlers.
 * Zero dynamic req.body['x'] / req.params['id'] access.
 *
 * All req.params are typed via SessionIdParams | EmptyParams.
 * All req.body shapes imported from @saferoam/shared.
 *
 * Session state machine:
 *   start()   → active
 *   ping()    → updates lastPingAt (no status change)
 *   end()     → completed
 *   sos()     → sos  + Alert(manual_sos)
 *   checkin() → resolves pending alerts, reverts sos→active
 */

import crypto from 'crypto';
import type { Response, NextFunction } from 'express';
import type { TypedRequest } from '../types/common/index.js';
import { makeHttpError, requireUserId, parsePagination } from '../types/common/index.js';

import type {
  StartSessionRequest,
  StartSessionResponse,
  PingRequest,
  PingResponse,
  SosRequest,
  SosResponse,
  EndSessionResponse,
  SessionCheckinResponse,
  SessionIdParams,
  SuccessResponse,
  EmptyParams,
  EmptyQuery,
  SessionListQuery,
  SessionListItem,
  SessionDetailResponse,
  ActiveSessionSummary,
  ActiveEmergencyResponse,
  SnoozeRequest,
  SnoozeResponse,
  TrackingTokenParams,
  TrackingPageResponse,
  TrackingAcknowledgeRequest,
  TrackingAcknowledgeResponse,
  TrackingStatusResponse,
  TrackingGrant,
  BatchedPingRequest,
  BatchedPingResponse,
} from '@saferoam/shared';
import type { TransportMode } from '@saferoam/shared';

import { AppDataSource }  from '../config/data-source.js';
import { Route }          from '../entities/Route.js';
import { TravelSession }  from '../entities/TravelSession.js';
import { LocationPing }   from '../entities/LocationPing.js';
import { Alert }          from '../entities/Alert.js';
import { EscalationLog }  from '../entities/EscalationLog.js';
import { TrustedContact } from '../entities/TrustedContact.js';
import { startSessionSchema, pingSchema, batchedPingSchema, sosSchema, snoozeSchema } from '../validators/sessions.validator.js';
import type { TransportMode as EntityTransportMode } from '../entities/Route.js';
import { createTrackingCustomToken, deleteRtdbLocation, writeRtdbLocation } from '../services/firebase.service.js';
import { UserKnownStop } from '../entities/UserKnownStop.js';
import { evaluatePingWithJava } from '../services/anomaly-client.service.js';
import { getDistanceKm } from '../utils/travel.js';
import { persistDeliveryAttempts } from '../services/alert-queue.service.js';
import { queueAlertDeliveryScan } from '../jobs/queues.js';
import { hashOpaqueToken } from '../utils/tokens.js';
import { ContactResponseGrant } from '../entities/ContactResponseGrant.js';
import { AlertQueue } from '../entities/AlertQueue.js';
import { startAlertEscalation } from '../services/escalation.service.js';
import {
  decryptPingTelemetry,
  decryptRouteTelemetry,
  encryptPingTelemetry,
  encryptRouteTelemetry,
} from '../services/location-encryption.service.js';

// ── Helper ─────────────────────────────────────────────────────

async function requireOwnedSession(sessionId: string, userId: string): Promise<TravelSession> {
  const session = await AppDataSource
    .getRepository(TravelSession)
    .findOne({ where: { id: sessionId, userId } });
  if (!session) throw makeHttpError(404, 'Session not found or does not belong to you.');
  return session;
}

// ══════════════════════════════════════════════════════════════
// POST /api/sessions/start
// ══════════════════════════════════════════════════════════════

export async function startSession(
  req: TypedRequest<EmptyParams, SuccessResponse<StartSessionResponse>, StartSessionRequest, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { error, value } = startSessionSchema.validate(req.body, { abortEarly: false });
    if (error) { next(error); return; }

    const userId = requireUserId(req);

    const routeRepo   = AppDataSource.getRepository(Route);
    const sessionRepo = AppDataSource.getRepository(TravelSession);

    // Guard: Check if an active session already exists (status = 'active' or 'sos')
    const activeSession = await sessionRepo.findOne({
      where: [
        { userId, status: 'active' },
        { userId, status: 'sos' },
      ],
    });
    if (activeSession) {
      next(makeHttpError(409, 'An active travel session already exists for this user. Please end it first.'));
      return;
    }

    // Destructure from typed body
    const {
      originLat,
      originLng,
      originAddress,
      destLat,
      destLng,
      destAddress,
      transportMode = 'car',
      expectedDurationS,
      distanceMeters,
      routePolyline,
      metadata,
    } = value as StartSessionRequest;

    // ── 1. Persist Route ───────────────────────────────────────
    const savedRoute = await routeRepo.save(routeRepo.create({
      userId,
      originLat:         null,
      originLng:         null,
      originAddress:     null,
      destLat:           null,
      destLng:           null,
      destAddress:       null,
      transportMode:     transportMode     as EntityTransportMode,
      expectedDurationS: expectedDurationS ?? null,
      distanceMeters:    distanceMeters    ?? null,
      routePolyline:     null,
      encryptedEndpoints: encryptRouteTelemetry({
        originLat, originLng, originAddress: originAddress ?? null,
        destLat, destLng, destAddress: destAddress ?? null,
        routePolyline: routePolyline ?? null,
      }),
    }));

    // ── 2. Generate shareToken: 32 bytes → 64-char hex ─────────
    const shareToken = crypto.randomBytes(32).toString('hex');

    // ── 3. Compute expectedEndAt ───────────────────────────────
    const expectedEndAt = expectedDurationS
      ? new Date(Date.now() + expectedDurationS * 1_000)
      : null;

    // ── 4. Persist TravelSession ───────────────────────────────
    const savedSession = await sessionRepo.save(sessionRepo.create({
      userId,
      routeId:      (savedRoute as Route).id,
      status:       'active',
      shareToken: null,
      shareTokenHash: hashOpaqueToken(shareToken),
      transportMode: transportMode as EntityTransportMode,
      expectedEndAt,
      originLat:    null,
      originLng:    null,
      metadata:     metadata ?? null,
    }));

    const body: SuccessResponse<StartSessionResponse> = {
      success: true,
      status: 201,
      data: {
        sessionId:     savedSession.id,
        routeId:       (savedRoute as Route).id,
        status:        savedSession.status,
        shareToken,
        startedAt:     savedSession.startedAt.toISOString(),
        expectedEndAt: savedSession.expectedEndAt?.toISOString() ?? null,
        transportMode: savedSession.transportMode as TransportMode,
      },
    };
    res.status(201).json(body);
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// POST /api/sessions/:id/ping
// ══════════════════════════════════════════════════════════════

async function persistSessionPing(
  session: TravelSession,
  userId: string,
  input: PingRequest,
  idempotencyKey: string | null,
  capturedAt = new Date(),
): Promise<PingResponse> {
  const pingRepo = AppDataSource.getRepository(LocationPing);
  if (idempotencyKey) {
    const existing = await pingRepo.findOne({ where: { idempotencyKey } });
    if (existing) {
      if (existing.sessionId !== session.id) throw makeHttpError(409, 'Ping idempotency key is already assigned.');
      const telemetry = decryptPingTelemetry(existing);
      return { pingId: existing.id, sessionId: session.id, lat: String(telemetry.lat), lng: String(telemetry.lng), pingedAt: existing.pingedAt.toISOString() };
    }
  }

  const { lat, lng, speed, accuracy, heading, metadata } = input;
  const previousPing = await pingRepo.findOne({ where: { sessionId: session.id }, order: { pingedAt: 'DESC' } });
  const previousTelemetry = previousPing ? decryptPingTelemetry(previousPing) : null;
  const now = new Date();
  const pingedAt = capturedAt > new Date(now.getTime() + 5 * 60_000) || capturedAt < new Date(session.startedAt.getTime() - 5 * 60_000)
    ? now
    : capturedAt;
  let savedPing: LocationPing;
  try {
    savedPing = await pingRepo.save(pingRepo.create({
      sessionId: session.id,
      lat: null, lng: null, speed: null, accuracy: null, heading: null, metadata: null,
      encryptedLocation: encryptPingTelemetry({ lat, lng, speed: speed ?? null, accuracy: accuracy ?? null, heading: heading ?? null, metadata: metadata ?? null }),
      idempotencyKey,
      pingedAt,
    }));
  } catch (error) {
    const code = (error as { driverError?: { code?: string } }).driverError?.code;
    if (idempotencyKey && code === '23505') {
      const raced = await pingRepo.findOne({ where: { idempotencyKey } });
      if (raced?.sessionId === session.id) {
        const telemetry = decryptPingTelemetry(raced);
        return { pingId: raced.id, sessionId: session.id, lat: String(telemetry.lat), lng: String(telemetry.lng), pingedAt: raced.pingedAt.toISOString() };
      }
    }
    throw error;
  }
  await AppDataSource.getRepository(TravelSession).update({ id: session.id }, { lastPingAt: pingedAt });

  void writeRtdbLocation(session.id, {
    lat: String(lat), lng: String(lng), speed: speed == null ? null : String(speed),
    accuracy: accuracy == null ? null : String(accuracy), heading: heading == null ? null : String(heading),
    pingedAt: savedPing.pingedAt.toISOString(),
  });

  const [route, knownStops] = await Promise.all([
    session.routeId ? AppDataSource.getRepository(Route).findOneBy({ id: session.routeId }) : Promise.resolve(null),
    AppDataSource.getRepository(UserKnownStop).find({ where: { userId, isSuppressed: true } }),
  ]);
  const routeTelemetry = route ? decryptRouteTelemetry(route) : null;
  const atKnownStop = knownStops.some((stop) => getDistanceKm(lat, lng, Number(stop.lat), Number(stop.lng)) * 1_000 <= stop.radiusMeters);
  const clientPlatform = session.metadata?.['clientPlatform'];
  void evaluatePingWithJava({
    id: String(savedPing.id), sessionId: session.id, userId, lat, lng,
    accuracy: accuracy ?? null, heading: heading ?? null, speed: speed ?? null,
    timestamp: Math.floor(savedPing.pingedAt.getTime() / 1_000),
    sessionContext: {
      sessionId: session.id, userId,
      expectedRoute: routeTelemetry ? [[routeTelemetry.originLat, routeTelemetry.originLng], [routeTelemetry.destLat, routeTelemetry.destLng]] : [],
      knownStops: knownStops.map((stop) => [Number(stop.lat), Number(stop.lng)]),
      consecutiveOffRouteCount: Number(session.metadata?.['consecutiveOffRouteCount'] ?? 0),
      expectedEndAt: session.expectedEndAt ? Math.floor(session.expectedEndAt.getTime() / 1_000) : null,
      lastPingAt: session.lastPingAt ? Math.floor(session.lastPingAt.getTime() / 1_000) : null,
      lastPing: previousPing && previousTelemetry ? { id: String(previousPing.id), sessionId: session.id, userId, lat: previousTelemetry.lat, lng: previousTelemetry.lng, accuracy: previousTelemetry.accuracy, heading: previousTelemetry.heading, speed: previousTelemetry.speed, timestamp: Math.floor(previousPing.pingedAt.getTime() / 1_000) } : null,
      stationarySince: typeof session.metadata?.['stationarySince'] === 'number' ? session.metadata['stationarySince'] : null,
      isSnoozed: !!session.snoozedUntil && session.snoozedUntil > now,
      atKnownStop,
      clientPlatform: clientPlatform === 'ios_pwa' || clientPlatform === 'android' ? clientPlatform : 'web',
    },
  });
  session.lastPingAt = pingedAt;
  return { pingId: savedPing.id, sessionId: session.id, lat: String(lat), lng: String(lng), pingedAt: savedPing.pingedAt.toISOString() };
}

export async function pingSession(
  req: TypedRequest<SessionIdParams, SuccessResponse<PingResponse>, PingRequest, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { error, value } = pingSchema.validate(req.body, { abortEarly: false });
    if (error) { next(error); return; }

    const userId     = requireUserId(req);
    const { id }     = req.params;   // ← typed SessionIdParams
    const session = await requireOwnedSession(id, userId);
    if (session.status !== 'active') {
      next(makeHttpError(409, `Cannot ping a session with status '${session.status}'.`));
      return;
    }

    const idempotencyKey = req.get('x-idempotency-key') ?? null;
    if (idempotencyKey && (idempotencyKey.length < 8 || idempotencyKey.length > 200)) {
      next(makeHttpError(422, 'x-idempotency-key must contain 8 to 200 characters.'));
      return;
    }
    const saved = await persistSessionPing(session, userId, value as PingRequest, idempotencyKey);
    const body: SuccessResponse<PingResponse> = {
      success: true,
      status: 201,
      data: saved,
    };
    res.status(201).json(body);
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// POST /api/sessions/:id/end
// ══════════════════════════════════════════════════════════════

export async function endSession(
  req: TypedRequest<SessionIdParams, SuccessResponse<EndSessionResponse>, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);
    const { id } = req.params;

    const session = await requireOwnedSession(id, userId);

    if (session.status === 'completed') {
      res.json({
        success: true,
      status: 200,
        message: 'Session already completed.',
        data: { sessionId: id, status: 'completed', endedAt: session.endedAt?.toISOString() ?? '' },
      } satisfies SuccessResponse<EndSessionResponse & { sessionId: string }>);
      return;
    }

    if (session.status === 'sos') {
      next(makeHttpError(409, 'Cannot end a session in SOS state. Use /checkin to resolve first.'));
      return;
    }

    const now = new Date();
    await AppDataSource.transaction(async (manager) => {
      const claimed = await manager.getRepository(TravelSession).createQueryBuilder().update()
        .set({ status: 'completed', endedAt: now, shareTokenHash: null, knownStopLearned: true })
        .where('id = :id AND userId = :userId AND status = :status AND knownStopLearned = false', { id, userId, status: 'active' })
        .execute();
      if ((claimed.affected ?? 0) === 0) return;

      const lastPing = await manager.getRepository(LocationPing).findOne({
        where: { sessionId: id }, order: { pingedAt: 'DESC' },
      });
      if (lastPing) {
        const endpoint = decryptPingTelemetry(lastPing);
        const stops = await manager.getRepository(UserKnownStop).find({ where: { userId } });
        const nearby = stops
          .map((stop) => ({ stop, metres: getDistanceKm(endpoint.lat, endpoint.lng, Number(stop.lat), Number(stop.lng)) * 1_000 }))
          .filter(({ metres }) => metres <= 50)
          .sort((a, b) => a.metres - b.metres)[0]?.stop;
        if (nearby) {
          await manager.getRepository(UserKnownStop).createQueryBuilder().update()
            .set({
              visitCount: () => '"visitCount" + 1',
              lastVisited: now,
              isSuppressed: () => 'CASE WHEN "visitCount" + 1 >= 3 THEN true ELSE "isSuppressed" END',
            })
            .where('id = :stopId', { stopId: nearby.id }).execute();
        } else {
          await manager.getRepository(UserKnownStop).save(manager.getRepository(UserKnownStop).create({
            userId, lat: String(endpoint.lat), lng: String(endpoint.lng), radiusMeters: 50,
            label: null, visitCount: 1, lastVisited: now, isSuppressed: false,
          }));
        }
      }
      await manager.getRepository(ContactResponseGrant).update({ sessionId: id }, { revokedAt: now });
    });
    await deleteRtdbLocation(id);

    const body: SuccessResponse<EndSessionResponse> = {
      success: true,
      status: 200,
      data: { sessionId: id, status: 'completed', endedAt: now.toISOString() },
    };
    res.json(body);
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// POST /api/sessions/:id/sos
// ══════════════════════════════════════════════════════════════

export async function sosSession(
  req: TypedRequest<SessionIdParams, SuccessResponse<SosResponse>, SosRequest, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { error, value } = sosSchema.validate(req.body, { abortEarly: false });
    if (error) { next(error); return; }

    const userId    = requireUserId(req);
    const { id }    = req.params;
    const { message: sosMessage } = value as SosRequest;

    const session = await requireOwnedSession(id, userId);
    const sessionRepo = AppDataSource.getRepository(TravelSession);
    const alertRepo   = AppDataSource.getRepository(Alert);
    const now = new Date();
    const sosIdempotencyKey = req.get('x-idempotency-key') ?? `${id}:manual_sos:${Math.floor(now.getTime() / 60_000)}`;
    if (sosIdempotencyKey.length < 8 || sosIdempotencyKey.length > 200) {
      next(makeHttpError(422, 'x-idempotency-key must contain 8 to 200 characters.'));
      return;
    }
    const existingAlert = await alertRepo.findOneBy({ idempotencyKey: sosIdempotencyKey });
    if (existingAlert) {
      res.json({ success: true, status: 200, data: { alertId: existingAlert.id, sessionId: id, status: 'sos', triggeredAt: existingAlert.anomalyTriggeredAt.toISOString() } });
      return;
    }
    if (session.status !== 'active') {
      next(makeHttpError(409, `Cannot trigger SOS on a session with status '${session.status}'.`));
      return;
    }
    await sessionRepo.update(
      { id },
      { status: 'sos', sosTriggered: true, sosMessage: sosMessage ?? null, sosTriggeredAt: now, escalationLevel: 1 }
    );

    const savedAlert = await alertRepo.save(alertRepo.create({
      sessionId:           id,
      userId,
      alertType:           'manual_sos',
      severity:            'critical',
      severityScore:       100,
      status:              'pending',
      sosMessage:          sosMessage ?? null,
      anomalyTriggeredAt:  now,
      escalationStartedAt: now,
      idempotencyKey:      sosIdempotencyKey,
    }));

    const contacts = await AppDataSource.getRepository(TrustedContact)
      .createQueryBuilder('contact').addSelect('contact.fcmToken')
      .where('contact.userId = :userId', { userId }).andWhere('contact.deletedAt IS NULL').getMany();
    await startAlertEscalation(AppDataSource.manager, savedAlert, contacts, 'SafeRoam SOS: the traveller requested immediate help. Contact them now.', { notifyAllImmediately: true, criticalChannels: true });
    await queueAlertDeliveryScan();

    const body: SuccessResponse<SosResponse> = {
      success: true,
      status: 201,
      message: 'SOS triggered. Emergency contacts are being notified.',
      data: {
        alertId:     savedAlert.id,
        sessionId:   id,
        status:      'sos',
        triggeredAt: now.toISOString(),
      },
    };
    res.status(201).json(body);
  } catch (err) { next(err); }
}
// ══════════════════════════════════════════════════════════════
// POST /api/sessions/:id/checkin
// ══════════════════════════════════════════════════════════════
export async function checkinSession(
  req: TypedRequest<SessionIdParams, SuccessResponse<SessionCheckinResponse>, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);
    const { id } = req.params;

    const session = await requireOwnedSession(id, userId);

    const sessionRepo = AppDataSource.getRepository(TravelSession);
    const alertRepo   = AppDataSource.getRepository(Alert);

    // Resolve all pending/escalating alerts for this session
    const resolutionNote = 'User confirmed safe via check-in.';
    const resolvedAt     = new Date();
    const activeAlerts = await alertRepo.find({ where: [{ sessionId: id, status: 'pending' }, { sessionId: id, status: 'escalating' }] });
    const alertIds = activeAlerts.map((alert) => alert.id);
    if (alertIds.length) {
      await AppDataSource.transaction(async (manager) => {
        await manager.getRepository(Alert).createQueryBuilder().update()
          .set({ status: 'false_positive', escalationState: 'cancelled', nextEscalationAt: null, resolvedAt, resolutionNote })
          .where('id IN (:...alertIds)', { alertIds }).execute();
        await manager.getRepository(AlertQueue).createQueryBuilder().update()
          .set({ status: 'cancelled', lockedAt: null, lockedBy: null })
          .where('alertId IN (:...alertIds)', { alertIds })
          .andWhere('status IN (:...states)', { states: ['pending', 'retrying', 'processing'] }).execute();
        await manager.getRepository(ContactResponseGrant).createQueryBuilder().update()
          .set({ revokedAt: resolvedAt }).where('alertId IN (:...alertIds)', { alertIds }).execute();
      });
    }

    const newStatus = session.status === 'sos' ? 'active' : session.status;
    await sessionRepo.update({ id }, { escalationLevel: 0, snoozedUntil: null, status: newStatus });

    const body: SuccessResponse<SessionCheckinResponse> = {
      success: true,
      status: 200,
      message: 'Check-in confirmed. Alerts resolved. Stay safe!',
      data:    { sessionId: id, status: newStatus },
    };
    res.json(body);
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// GET /api/sessions/active
// ══════════════════════════════════════════════════════════════
export async function getActiveSession(
  req: TypedRequest<EmptyParams, SuccessResponse<ActiveSessionSummary | null>, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);
    const session = await AppDataSource.getRepository(TravelSession).findOne({
      where: [
        { userId, status: 'active' },
        { userId, status: 'sos' },
      ],
      relations: ['route'],
    });

    if (!session) {
      res.json({ success: true,
      status: 200, data: null });
      return;
    }
    const routeTelemetry = session.route ? decryptRouteTelemetry(session.route) : null;

    res.json({
      success: true,
      status: 200,
      data: {
        sessionId: session.id,
        status: session.status,
        transportMode: session.transportMode as TransportMode,
        shareToken: null,
        startedAt: session.startedAt.toISOString(),
        expectedEndAt: session.expectedEndAt?.toISOString() ?? null,
        lastPingAt: session.lastPingAt?.toISOString() ?? null,
        escalationLevel: session.escalationLevel,
        destAddress: routeTelemetry?.destAddress ?? null,
      },
    });
  } catch (err) { next(err); }
}

// Re-issue a tracking token for an owned active journey. The raw token is
// returned once; only its hash is retained, invalidating any previous link.
export async function createSessionTrackingToken(
  req: TypedRequest<SessionIdParams, SuccessResponse<{ shareToken: string }>, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);
    const session = await requireOwnedSession(req.params.id, userId);
    if (session.status !== 'active' && session.status !== 'sos') {
      next(makeHttpError(409, 'Tracking links are available only for an active journey.'));
      return;
    }

    const shareToken = crypto.randomBytes(32).toString('hex');
    session.shareToken = null;
    session.shareTokenHash = hashOpaqueToken(shareToken);
    await AppDataSource.getRepository(TravelSession).save(session);

    res.json({ success: true, status: 200, data: { shareToken } });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// GET /api/sessions/active/emergency
// ══════════════════════════════════════════════════════════════
export async function getActiveEmergency(
  req: TypedRequest<EmptyParams, SuccessResponse<ActiveEmergencyResponse>, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);
    const session = await AppDataSource.getRepository(TravelSession).findOne({
      where: { userId, status: 'sos' },
    });
    if (!session) {
      next(makeHttpError(404, 'No active emergency session found.'));
      return;
    }

    const alert = await AppDataSource.getRepository(Alert).findOne({
      where: [
        { sessionId: session.id, status: 'pending' },
        { sessionId: session.id, status: 'escalating' },
      ],
      order: { createdAt: 'DESC' },
    });

    const lastPing = await AppDataSource.getRepository(LocationPing).findOne({
      where: { sessionId: session.id },
      order: { pingedAt: 'DESC' },
    });
    const lastTelemetry = lastPing ? decryptPingTelemetry(lastPing) : null;

    res.json({
      success: true,
      status: 200,
      data: {
        sessionId: session.id,
        alertId: alert?.id ?? '',
        alertType: alert?.alertType ?? 'manual_sos',
        severity: alert?.severity ?? 'critical',
        escalationLevel: session.escalationLevel,
        triggeredAt: session.sosTriggeredAt?.toISOString() ?? session.startedAt.toISOString(),
        lastLat: lastTelemetry == null ? null : String(lastTelemetry.lat),
        lastLng: lastTelemetry == null ? null : String(lastTelemetry.lng),
      },
    });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// GET /api/sessions/history
// ══════════════════════════════════════════════════════════════
export async function getSessionHistory(
  req: TypedRequest<EmptyParams, SuccessResponse<SessionListItem[]>, Record<never, never>, SessionListQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);
    const { page, limit, status } = req.query;
    const { limit: take, skip } = parsePagination(page, limit);

    const sessionRepo = AppDataSource.getRepository(TravelSession);

    const query = sessionRepo.createQueryBuilder('session')
      .leftJoinAndSelect('session.route', 'route')
      .loadRelationCountAndMap('session.pingCount', 'session.pings')
      .loadRelationCountAndMap('session.alertsCount', 'session.alerts')
      .where('session.userId = :userId', { userId });

    if (status) {
      query.andWhere('session.status = :status', { status });
    }

    const [sessions, total] = await query
      .orderBy('session.startedAt', 'DESC')
      .skip(skip)
      .take(take)
      .getManyAndCount();

    const data = sessions.map(s => {
      const pingCount = (s as any).pingCount ?? 0;
      const alertsCount = (s as any).alertsCount ?? 0;
      return {
        id: s.id,
        status: s.status,
        transportMode: s.transportMode as TransportMode,
        originAddress: s.route?.originAddress ?? null,
        destAddress: s.route?.destAddress ?? null,
        startedAt: s.startedAt.toISOString(),
        endedAt: s.endedAt?.toISOString() ?? null,
        pingCount,
        hasAlert: alertsCount > 0,
        shareToken: null,
      } satisfies SessionListItem;
    });

    const pages = Math.ceil(total / take);

    res.json({
      success: true,
      status: 200,
      data,
      meta: {
        total,
        page: Math.max(1, parseInt(page ?? '1', 10)),
        limit: take,
        pages,
      },
    } as any);
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// GET /api/sessions/:id/details
// ══════════════════════════════════════════════════════════════
export async function getSessionDetails(
  req: TypedRequest<SessionIdParams, SuccessResponse<SessionDetailResponse>, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);
    const { id } = req.params;

    const session = await AppDataSource.getRepository(TravelSession).findOne({
      where: { id, userId },
      relations: ['route'],
    });

    if (!session) {
      next(makeHttpError(404, 'Session not found or does not belong to you.'));
      return;
    }
    const routeTelemetry = session.route ? decryptRouteTelemetry(session.route) : null;

    res.json({
      success: true,
      status: 200,
      data: {
        id: session.id,
        status: session.status,
        transportMode: session.transportMode as TransportMode,
        shareToken: null,
        escalationLevel: session.escalationLevel,
        sosTriggered: session.sosTriggered,
        sosTriggeredAt: session.sosTriggeredAt?.toISOString() ?? null,
        startedAt: session.startedAt.toISOString(),
        endedAt: session.endedAt?.toISOString() ?? null,
        lastPingAt: session.lastPingAt?.toISOString() ?? null,
        expectedEndAt: session.expectedEndAt?.toISOString() ?? null,
        route: session.route && routeTelemetry ? {
          originLat: String(routeTelemetry.originLat),
          originLng: String(routeTelemetry.originLng),
          originAddress: routeTelemetry.originAddress,
          destLat: String(routeTelemetry.destLat),
          destLng: String(routeTelemetry.destLng),
          destAddress: routeTelemetry.destAddress,
          distanceMeters: session.route.distanceMeters,
          routePolyline: routeTelemetry.routePolyline,
        } : null,
      },
    });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// GET /api/sessions/:id/summary
// ══════════════════════════════════════════════════════════════
export async function getSessionSummary(
  req: TypedRequest<SessionIdParams, SuccessResponse<any>, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);
    const { id } = req.params;

    const session = await AppDataSource.getRepository(TravelSession).findOne({
      where: { id, userId },
      relations: ['route'],
    });

    if (!session) {
      next(makeHttpError(404, 'Session not found or does not belong to you.'));
      return;
    }

    const durationS = session.endedAt && session.startedAt
      ? Math.round((session.endedAt.getTime() - session.startedAt.getTime()) / 1000)
      : null;

    const alertsCount = await AppDataSource.getRepository(Alert).countBy({ sessionId: id });
    const pingCount = await AppDataSource.getRepository(LocationPing).countBy({ sessionId: id });
    const routeTelemetry = session.route ? decryptRouteTelemetry(session.route) : null;

    res.json({
      success: true,
      status: 200,
      data: {
        id: session.id,
        status: session.status,
        startedAt: session.startedAt.toISOString(),
        endedAt: session.endedAt?.toISOString() ?? null,
        durationS,
        distanceMeters: session.route?.distanceMeters ?? null,
        originAddress: routeTelemetry?.originAddress ?? null,
        destAddress: routeTelemetry?.destAddress ?? null,
        pingCount,
        hasAnomaly: alertsCount > 0,
      },
    });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// DELETE /api/sessions/:id
// ══════════════════════════════════════════════════════════════
export async function deleteSession(
  req: TypedRequest<SessionIdParams, SuccessResponse, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);
    const { id } = req.params;

    const session = await requireOwnedSession(id, userId);

    await AppDataSource.getRepository(TravelSession).softRemove(session);

    res.json({
      success: true,
      status: 200,
      message: 'Session deleted successfully.',
      data: undefined,
    });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// POST /api/sessions/:id/snooze
// ══════════════════════════════════════════════════════════════
export async function snoozeSession(
  req: TypedRequest<SessionIdParams, SuccessResponse<SnoozeResponse>, SnoozeRequest, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { error, value } = snoozeSchema.validate(req.body, { abortEarly: false });
    if (error) { next(error); return; }

    const userId = requireUserId(req);
    const { id } = req.params;
    const { durationMinutes } = value;

    const session = await requireOwnedSession(id, userId);
    if (session.status !== 'active' && session.status !== 'sos') {
      next(makeHttpError(400, `Cannot snooze a session with status '${session.status}'.`));
      return;
    }

    const snoozedUntil = new Date(Date.now() + durationMinutes * 60 * 1000);

    const sessionRepo = AppDataSource.getRepository(TravelSession);
    const alertRepo   = AppDataSource.getRepository(Alert);

    const newStatus = session.status === 'sos' ? 'active' : session.status;
    await sessionRepo.update(
      { id },
      { snoozedUntil, escalationLevel: 0, status: newStatus }
    );

    const resolutionNote = `User snoozed alerts for ${durationMinutes} minutes.`;
    const resolvedAt     = new Date();
    await alertRepo.update(
      { sessionId: id, status: 'pending' },
      { status: 'false_positive', resolvedAt, resolutionNote }
    );
    await alertRepo.update(
      { sessionId: id, status: 'escalating' },
      { status: 'false_positive', resolvedAt, resolutionNote }
    );

    res.json({
      success: true,
      status: 200,
      message: 'Session snoozed successfully.',
      data: {
        sessionId: id,
        snoozedUntil: snoozedUntil.toISOString(),
      },
    });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// GET /api/sessions/track/:token
// ══════════════════════════════════════════════════════════════
export async function getPublicTracking(
  req: TypedRequest<TrackingTokenParams, SuccessResponse<TrackingPageResponse>, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { token } = req.params;

    const session = await AppDataSource.getRepository(TravelSession).findOne({
      where: [
        { shareTokenHash: hashOpaqueToken(token), status: 'active' },
        { shareTokenHash: hashOpaqueToken(token), status: 'sos' },
      ],
      relations: ['user', 'route'],
    });

    if (!session) {
      next(makeHttpError(404, 'Invalid tracking token.'));
      return;
    }

    const lastPing = await AppDataSource.getRepository(LocationPing).findOne({
      where: { sessionId: session.id },
      order: { pingedAt: 'DESC' },
    });
    const lastTelemetry = lastPing ? decryptPingTelemetry(lastPing) : null;
    const routeTelemetry = session.route ? decryptRouteTelemetry(session.route) : null;

    const alertsCount = await AppDataSource.getRepository(Alert).count({
      where: [
        { sessionId: session.id, status: 'pending' },
        { sessionId: session.id, status: 'escalating' },
      ],
    });

    res.json({
      success: true,
      status: 200,
      data: {
        sessionId: session.id,
        userName: session.user.name,
        status: session.status,
        lastLat: lastTelemetry == null ? null : String(lastTelemetry.lat),
        lastLng: lastTelemetry == null ? null : String(lastTelemetry.lng),
        lastPingAt: lastPing?.pingedAt?.toISOString() ?? null,
        destAddress: routeTelemetry?.destAddress ?? null,
        hasAlert: alertsCount > 0,
        shareToken: token,
      },
    });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// POST /api/sessions/track/:token/acknowledge
// ══════════════════════════════════════════════════════════════
export async function acknowledgePublicTracking(
  _req: TypedRequest<TrackingTokenParams, SuccessResponse<TrackingAcknowledgeResponse>, TrackingAcknowledgeRequest, EmptyQuery>,
  _res: Response,
  next: NextFunction
): Promise<void> {
  next(makeHttpError(403, 'Safety responses require the contact-specific link from the alert message.'));
}

export async function batchPingSession(
  req: TypedRequest<SessionIdParams, SuccessResponse<BatchedPingResponse>, BatchedPingRequest, EmptyQuery>,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { error, value } = batchedPingSchema.validate(req.body, { abortEarly: false });
    if (error) { next(error); return; }
    const userId = requireUserId(req);
    const session = await requireOwnedSession(req.params.id, userId);
    if (session.status !== 'active') { next(makeHttpError(409, `Cannot ping a session with status '${session.status}'.`)); return; }
    const batch = value as BatchedPingRequest;
    const accepted: PingResponse[] = [];
    for (const item of [...batch.pings].sort((a, b) => Date.parse(a.capturedAt) - Date.parse(b.capturedAt))) {
      accepted.push(await persistSessionPing(session, userId, item.ping, item.idempotencyKey, new Date(item.capturedAt)));
    }
    res.status(201).json({ success: true, status: 201, data: { batchId: batch.batchId, accepted } });
  } catch (err) { next(err); }
}

// GET /api/sessions/track/:token/grant
export async function exchangePublicTrackingGrant(
  req: TypedRequest<TrackingTokenParams, SuccessResponse<TrackingGrant>, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { token } = req.params;
    const tokenHash = hashOpaqueToken(token);
    const session = await AppDataSource.getRepository(TravelSession).findOne({
      where: [
        { shareTokenHash: tokenHash, status: 'active' },
        { shareTokenHash: tokenHash, status: 'sos' },
      ],
    });
    if (!session) {
      next(makeHttpError(404, 'Invalid tracking token.'));
      return;
    }

    const expiresAt = new Date(Date.now() + 15 * 60_000);
    const firebaseCustomToken = await createTrackingCustomToken(
      session.id,
      `share-${tokenHash.slice(0, 32)}`,
      expiresAt,
    );
    res.setHeader('Cache-Control', 'no-store, private');
    res.json({
      success: true,
      status: 200,
      data: { sessionId: session.id, expiresAt: expiresAt.toISOString(), firebaseCustomToken },
    });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// GET /api/sessions/track/:token/status
// ══════════════════════════════════════════════════════════════
export async function statusPublicTracking(
  req: TypedRequest<TrackingTokenParams, SuccessResponse<TrackingStatusResponse>, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { token } = req.params;

    const session = await AppDataSource.getRepository(TravelSession).findOne({
      where: [
        { shareTokenHash: hashOpaqueToken(token), status: 'active' },
        { shareTokenHash: hashOpaqueToken(token), status: 'sos' },
      ],
      relations: ['user', 'route'],
    });

    if (!session) {
      next(makeHttpError(404, 'Invalid tracking token.'));
      return;
    }

    const durationS = session.endedAt && session.startedAt
      ? Math.round((session.endedAt.getTime() - session.startedAt.getTime()) / 1000)
      : null;

    const alertsCount = await AppDataSource.getRepository(Alert).countBy({ sessionId: session.id });

    res.json({
      success: true,
      status: 200,
      data: {
        sessionId: session.id,
        status: session.status,
        userName: session.user.name,
        originAddress: session.route?.originAddress ?? null,
        destAddress: session.route?.destAddress ?? null,
        startedAt: session.startedAt.toISOString(),
        endedAt: session.endedAt?.toISOString() ?? null,
        durationS,
        distanceMeters: session.route?.distanceMeters ?? null,
        hasAnomaly: alertsCount > 0,
      },
    });
  } catch (err) { next(err); }
}
