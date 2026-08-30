/**
 * src/controllers/internal.controller.ts
 *
 * Fully typed internal anomaly ingest — Java Anomaly Engine → Node.js.
 * HMAC-SHA256 authentication enforced upstream by hmacMiddleware.
 * TypedRequest<EmptyParams, Res, AnomalyRequest, EmptyQuery> used throughout.
 */

import type { Response, NextFunction } from 'express';
import type { TypedRequest } from '../types/common/index.js';
import { makeHttpError } from '../types/common/index.js';

import type {
  AnomalyRequest,
  AnomalyResponse,
  SuccessResponse,
  EmptyParams,
  EmptyQuery,
} from '@saferoam/shared';
import type { AlertSeverity } from '@saferoam/shared';

import { AppDataSource }  from '../config/data-source.js';
import { Alert }          from '../entities/Alert.js';
import { TravelSession }  from '../entities/TravelSession.js';
import { anomalySchema }  from '../validators/internal.validator.js';
import type { AlertType, AlertSeverity as EntityAlertSeverity } from '../entities/Alert.js';
import { TrustedContact } from '../entities/TrustedContact.js';
import { queueAlertDeliveryScan } from '../jobs/queues.js';
import { In } from 'typeorm';
import { LocationPing } from '../entities/LocationPing.js';
import { Route } from '../entities/Route.js';
import { UserKnownStop } from '../entities/UserKnownStop.js';
import { decryptPingTelemetry, decryptRouteTelemetry, encryptAlertLocation } from '../services/location-encryption.service.js';
import { startAlertEscalation } from '../services/escalation.service.js';

// ── Severity → escalation level ────────────────────────────────

const SEVERITY_LEVEL: Record<EntityAlertSeverity, number> = {
  soft:     1,
  medium:   2,
  high:     3,
  critical: 4,
};

// ── POST /internal/anomaly ─────────────────────────────────────

export async function receiveAnomaly(
  req: TypedRequest<EmptyParams, SuccessResponse<AnomalyResponse>, AnomalyRequest, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    // ── 1. Validate payload ─────────────────────────────────────
    const { error, value } = anomalySchema.validate(req.body, { abortEarly: false });
    if (error) { next(error); return; }

    // Destructure from typed body — no bracket access
    const {
      sessionId,
      userId,
      alertType,
      severity,
      severityScore,
      lastLat,
      lastLng,
      idempotencyKey,
      metadata,
    } = value as AnomalyRequest;

    const alertRepo   = AppDataSource.getRepository(Alert);
    const sessionRepo = AppDataSource.getRepository(TravelSession);

    // ── 2. Idempotency — Java engine may retry on 5xx ──────────
    if (idempotencyKey) {
      const existing = await alertRepo.findOneBy({ idempotencyKey });
      if (existing) {
        res.status(200).json({
          success:   true,
      status: 200,
          duplicate: true,
          alertId:   existing.id,
          message:   'Anomaly already processed (idempotency key matched).',
        });
        return;
      }
    }

    // ── 3. Verify session is active ─────────────────────────────
    const session = await sessionRepo.findOne({
      where:  { id: sessionId, userId },
      select: { id: true, status: true, escalationLevel: true },
    });

    if (!session) {
      next(makeHttpError(404, `Session ${sessionId} not found for user ${userId}.`));
      return;
    }

    if (session.status !== 'active' && session.status !== 'sos') {
      res.status(200).json({
        success: true,
      status: 200,
        ignored: true,
        message: `Session is in '${session.status}' state — anomaly ignored.`,
      });
      return;
    }

    const now = new Date();

    // ── 4. Create Alert entity ──────────────────────────────────
    const savedAlert = await alertRepo.save(alertRepo.create({
      sessionId,
      userId,
      alertType:           alertType as AlertType,
      severity:            severity  as EntityAlertSeverity,
      severityScore,
      status:              'pending',
      lastLat:             null,
      lastLng:             null,
      encryptedLocation:   lastLat != null && lastLng != null ? encryptAlertLocation({ lat: lastLat, lng: lastLng }) : null,
      anomalyTriggeredAt:  now,
      escalationStartedAt: now,
      idempotencyKey:      idempotencyKey ?? null,
    }));

    // ── 5. Ratchet escalation level (only increases) ───────────
    const newEscalationLevel = Math.max(
      session.escalationLevel,
      SEVERITY_LEVEL[severity as EntityAlertSeverity] ?? 1
    );
    await sessionRepo.update({ id: sessionId }, { escalationLevel: newEscalationLevel });

    const contacts = await AppDataSource.getRepository(TrustedContact)
      .createQueryBuilder('contact').addSelect('contact.fcmToken')
      .where('contact.userId = :userId', { userId }).andWhere('contact.deletedAt IS NULL')
      .orderBy('contact.priorityLevel', 'ASC').getMany();
    const isSos = alertType === 'manual_sos' || alertType === 'shake_sos';
    await startAlertEscalation(
      AppDataSource.manager,
      savedAlert,
      contacts,
      `SafeRoam ${alertType.replace(/_/g, ' ')} alert. Please contact the traveller now.`,
      {
        atKnownStop: metadata?.['atKnownStop'] === true,
        notifyAllImmediately: isSos,
        criticalChannels: severity === 'critical' || alertType === 'duress_login',
      },
    );
    await queueAlertDeliveryScan();

    const body: SuccessResponse<AnomalyResponse> = {
      success: true,
      status: 201,
      data: {
        alertId:          savedAlert.id,
        sessionId,
        alertType:        savedAlert.alertType,
        severity:         savedAlert.severity as AlertSeverity,
        severityScore:    savedAlert.severityScore,
        escalationLevel:  newEscalationLevel,
        triggeredAt:      now.toISOString(),
      },
    };
    res.status(201).json(body);
  } catch (err) { next(err); }
}

