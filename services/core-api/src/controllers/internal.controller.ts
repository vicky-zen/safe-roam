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
      lastLat:             lastLat  != null ? String(lastLat)  : null,
      lastLng:             lastLng  != null ? String(lastLng)  : null,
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
