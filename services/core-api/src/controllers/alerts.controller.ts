/**
 * src/controllers/alerts.controller.ts
 *
 * Handlers for Alert Center and Emergency contact views.
 */

import type { Response, NextFunction } from 'express';
import Joi from 'joi';
import { AppDataSource } from '../config/data-source.js';
import { Alert } from '../entities/Alert.js';
import { TravelSession } from '../entities/TravelSession.js';
import { TrustedContact } from '../entities/TrustedContact.js';
import { EscalationLog } from '../entities/EscalationLog.js';
import { LocationPing } from '../entities/LocationPing.js';
import { ContactResponseGrant } from '../entities/ContactResponseGrant.js';
import { AlertQueue } from '../entities/AlertQueue.js';
import { hashOpaqueToken } from '../utils/tokens.js';
import { decryptAlertLocation, decryptPingTelemetry } from '../services/location-encryption.service.js';
import type { TypedRequest } from '../types/common/index.js';
import { makeHttpError, requireUserId, parsePagination, assertValidUUID } from '../types/common/index.js';
import type {
  AlertResponse,
  AlertListQuery,
  SuccessResponse,
  EmptyParams,
  EmptyQuery,
  UUIDParams,
  MarkReadRequest,
  MarkReadResponse,
  EmergencyAlertResponse,
  EmergencyAcknowledgeRequest,
  EmergencyAcknowledgeResponse,
  AlertTokenParams,
  AlertType,
  AlertSeverity,
  AlertStatus,
  ManualEmergencyHandoff,
} from '@saferoam/shared';
import { Notification } from '../entities/Notification.js';


const alertRepo = () => AppDataSource.getRepository(Alert);

async function requireContactGrant(token: string): Promise<ContactResponseGrant> {
  const grant = await AppDataSource.getRepository(ContactResponseGrant)
    .createQueryBuilder('grant')
    .addSelect('grant.tokenHash')
    .where('grant.tokenHash = :tokenHash', { tokenHash: hashOpaqueToken(token) })
    .andWhere('grant.expiresAt > :now', { now: new Date() })
    .andWhere('grant.revokedAt IS NULL')
    .andWhere('grant.usedAt IS NULL')
    .getOne();
  if (!grant) throw makeHttpError(404, 'Invalid or expired contact response token.');
  return grant;
}