export async function getActiveSessionContexts(_req: unknown, res: Response, next: NextFunction): Promise<void> {
  try {
    const sessions = await AppDataSource.getRepository(TravelSession).find({
      where: [{ status: 'active' }, { status: 'sos' }], relations: ['route'],
    });
    const userIds = [...new Set(sessions.map((session) => session.userId))];
    const sessionIds = sessions.map((session) => session.id);
    const [stops, pings] = await Promise.all([
      userIds.length ? AppDataSource.getRepository(UserKnownStop).find({ where: { userId: In(userIds), isSuppressed: true } }) : [],
      sessionIds.length ? AppDataSource.getRepository(LocationPing).find({ where: { sessionId: In(sessionIds) }, order: { pingedAt: 'DESC' } }) : [],
    ]);
    res.json(sessions.map((session) => {
      const lastPing = pings.find((ping) => ping.sessionId === session.id) ?? null;
      const lastTelemetry = lastPing ? decryptPingTelemetry(lastPing) : null;
      const routeTelemetry = session.route ? decryptRouteTelemetry(session.route) : null;
      const knownStops = stops.filter((stop) => stop.userId === session.userId);
      return {
        sessionId: session.id, userId: session.userId,
        expectedRoute: routeTelemetry ? [[routeTelemetry.originLat, routeTelemetry.originLng], [routeTelemetry.destLat, routeTelemetry.destLng]] : [],
        knownStops: knownStops.map((stop) => [Number(stop.lat), Number(stop.lng)]),
        consecutiveOffRouteCount: Number(session.metadata?.['consecutiveOffRouteCount'] ?? 0),
        expectedEndAt: session.expectedEndAt ? Math.floor(session.expectedEndAt.getTime() / 1_000) : null,
        lastPingAt: session.lastPingAt ? Math.floor(session.lastPingAt.getTime() / 1_000) : null,
        lastPing: lastPing && lastTelemetry ? { id: String(lastPing.id), sessionId: session.id, userId: session.userId, lat: lastTelemetry.lat, lng: lastTelemetry.lng, speed: lastTelemetry.speed, accuracy: lastTelemetry.accuracy, heading: lastTelemetry.heading, timestamp: Math.floor(lastPing.pingedAt.getTime() / 1_000) } : null,
        stationarySince: typeof session.metadata?.['stationarySince'] === 'number' ? session.metadata['stationarySince'] : null,
        isSnoozed: !!session.snoozedUntil && session.snoozedUntil > new Date(), atKnownStop: false,
        clientPlatform: session.metadata?.['clientPlatform'] ?? 'web',
      };
    }));
  } catch (error) { next(error); }
}
