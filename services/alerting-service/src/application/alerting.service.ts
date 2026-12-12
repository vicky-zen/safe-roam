import crypto from 'node:crypto';
import {
  KAFKA_TOPICS,
  NotFoundError,
  ValidationError,
  type AlertEscalatedPayload,
  type OutboxStore,
} from '@saferoam/contracts';
import { hashResponseToken, type AlertRecord, type AlertRepository } from '../domain/models.js';

export class AlertingApplicationService {
  constructor(
    private readonly repo: AlertRepository,
    private readonly outbox: OutboxStore
  ) {}

  public async triggerAlert(
    input: {
      idempotencyKey?: string;
      userId?: string;
      userName?: string;
      sessionId?: string | null;
      alertType?: string;
      severity?: string;
      lastLat?: number | null;
      lastLng?: number | null;
    },
    traceparent?: string
  ): Promise<{ alertId: string; responseToken?: string; deduplicated: boolean }> {
    if (!input.idempotencyKey || !input.userId || !input.alertType) {
      throw new ValidationError('idempotencyKey, userId, and alertType are required.');
    }

    const existing = await this.repo.findByIdempotencyKey(input.idempotencyKey);
    if (existing) {
      return { alertId: existing.id, deduplicated: true };
    }

    const id = crypto.randomUUID();
    const responseToken = crypto.randomBytes(32).toString('hex');
    const alert: AlertRecord = {
      id,
      idempotencyKey: input.idempotencyKey,
      userId: input.userId,
      userName: input.userName ?? 'SafeRoam user',
      sessionId: input.sessionId ?? null,
      alertType: input.alertType,
      severity: input.severity ?? 'medium',
      status: 'active',
      escalationLevel: 1,
      lastLat: input.lastLat != null ? String(input.lastLat) : null,
      lastLng: input.lastLng != null ? String(input.lastLng) : null,
      responseTokenHash: hashResponseToken(responseToken),
      isRead: false,
      createdAt: new Date().toISOString(),
      resolvedAt: null,
    };

    await this.repo.create(alert);
    const event: AlertEscalatedPayload = {
      alertId: alert.id,
      userId: alert.userId,
      sessionId: alert.sessionId,
      alertType: alert.alertType,
      severity: alert.severity,
      escalationLevel: 1,
      status: 'active',
    };
    await this.outbox.enqueue(
      'alerting-service',
      KAFKA_TOPICS.ALERT_ESCALATED,
      'alert.escalated',
      'alert',
      alert.id,
      event,
      `alert:esc:${alert.id}:1`,
      traceparent
    );

    return { alertId: id, responseToken, deduplicated: false };
  }

  public async getPublicEmergencyContext(rawToken: string) {
    const alert = await this.repo.findByResponseTokenHash(hashResponseToken(rawToken));
    if (!alert) throw new NotFoundError('Response link not found or expired.');
    return {
      alertId: alert.id,
      userName: alert.userName,
      alertType: alert.alertType,
      severity: alert.severity,
      status: alert.status,
      triggeredAt: alert.createdAt,
      lastLat: alert.lastLat,
      lastLng: alert.lastLng,
      sessionId: alert.sessionId,
    };
  }

  public async acknowledgeByToken(
    rawToken: string,
    outcome: 'acknowledged' | 'called_emergency' = 'acknowledged',
    traceparent?: string
  ) {
    const alert = await this.repo.findByResponseTokenHash(hashResponseToken(rawToken));
    if (!alert) throw new NotFoundError('Response link not found or expired.');
    alert.status = outcome === 'called_emergency' ? 'manual_handoff_requested' : 'acknowledged';
    await this.repo.update(alert);
    await this.outbox.enqueue(
      'alerting-service',
      KAFKA_TOPICS.ALERT_ESCALATED,
      'alert.acknowledged',
      'alert',
      alert.id,
      {
        alertId: alert.id,
        userId: alert.userId,
        sessionId: alert.sessionId,
        alertType: alert.alertType,
        severity: alert.severity,
        escalationLevel: alert.escalationLevel,
        status: alert.status,
      },
      `alert:ack:${alert.id}`,
      traceparent
    );
    return { status: alert.status };
  }

  public async listUserAlerts(userId: string) {
    return this.repo.listByUser(userId);
  }

  public async getUserAlert(userId: string, alertId: string) {
    const alert = await this.repo.findById(alertId);
    if (!alert || alert.userId !== userId) throw new NotFoundError('Alert not found.');
    return alert;
  }

  public async markRead(userId: string, alertId: string) {
    const alert = await this.getUserAlert(userId, alertId);
    alert.isRead = true;
    await this.repo.update(alert);
    return alert;
  }

  public async resolveAlert(userId: string, alertId: string, traceparent?: string) {
    const alert = await this.getUserAlert(userId, alertId);
    alert.status = 'resolved';
    alert.isRead = true;
    alert.resolvedAt = new Date().toISOString();
    await this.repo.update(alert);
    await this.outbox.enqueue(
      'alerting-service',
      KAFKA_TOPICS.ALERT_ESCALATED,
      'alert.resolved',
      'alert',
      alert.id,
      {
        alertId: alert.id,
        userId: alert.userId,
        sessionId: alert.sessionId,
        alertType: alert.alertType,
        severity: alert.severity,
        escalationLevel: alert.escalationLevel,
        status: 'resolved',
      },
      `alert:resolve:${alert.id}`,
      traceparent
    );
    return alert;
  }

  public async deleteAlert(userId: string, alertId: string) {
    const deleted = await this.repo.deleteByIdForUser(userId, alertId);
    if (!deleted) throw new NotFoundError('Alert not found.');
  }
}