// ══════════════════════════════════════════════════════════════
// GET /api/alerts
// ══════════════════════════════════════════════════════════════
export async function listAlerts(
  req: TypedRequest<EmptyParams, SuccessResponse<AlertResponse[]>, Record<never, never>, AlertListQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);
    const { page, limit, status, type, unread } = req.query;
    const { limit: take, skip } = parsePagination(page, limit);

    const query = alertRepo().createQueryBuilder('alert')
      .where('alert.userId = :userId', { userId });

    if (status) {
      query.andWhere('alert.status = :status', { status });
    }

    if (type) {
      query.andWhere('alert.alertType = :type', { type });
    }

    if (unread === 'true') {
      query.andWhere('alert.isRead = false');
    } else if (unread === 'false') {
      query.andWhere('alert.isRead = true');
    }

    const [alerts, total] = await query
      .orderBy('alert.createdAt', 'DESC')
      .skip(skip)
      .take(take)
      .getManyAndCount();

    const data: AlertResponse[] = alerts.map(a => {
      const location = decryptAlertLocation(a);
      return ({
      id: a.id,
      sessionId: a.sessionId,
      alertType: a.alertType as AlertType,
      severity: a.severity as AlertSeverity,
      severityScore: a.severityScore,
      status: a.status as AlertStatus,
      isRead: a.isRead,
      readAt: a.readAt?.toISOString() ?? null,
      sosMessage: a.sosMessage,
      lastLat: location ? String(location.lat) : null,
      lastLng: location ? String(location.lng) : null,
      resolvedAt: a.resolvedAt?.toISOString() ?? null,
      resolutionNote: a.resolutionNote,
      anomalyTriggeredAt: a.anomalyTriggeredAt.toISOString(),
      createdAt: a.createdAt.toISOString(),
      });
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
// GET /api/alerts/:id
// ══════════════════════════════════════════════════════════════
export async function getAlertDetails(
  req: TypedRequest<UUIDParams, SuccessResponse<AlertResponse>, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);
    const { id } = req.params;
    assertValidUUID(id);

    const alert = await alertRepo().findOne({ where: { id, userId } });
    if (!alert) {
      next(makeHttpError(404, 'Alert not found or does not belong to you.'));
      return;
    }

    const alertLocation = decryptAlertLocation(alert);
    res.json({
      success: true,
      status: 200,
      data: {
        id: alert.id,
        sessionId: alert.sessionId,
        alertType: alert.alertType as AlertType,
        severity: alert.severity as AlertSeverity,
        severityScore: alert.severityScore,
        status: alert.status as AlertStatus,
        isRead: alert.isRead,
        readAt: alert.readAt?.toISOString() ?? null,
        sosMessage: alert.sosMessage,
        lastLat: alertLocation ? String(alertLocation.lat) : null,
        lastLng: alertLocation ? String(alertLocation.lng) : null,
        resolvedAt: alert.resolvedAt?.toISOString() ?? null,
        resolutionNote: alert.resolutionNote,
        anomalyTriggeredAt: alert.anomalyTriggeredAt.toISOString(),
        createdAt: alert.createdAt.toISOString(),
      },
    });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// DELETE /api/alerts/:id
// ══════════════════════════════════════════════════════════════
export async function deleteAlert(
  req: TypedRequest<UUIDParams, SuccessResponse, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);
    const { id } = req.params;
    assertValidUUID(id);

    const alert = await alertRepo().findOne({ where: { id, userId } });
    if (!alert) {
      next(makeHttpError(404, 'Alert not found or does not belong to you.'));
      return;
    }

    await alertRepo().softRemove(alert);

    res.json({
      success: true,
      status: 200,
      message: 'Alert deleted successfully.',
      data: undefined,
    });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// PUT /api/alerts/mark-read
// ══════════════════════════════════════════════════════════════
export async function markAlertsRead(
  req: TypedRequest<EmptyParams, SuccessResponse<MarkReadResponse>, MarkReadRequest, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);
    const { alertIds } = req.body;
    const now = new Date();

    const repo = alertRepo();
    let markedCount = 0;

    if (alertIds && alertIds.length > 0) {
      const result = await repo.createQueryBuilder()
        .update(Alert)
        .set({ isRead: true, readAt: now })
        .where('userId = :userId AND id IN (:...alertIds) AND isRead = false', { userId, alertIds })
        .execute();
      markedCount = result.affected ?? 0;
    } else {
      const result = await repo.createQueryBuilder()
        .update(Alert)
        .set({ isRead: true, readAt: now })
        .where('userId = :userId AND isRead = false', { userId })
        .execute();
      markedCount = result.affected ?? 0;
    }

    res.json({
      success: true,
      status: 200,
      data: { markedCount },
    });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// GET /api/alerts/emergency/:token  (public)
// ══════════════════════════════════════════════════════════════
export async function getEmergencyByToken(
  req: TypedRequest<AlertTokenParams, SuccessResponse<EmergencyAlertResponse>, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { token } = req.params;

    const grant = await requireContactGrant(token);
    const alert = await alertRepo().findOne({ where: { id: grant.alertId }, relations: ['user'] });

    if (!alert) {
      next(makeHttpError(404, 'No safety alert found for this token.'));
      return;
    }

    const session = grant.sessionId
      ? await AppDataSource.getRepository(TravelSession).findOne({
          where: [
            { id: grant.sessionId, status: 'active' },
            { id: grant.sessionId, status: 'sos' },
          ],
        })
      : null;
    if (grant.sessionId && !session) {
      next(makeHttpError(404, 'This journey is no longer active.'));
      return;
    }

    const lastPing = session
      ? await AppDataSource.getRepository(LocationPing).findOne({
          where: { sessionId: session.id },
          order: { pingedAt: 'DESC' },
        })
      : null;
    const lastTelemetry = lastPing ? decryptPingTelemetry(lastPing) : null;
    const alertLocation = decryptAlertLocation(alert);

    res.json({
      success: true,
      status: 200,
      data: {
        alertId: alert.id,
        userName: alert.user.name,
        alertType: alert.alertType as AlertType,
        severity: alert.severity as AlertSeverity,
        triggeredAt: alert.anomalyTriggeredAt.toISOString(),
        lastLat: lastTelemetry == null ? (alertLocation ? String(alertLocation.lat) : null) : String(lastTelemetry.lat),
        lastLng: lastTelemetry == null ? (alertLocation ? String(alertLocation.lng) : null) : String(lastTelemetry.lng),
        escalationLevel: session?.escalationLevel ?? 0,
        sessionId: session?.id ?? null,
        shareToken: token,
      },
    });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// POST /api/alerts/emergency/:token/acknowledge  (public)
// ══════════════════════════════════════════════════════════════
export async function acknowledgeEmergencyByToken(
  req: TypedRequest<AlertTokenParams, SuccessResponse<EmergencyAcknowledgeResponse>, EmergencyAcknowledgeRequest, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { token } = req.params;
    const { outcome } = req.body;

    const grant = await requireContactGrant(token);
    const alert = await alertRepo().findOne({ where: { id: grant.alertId } });

    if (!alert) {
      next(makeHttpError(404, 'No safety alert found.'));
      return;
    }

    const session = grant.sessionId
      ? await AppDataSource.getRepository(TravelSession).findOne({
          where: [
            { id: grant.sessionId, status: 'active' },
            { id: grant.sessionId, status: 'sos' },
          ],
        })
      : null;
    if (grant.sessionId && !session) {
      next(makeHttpError(404, 'This journey is no longer active.'));
      return;
    }

    const now = new Date();

    // Get default first priority contact
    const contact = await AppDataSource.getRepository(TrustedContact).findOneBy({ id: grant.contactId, userId: alert.userId });

    if (contact && session) {
      const logRepo = AppDataSource.getRepository(EscalationLog);
      await logRepo.save(logRepo.create({
        alertId: alert.id,
        sessionId: session.id,
        contactId: contact.id,
        priorityLevel: contact.priorityLevel,
        alertType: alert.alertType,
        channelsUsed: ['web'],
        attemptedAt: now,
        deliveredAt: now,
        respondedAt: now,
        outcome: outcome === 'called_emergency' ? 'responded' : 'delivered',
        failureReason: null,
      }));
    }

    await AppDataSource.transaction(async (manager) => {
      await manager.getRepository(ContactResponseGrant).update(
        { alertId: alert.id },
        { revokedAt: now },
      );
      await manager.getRepository(ContactResponseGrant).update(
        { id: grant.id },
        { usedAt: now, revokedAt: now },
      );
      await manager.getRepository(AlertQueue).createQueryBuilder().update()
        .set({ status: 'cancelled', lockedAt: null, lockedBy: null })
        .where('alertId = :alertId', { alertId: alert.id })
        .andWhere('status IN (:...states)', { states: ['pending', 'retrying', 'processing'] })
        .execute();
      await manager.getRepository(Alert).update({ id: alert.id }, {
        status: outcome === 'called_emergency' ? 'manual_handoff_confirmed' : 'resolved',
        escalationState: outcome === 'called_emergency' ? 'manual_handoff_confirmed' : 'acknowledged',
        nextEscalationAt: null,
        resolvedAt: now,
        resolutionNote: `Trusted contact ${grant.contactId} responded: ${outcome}`,
      });
    });

    res.json({
      success: true,
      status: 200,
      data: {
        acknowledged: true,
        recordedAt: now.toISOString(),
      },
    });
  } catch (err) { next(err); }
}

const manualHandoffSchema = Joi.object({
  action: Joi.string().valid('request', 'confirm').required(),
}).options({ allowUnknown: false });

export async function updateManualEmergencyHandoff(
  req: TypedRequest<UUIDParams, SuccessResponse<ManualEmergencyHandoff>, { action: 'request' | 'confirm' }, EmptyQuery>,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { error, value } = manualHandoffSchema.validate(req.body, { abortEarly: false });
    if (error) { next(error); return; }
    const userId = requireUserId(req);
    const alert = await alertRepo().findOneBy({ id: req.params.id, userId });
    if (!alert) { next(makeHttpError(404, 'Alert not found.')); return; }
    const now = new Date();
    const confirmed = value.action === 'confirm';
    alert.status = confirmed ? 'manual_handoff_confirmed' : 'manual_handoff_requested';
    alert.escalationState = alert.status;
    alert.nextEscalationAt = null;
    if (confirmed) {
      alert.resolvedAt = now;
      alert.resolutionNote = 'A person confirmed the manual emergency-services handoff.';
    }
    await alertRepo().save(alert);
    await AppDataSource.getRepository(Notification).save(AppDataSource.getRepository(Notification).create({
      userId,
      type: 'IN_APP',
      title: confirmed ? 'Manual 112 handoff confirmed' : 'Manual 112 handoff requested',
      message: confirmed ? 'A person confirmed that emergency services were contacted.' : 'SafeRoam has not called 112. A person must decide whether to use the dial action.',
      metadata: { alertId: alert.id, emergencyNumber: '112', state: alert.status },
    }));
    res.json({ success: true, status: 200, data: {
      alertId: alert.id,
      state: alert.status,
      emergencyNumber: '112',
      requestedAt: (alert.escalationStartedAt ?? alert.createdAt).toISOString(),
      ...(confirmed ? { confirmedAt: now.toISOString() } : {}),
    } });
  } catch (err) { next(err); }
}
