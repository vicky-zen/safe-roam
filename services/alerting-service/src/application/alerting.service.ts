import crypto from 'node:crypto';
import {
  buildCursorPage,
  ConflictError,
  ForbiddenError,
  GoneError,
  KAFKA_TOPICS,
  NotFoundError,
  PoisonEventError,
  PostgresOutboxStore,
  TransientEventError,
  ValidationError,
  type AlertEscalatedPayload,
  type CursorPage,
  type EventEnvelope,
  type OutboxStore,
  type SqlExecutor,
} from '@saferoam/contracts';
import {
  DEFAULT_ESCALATION_INTERVALS_SECONDS,
  DEFAULT_RESPONSE_TOKEN_TTL_SECONDS,
  hashResponseToken,
  summarizeAlertDeliveries,
  type AdminListAlertsOptions,
  type AlertDeliveryRecord,
  type AlertDeliveryRepository,
  type AlertRecord,
  type AlertRepository,
  type AlertWithDeliveries,
  type DeliverySummary,
  type EscalationPolicyRepository,
  type ListAlertsOptions,
  type UserEscalationPolicy,
} from '../domain/models.js';
import { PostgresAlertRepository } from '../infrastructure/repositories.js';
import type {
  AlertDeliveryOrchestrator,
  DeliveryReceiptInput,
  NotificationTargetResolver,
} from './delivery.service.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AlertingServiceHooks {
  readonly db?: SqlExecutor;
  readonly deliveryRepo?: AlertDeliveryRepository;
  readonly deliveryOrchestrator?: AlertDeliveryOrchestrator;
  readonly policyRepo?: EscalationPolicyRepository;
  readonly targetResolver?: NotificationTargetResolver | null;
  readonly now?: () => number;
  readonly defaultEscalationIntervalsSeconds?: readonly number[];
  readonly defaultStagedEscalation?: boolean;
  readonly defaultReminderLeadSeconds?: number;
  readonly responseTokenTtlSeconds?: number;
}

export class AlertingApplicationService {
  constructor(
    private readonly repo: AlertRepository,
    private readonly outbox: OutboxStore,
    private readonly hooks: AlertingServiceHooks = {}
  ) {}

  private nowMs(): number {
    return this.hooks.now ? this.hooks.now() : Date.now();
  }

  public async triggerAlert(
    input: {
      alertId?: string;
      idempotencyKey?: string;
      userId?: string;
      userName?: string;
      sessionId?: string | null;
      alertType?: string;
      severity?: string;
      lastLat?: number | null;
      lastLng?: number | null;
      targetContactIds?: string[] | null;
      escalationIntervalsSeconds?: number[];
      stagedEscalation?: boolean;
      isCovert?: boolean;
    },
    traceparent?: string
  ): Promise<{
    alertId: string;
    responseToken?: string;
    responseTokenExpiresAt?: string;
    deduplicated: boolean;
    deliveries?: AlertDeliveryRecord[];
    deliverySummary?: DeliverySummary;
  }> {
    if (!input.idempotencyKey || !input.userId || !input.alertType) {
      throw new ValidationError('idempotencyKey, userId, and alertType are required.');
    }

    if (input.alertId !== undefined && !UUID_PATTERN.test(input.alertId)) {
      throw new ValidationError('alertId must be a valid UUID.');
    }

    const existing = await this.repo.findByIdempotencyKey(input.idempotencyKey);
    if (existing) {
      return this.resumeExistingAlertDispatch(existing, traceparent);
    }

    const userPolicy = this.hooks.policyRepo
      ? await this.hooks.policyRepo.getByUserId(input.userId)
      : null;

    const intervalsSeconds =
      input.escalationIntervalsSeconds ??
      userPolicy?.intervalsSeconds ??
      [...(this.hooks.defaultEscalationIntervalsSeconds ?? DEFAULT_ESCALATION_INTERVALS_SECONDS)];
    const stagedEscalation =
      input.stagedEscalation ??
      userPolicy?.stagedEscalation ??
      Boolean(this.hooks.defaultStagedEscalation);
    const targetContactIds =
      input.targetContactIds !== undefined
        ? input.targetContactIds
        : userPolicy && userPolicy.contactOrder.length > 0
          ? [...userPolicy.contactOrder]
          : null;

    const nowMs = this.nowMs();
    const createdAt = new Date(nowMs).toISOString();
    const tokenTtlSec = Math.max(
      1,
      this.hooks.responseTokenTtlSeconds ?? DEFAULT_RESPONSE_TOKEN_TTL_SECONDS
    );
    const responseTokenExpiresAt = new Date(nowMs + tokenTtlSec * 1000).toISOString();
    const maxEscalationLevel = 1 + intervalsSeconds.length;
    const nextEscalationAt =
      intervalsSeconds.length > 0 && intervalsSeconds[0]! > 0
        ? new Date(nowMs + intervalsSeconds[0]! * 1000).toISOString()
        : null;

    const id = input.alertId ?? crypto.randomUUID();
    const responseToken = crypto.randomBytes(32).toString('hex');
    const isCovert = Boolean(input.isCovert ?? input.alertType === 'duress_login');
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
      maxEscalationLevel,
      nextEscalationAt,
      lastEscalatedAt: null,
      escalationIntervalsSeconds: [...intervalsSeconds],
      targetContactIds: targetContactIds ? [...targetContactIds] : null,
      stagedEscalation,
      lastLat: input.lastLat != null ? String(input.lastLat) : null,
      lastLng: input.lastLng != null ? String(input.lastLng) : null,
      responseTokenHash: hashResponseToken(responseToken),
      responseTokenExpiresAt,
      isCovert,
      isRead: false,
      createdAt,
      resolvedAt: null,
    };

    const persistAlert = async (
      repo: AlertRepository,
      outbox: OutboxStore
    ): Promise<{ alert: AlertRecord; created: boolean }> => {
      const result = await repo.createIdempotent(alert);
      if (!result.created) {
        return result;
      }

      const event: AlertEscalatedPayload = {
        alertId: result.alert.id,
        userId: result.alert.userId,
        sessionId: result.alert.sessionId,
        alertType: result.alert.alertType,
        severity: result.alert.severity,
        escalationLevel: 1,
        status: 'active',
      };
      await outbox.enqueue(
        'alerting-service',
        KAFKA_TOPICS.ALERT_ESCALATED,
        'alert.escalated',
        'alert',
        result.alert.id,
        event,
        `alert:esc:${result.alert.id}:1`,
        traceparent
      );
      return result;
    };

    const saved = this.hooks.db
      ? await this.hooks.db.withTransaction(async (tx) => {
          const txRepo = new PostgresAlertRepository(tx);
          const txOutbox = new PostgresOutboxStore(tx, { supportsRetryMetadata: true });
          return persistAlert(txRepo, txOutbox);
        })
      : await persistAlert(this.repo, this.outbox);

    if (!saved.created) {
      return this.resumeExistingAlertDispatch(saved.alert, traceparent);
    }

    if (this.hooks.deliveryOrchestrator) {
      const dispatched = await this.hooks.deliveryOrchestrator.dispatchForAlert(
        saved.alert,
        responseToken,
        traceparent
      );
      return {
        alertId: saved.alert.id,
        responseToken,
        responseTokenExpiresAt: saved.alert.responseTokenExpiresAt,
        deduplicated: false,
        deliveries: dispatched.deliveries,
        deliverySummary: dispatched.summary,
      };
    }

    return {
      alertId: saved.alert.id,
      responseToken,
      responseTokenExpiresAt: saved.alert.responseTokenExpiresAt,
      deduplicated: false,
    };
  }

  private async resumeExistingAlertDispatch(
    existing: AlertRecord,
    traceparent?: string
  ): Promise<{
    alertId: string;
    deduplicated: true;
    deliveries?: AlertDeliveryRecord[];
    deliverySummary?: DeliverySummary;
  }> {
    if (!this.hooks.deliveryOrchestrator || existing.status !== 'active') {
      return { alertId: existing.id, deduplicated: true };
    }
    const existingDeliveries = this.hooks.deliveryRepo
      ? await this.hooks.deliveryRepo.listByAlertId(existing.id)
      : [];
    const hasUnfinished =
      existingDeliveries.length === 0 ||
      existingDeliveries.some((d) => d.status === 'queued' && d.attempts === 0);
    if (!hasUnfinished) {
      return {
        alertId: existing.id,
        deduplicated: true,
        deliveries: existingDeliveries,
        deliverySummary: summarizeAlertDeliveries(existingDeliveries),
      };
    }
    const resumed = await this.hooks.deliveryOrchestrator.dispatchForAlert(
      existing,
      undefined,
      traceparent
    );
    return {
      alertId: existing.id,
      deduplicated: true,
      deliveries: resumed.deliveries,
      deliverySummary: resumed.summary,
    };
  }

  /**
   * Idempotently consumes an `anomaly.created` event from Kafka (including manual SOS events).
   * Throws PoisonEventError for invalid payloads (routed straight to DLQ) and
   * TransientEventError for storage/infrastructure failures (retried, then left uncommitted).
   */
  public async handleAnomalyCreatedEvent(
    envelope: EventEnvelope
  ): Promise<{ alertId: string; deduplicated: boolean }> {
    if (envelope.eventType !== 'anomaly.created') {
      throw new PoisonEventError(`Unsupported eventType "${envelope.eventType}" on anomaly.created consumer.`);
    }

    const payload = envelope.payload;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new PoisonEventError('anomaly.created payload must be a JSON object.');
    }

    const record = payload as Record<string, unknown>;
    const userId = typeof record.userId === 'string' ? record.userId.trim() : '';
    const alertType = typeof record.alertType === 'string' ? record.alertType.trim() : '';
    if (!userId || !alertType) {
      throw new PoisonEventError('anomaly.created payload must include non-empty userId and alertType.');
    }

    let alertId: string | undefined;
    if (record.anomalyId !== undefined && record.anomalyId !== null) {
      if (typeof record.anomalyId !== 'string' || !UUID_PATTERN.test(record.anomalyId)) {
        throw new PoisonEventError('anomaly.created payload anomalyId must be a valid UUID when provided.');
      }
      alertId = record.anomalyId;
    }

    let sessionId: string | null = null;
    if (record.sessionId !== undefined && record.sessionId !== null) {
      if (typeof record.sessionId !== 'string') {
        throw new PoisonEventError('anomaly.created payload sessionId must be a string or null.');
      }
      sessionId = record.sessionId;
    }

    const severity = typeof record.severity === 'string' && record.severity.trim() ? record.severity.trim() : 'high';
    const userName =
      typeof record.userName === 'string' && record.userName.trim() ? record.userName.trim() : undefined;

    const parseCoord = (value: unknown, field: string): number | null => {
      if (value === undefined || value === null) return null;
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new PoisonEventError(`anomaly.created payload ${field} must be a finite number or null.`);
      }
      return value;
    };

    const lastLat = parseCoord(record.lastLat, 'lastLat');
    const lastLng = parseCoord(record.lastLng, 'lastLng');

    try {
      const result = await this.triggerAlert(
        {
          alertId,
          idempotencyKey: envelope.idempotencyKey,
          userId,
          userName,
          sessionId,
          alertType,
          severity,
          lastLat,
          lastLng,
        },
        envelope.traceparent
      );
      return { alertId: result.alertId, deduplicated: result.deduplicated };
    } catch (err) {
      if (err instanceof ValidationError) {
        throw new PoisonEventError(err.message);
      }
      if (err instanceof PoisonEventError || err instanceof TransientEventError) {
        throw err;
      }
      throw new TransientEventError(
        err instanceof Error ? err.message : `Transient error handling anomaly.created: ${String(err)}`
      );
    }
  }

  /**
   * Idempotently consumes a `checkin.missed` event from Kafka and creates a real alert
   * targeting the user's chosen contacts in their configured order.
   */
  public async handleCheckinMissedEvent(
    envelope: EventEnvelope
  ): Promise<{ alertId: string; deduplicated: boolean }> {
    if (envelope.eventType !== 'checkin.missed') {
      throw new PoisonEventError(`Unsupported eventType "${envelope.eventType}" on checkin.missed handler.`);
    }
    const payload = envelope.payload;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new PoisonEventError('checkin.missed payload must be a JSON object.');
    }
    const record = payload as Record<string, unknown>;
    const checkinId = typeof record.checkinId === 'string' ? record.checkinId.trim() : '';
    const userId = typeof record.userId === 'string' ? record.userId.trim() : '';
    if (!checkinId || !userId) {
      throw new PoisonEventError('checkin.missed payload must include non-empty checkinId and userId.');
    }
    let alertId: string | undefined;
    if (record.alertId !== undefined && record.alertId !== null) {
      if (typeof record.alertId !== 'string' || !UUID_PATTERN.test(record.alertId)) {
        throw new PoisonEventError('checkin.missed payload alertId must be a valid UUID when provided.');
      }
      alertId = record.alertId;
    }
    const contactIds = Array.isArray(record.contactIds)
      ? record.contactIds.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
      : [];

    try {
      const result = await this.triggerAlert(
        {
          alertId,
          idempotencyKey: envelope.idempotencyKey || `checkin:missed:${checkinId}`,
          userId,
          alertType: 'missed_checkin',
          severity: 'high',
          targetContactIds: contactIds.length > 0 ? contactIds : null,
        },
        envelope.traceparent
      );
      return { alertId: result.alertId, deduplicated: result.deduplicated };
    } catch (err) {
      if (err instanceof ValidationError) throw new PoisonEventError(err.message);
      if (err instanceof PoisonEventError || err instanceof TransientEventError) throw err;
      throw new TransientEventError(
        err instanceof Error ? err.message : `Transient error handling checkin.missed: ${String(err)}`
      );
    }
  }

  /**
   * Idempotently consumes a `checkin.reminder` event and sends a single pre-deadline reminder
   * to the user (preventing duplicate reminders on Kafka redelivery or restarts).
   */
  public async handleCheckinReminderEvent(
    envelope: EventEnvelope
  ): Promise<{ reminded: boolean; deduplicated: boolean }> {
    if (envelope.eventType !== 'checkin.reminder') {
      throw new PoisonEventError(`Unsupported eventType "${envelope.eventType}" on checkin.reminder handler.`);
    }
    const payload = envelope.payload;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new PoisonEventError('checkin.reminder payload must be a JSON object.');
    }
    const record = payload as Record<string, unknown>;
    const checkinId = typeof record.checkinId === 'string' ? record.checkinId.trim() : '';
    const userId = typeof record.userId === 'string' ? record.userId.trim() : '';
    const deadline = typeof record.deadline === 'string' ? record.deadline.trim() : '';
    const message = typeof record.message === 'string' ? record.message : null;
    if (!checkinId || !userId || !deadline) {
      throw new PoisonEventError('checkin.reminder payload must include checkinId, userId, and deadline.');
    }

    if (this.hooks.policyRepo) {
      const claimed = await this.hooks.policyRepo.claimCheckinReminderSent(
        checkinId,
        userId,
        new Date(this.nowMs()).toISOString()
      );
      if (!claimed) {
        return { reminded: false, deduplicated: true };
      }
    }

    if (!this.hooks.deliveryOrchestrator) {
      return { reminded: false, deduplicated: false };
    }

    const res = await this.hooks.deliveryOrchestrator.dispatchCheckinReminder({
      checkinId,
      userId,
      deadline,
      message,
      traceparent: envelope.traceparent,
    });
    return { reminded: res.sent, deduplicated: false };
  }

  /**
   * Idempotently consumes an `identity.duress_detected` event and raises a covert critical alert
   * directly to the user's own trusted contacts with zero visibility on the user's device.
   */
  public async handleDuressDetectedEvent(
    envelope: EventEnvelope
  ): Promise<{ alertId: string; deduplicated: boolean }> {
    if (envelope.eventType !== 'identity.duress_detected') {
      throw new PoisonEventError(
        `Unsupported eventType "${envelope.eventType}" on identity.duress_detected handler.`
      );
    }
    const payload = envelope.payload;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new PoisonEventError('identity.duress_detected payload must be a JSON object.');
    }
    const record = payload as Record<string, unknown>;
    const userId = typeof record.userId === 'string' ? record.userId.trim() : '';
    if (!userId) {
      throw new PoisonEventError('identity.duress_detected payload must include non-empty userId.');
    }
    const userName =
      typeof record.userName === 'string' && record.userName.trim()
        ? record.userName.trim()
        : undefined;

    try {
      const result = await this.triggerAlert(
        {
          idempotencyKey: envelope.idempotencyKey || `duress:${userId}:${envelope.eventId}`,
          userId,
          userName,
          alertType: 'duress_login',
          severity: 'critical',
          isCovert: true,
        },
        envelope.traceparent
      );
      return { alertId: result.alertId, deduplicated: result.deduplicated };
    } catch (err) {
      if (err instanceof ValidationError) throw new PoisonEventError(err.message);
      if (err instanceof PoisonEventError || err instanceof TransientEventError) throw err;
      throw new TransientEventError(
        err instanceof Error ? err.message : `Transient error handling identity.duress_detected: ${String(err)}`
      );
    }
  }

  public async getEscalationPolicy(userId: string): Promise<UserEscalationPolicy> {
    const existing = this.hooks.policyRepo ? await this.hooks.policyRepo.getByUserId(userId) : null;
    if (existing) return existing;
    return {
      userId,
      intervalsSeconds: [
        ...(this.hooks.defaultEscalationIntervalsSeconds ?? DEFAULT_ESCALATION_INTERVALS_SECONDS),
      ],
      contactOrder: [],
      stagedEscalation: Boolean(this.hooks.defaultStagedEscalation),
      reminderLeadSeconds: this.hooks.defaultReminderLeadSeconds ?? 900,
      updatedAt: new Date(this.nowMs()).toISOString(),
    };
  }

  public async updateEscalationPolicy(
    userId: string,
    input: {
      intervalsSeconds?: number[];
      contactOrder?: string[];
      stagedEscalation?: boolean;
      reminderLeadSeconds?: number;
    },
    traceparent?: string
  ): Promise<UserEscalationPolicy> {
    const current = await this.getEscalationPolicy(userId);

    let intervalsSeconds = current.intervalsSeconds;
    if (input.intervalsSeconds !== undefined) {
      if (!Array.isArray(input.intervalsSeconds) || input.intervalsSeconds.length > 10) {
        throw new ValidationError('intervalsSeconds must be an array of at most 10 intervals.');
      }
      for (const sec of input.intervalsSeconds) {
        if (typeof sec !== 'number' || !Number.isInteger(sec) || sec < 5 || sec > 86_400) {
          throw new ValidationError('Each escalation interval must be an integer between 5 and 86400 seconds.');
        }
      }
      intervalsSeconds = [...input.intervalsSeconds];
    }

    let contactOrder = current.contactOrder;
    if (input.contactOrder !== undefined) {
      if (!Array.isArray(input.contactOrder)) {
        throw new ValidationError('contactOrder must be an array of trusted contact IDs.');
      }
      const deduped: string[] = [];
      const seen = new Set<string>();
      for (const id of input.contactOrder) {
        if (typeof id !== 'string' || !id.trim()) {
          throw new ValidationError('Each contactOrder entry must be a non-empty string.');
        }
        const trimmed = id.trim();
        if (!seen.has(trimmed)) {
          seen.add(trimmed);
          deduped.push(trimmed);
        }
      }

      if (deduped.length > 0) {
        if (!this.hooks.targetResolver) {
          throw new ForbiddenError('Contact ownership verification is unavailable.');
        }
        const targets = await this.hooks.targetResolver.resolveForUser(userId, traceparent);
        const owned = new Set(targets.contacts.map((c) => c.id).filter((id): id is string => Boolean(id)));
        if (deduped.some((id) => !owned.has(id))) {
          throw new ForbiddenError('One or more contacts in contactOrder do not belong to your account.');
        }
      }
      contactOrder = deduped;
    }

    let reminderLeadSeconds = current.reminderLeadSeconds;
    if (input.reminderLeadSeconds !== undefined) {
      if (
        typeof input.reminderLeadSeconds !== 'number' ||
        !Number.isInteger(input.reminderLeadSeconds) ||
        input.reminderLeadSeconds < 0 ||
        input.reminderLeadSeconds > 86_400
      ) {
        throw new ValidationError('reminderLeadSeconds must be an integer between 0 and 86400.');
      }
      reminderLeadSeconds = input.reminderLeadSeconds;
    }

    const updated: UserEscalationPolicy = {
      userId,
      intervalsSeconds,
      contactOrder,
      stagedEscalation:
        typeof input.stagedEscalation === 'boolean' ? input.stagedEscalation : current.stagedEscalation,
      reminderLeadSeconds,
      updatedAt: new Date(this.nowMs()).toISOString(),
    };

    if (this.hooks.policyRepo) {
      return this.hooks.policyRepo.upsert(updated);
    }
    return updated;
  }

  public async getPublicEmergencyContext(rawToken: string) {
    const alert = await this.repo.findByResponseTokenHash(hashResponseToken(rawToken));
    if (!alert) throw new NotFoundError('Response link not found or expired.');
    if (alert.status === 'resolved') {
      throw new GoneError('This alert has already been resolved and this response link is no longer active.');
    }
    if (alert.responseTokenExpiresAt && Date.parse(alert.responseTokenExpiresAt) <= this.nowMs()) {
      throw new GoneError('Response link has expired.');
    }
    return {
      alertId: alert.id,
      userName: alert.userName,
      alertType: alert.alertType,
      severity: alert.severity,
      status: alert.status,
      triggeredAt: alert.createdAt,
      expiresAt: alert.responseTokenExpiresAt,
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

    if (alert.status === 'resolved') {
      throw new ConflictError('Alert has already been resolved and cannot be modified by a stale response token.');
    }

    const nowMs = this.nowMs();
    const nowIso = new Date(nowMs).toISOString();
    if (alert.responseTokenExpiresAt && Date.parse(alert.responseTokenExpiresAt) <= nowMs) {
      throw new GoneError('Response token has expired.');
    }

    const targetStatus: 'acknowledged' | 'manual_handoff_requested' =
      outcome === 'called_emergency' ? 'manual_handoff_requested' : 'acknowledged';

    const applyAck = async (
      repo: AlertRepository,
      outbox: OutboxStore
    ): Promise<AlertRecord | null> => {
      const updated = await repo.acknowledgeIfMutable(alert.id, targetStatus, nowIso);
      if (!updated) return null;
      await outbox.enqueue(
        'alerting-service',
        KAFKA_TOPICS.ALERT_ESCALATED,
        'alert.acknowledged',
        'alert',
        updated.id,
        {
          alertId: updated.id,
          userId: updated.userId,
          sessionId: updated.sessionId,
          alertType: updated.alertType,
          severity: updated.severity,
          escalationLevel: updated.escalationLevel,
          status: updated.status,
        },
        `alert:ack:${updated.id}:${targetStatus}`,
        traceparent
      );
      return updated;
    };

    const updated = this.hooks.db
      ? await this.hooks.db.withTransaction(async (tx) => {
          const txRepo = new PostgresAlertRepository(tx);
          const txOutbox = new PostgresOutboxStore(tx, { supportsRetryMetadata: true });
          return applyAck(txRepo, txOutbox);
        })
      : await applyAck(this.repo, this.outbox);

    if (!updated) {
      const latest = await this.repo.findById(alert.id);
      if (latest?.status === 'resolved') {
        throw new ConflictError(
          'Alert has already been resolved and cannot be modified by a stale response token.'
        );
      }
      throw new GoneError('Response token has expired.');
    }

    return { status: updated.status };
  }

  private async attachDeliveries(alerts: AlertRecord[]): Promise<AlertWithDeliveries[]> {
    if (!this.hooks.deliveryRepo || alerts.length === 0) {
      return alerts.map((a) => ({
        ...a,
        deliveries: [],
        deliverySummary: summarizeAlertDeliveries([]),
      }));
    }
    const deliveryMap = await this.hooks.deliveryRepo.listByAlertIds(alerts.map((a) => a.id));
    return alerts.map((a) => {
      const deliveries = deliveryMap.get(a.id) ?? [];
      return {
        ...a,
        deliveries,
        deliverySummary: summarizeAlertDeliveries(deliveries),
      };
    });
  }

  public async listUserAlerts(
    userId: string,
    options?: ListAlertsOptions
  ): Promise<AlertWithDeliveries[]> {
    const limit = Math.min(Math.max(Math.trunc(options?.limit ?? 100) || 100, 1), 100);
    const alerts = await this.repo.listByUser(userId, {
      ...options,
      includeCovert: Boolean(options?.includeCovert),
      limit,
    });
    return this.attachDeliveries(alerts.slice(0, limit));
  }

  public async listUserAlertsPage(
    userId: string,
    options?: ListAlertsOptions
  ): Promise<CursorPage<AlertWithDeliveries>> {
    const limit = Math.min(Math.max(Math.trunc(options?.limit ?? 25) || 25, 1), 100);
    const rows = await this.repo.listByUser(userId, {
      ...options,
      includeCovert: Boolean(options?.includeCovert),
      limit,
    });
    const page = buildCursorPage(rows, limit, (a) => ({ ts: a.createdAt, id: a.id }));
    return {
      items: await this.attachDeliveries(page.items),
      meta: page.meta,
    };
  }

  public async getUserAlert(
    userId: string,
    alertId: string,
    options?: { includeCovert?: boolean }
  ): Promise<AlertWithDeliveries> {
    const alert = await this.repo.findById(alertId);
    if (!alert || alert.userId !== userId || (!options?.includeCovert && alert.isCovert)) {
      throw new NotFoundError('Alert not found.');
    }
    const deliveries = this.hooks.deliveryRepo
      ? await this.hooks.deliveryRepo.listByAlertId(alert.id)
      : [];
    return {
      ...alert,
      deliveries,
      deliverySummary: summarizeAlertDeliveries(deliveries),
    };
  }

  public async listAlertDeliveries(
    userId: string,
    alertId: string
  ): Promise<{ alertId: string; deliveries: AlertDeliveryRecord[]; deliverySummary: DeliverySummary }> {
    const alert = await this.getUserAlert(userId, alertId);
    return {
      alertId: alert.id,
      deliveries: alert.deliveries,
      deliverySummary: alert.deliverySummary,
    };
  }

  public async processDeliveryReceipt(receipt: DeliveryReceiptInput) {
    if (!this.hooks.deliveryOrchestrator) {
      return { updated: false, delivery: null };
    }
    return this.hooks.deliveryOrchestrator.processDeliveryReceipt(receipt);
  }

  public async markRead(userId: string, alertId: string) {
    const alert = await this.getUserAlert(userId, alertId);
    alert.isRead = true;
    await this.repo.update(alert);
    return alert;
  }

  public async resolveAlert(userId: string, alertId: string, traceparent?: string) {
    const existing = await this.getUserAlert(userId, alertId);
    const nowIso = new Date(this.nowMs()).toISOString();

    const applyResolve = async (
      repo: AlertRepository,
      outbox: OutboxStore
    ): Promise<AlertRecord> => {
      const resolved = await repo.resolveAlertState(existing.id, nowIso);
      if (!resolved) throw new NotFoundError('Alert not found.');
      await outbox.enqueue(
        'alerting-service',
        KAFKA_TOPICS.ALERT_ESCALATED,
        'alert.resolved',
        'alert',
        resolved.id,
        {
          alertId: resolved.id,
          userId: resolved.userId,
          sessionId: resolved.sessionId,
          alertType: resolved.alertType,
          severity: resolved.severity,
          escalationLevel: resolved.escalationLevel,
          status: 'resolved',
        },
        `alert:resolve:${resolved.id}`,
        traceparent
      );
      return resolved;
    };

    const resolved = this.hooks.db
      ? await this.hooks.db.withTransaction(async (tx) => {
          const txRepo = new PostgresAlertRepository(tx);
          const txOutbox = new PostgresOutboxStore(tx, { supportsRetryMetadata: true });
          return applyResolve(txRepo, txOutbox);
        })
      : await applyResolve(this.repo, this.outbox);

    return {
      ...resolved,
      deliveries: existing.deliveries,
      deliverySummary: existing.deliverySummary,
    };
  }

  public async deleteAlert(userId: string, alertId: string) {
    const deleted = await this.repo.deleteByIdForUser(userId, alertId);
    if (!deleted) throw new NotFoundError('Alert not found.');
  }

  public async listAlertsForAdmin(
    options: AdminListAlertsOptions & { readonly includeLocation?: boolean } = {}
  ) {
    const limit = Math.min(Math.max(Math.trunc(options.limit ?? 20) || 20, 1), 100);
    const includeLocation = Boolean(options.includeLocation);
    const [rows, total] = await Promise.all([
      this.repo.listAllAlerts({
        status: options.status,
        userId: options.userId,
        includeCovert: options.includeCovert ?? true,
        limit,
        cursor: options.cursor,
      }),
      this.repo.countAlerts({
        status: options.status,
        userId: options.userId,
        includeCovert: options.includeCovert ?? true,
      }),
    ]);
    const page = buildCursorPage(rows, limit, (a) => ({ ts: a.createdAt, id: a.id }));
    const enriched = await this.attachDeliveries(page.items);
    const items = enriched.map((a) => ({
      id: a.id,
      userId: a.userId,
      userName: a.userName,
      sessionId: a.sessionId,
      alertType: a.alertType,
      triggerType: a.alertType,
      severity: a.severity,
      status: a.status,
      escalationLevel: a.escalationLevel,
      maxEscalationLevel: a.maxEscalationLevel,
      nextEscalationAt: a.nextEscalationAt,
      lastEscalatedAt: a.lastEscalatedAt,
      isCovert: a.isCovert,
      isRead: a.isRead,
      createdAt: a.createdAt,
      resolvedAt: a.resolvedAt,
      lastLat: includeLocation ? a.lastLat : null,
      lastLng: includeLocation ? a.lastLng : null,
      locationRedacted: !includeLocation,
      ...(!includeLocation ? { locationAccessDeniedReason: 'role_restricted' } : {}),
      deliveries: a.deliveries,
      deliverySummary: a.deliverySummary,
    }));
    return {
      items,
      meta: {
        ...page.meta,
        total,
      },
    };
  }

  public async getAlertForAdmin(alertId: string, includeLocation = false) {
    const a = await this.repo.findById(alertId);
    if (!a) {
      throw new NotFoundError('Alert not found.');
    }
    return {
      id: a.id,
      userId: a.userId,
      sessionId: a.sessionId,
      alertType: a.alertType,
      severity: a.severity,
      status: a.status,
      createdAt: a.createdAt,
      lastLat: includeLocation ? a.lastLat : null,
      lastLng: includeLocation ? a.lastLng : null,
      locationRedacted: !includeLocation,
    };
  }

  public async resolveAlertForAdmin(
    alertId: string,
    actorId: string,
    note?: string,
    traceparent?: string
  ) {
    const existing = await this.repo.findById(alertId);
    if (!existing) throw new NotFoundError('Alert not found.');
    const nowIso = new Date(this.nowMs()).toISOString();

    const applyResolve = async (
      repo: AlertRepository,
      outbox: OutboxStore
    ): Promise<AlertRecord> => {
      const resolved = await repo.resolveAlertState(existing.id, nowIso);
      if (!resolved) throw new NotFoundError('Alert not found.');
      await outbox.enqueue(
        'alerting-service',
        KAFKA_TOPICS.ALERT_ESCALATED,
        'alert.resolved',
        'alert',
        resolved.id,
        {
          alertId: resolved.id,
          userId: resolved.userId,
          sessionId: resolved.sessionId,
          alertType: resolved.alertType,
          severity: resolved.severity,
          escalationLevel: resolved.escalationLevel,
          status: 'resolved',
          resolvedByAdminId: actorId,
          note: note ?? null,
        },
        `alert:admin-resolve:${resolved.id}`,
        traceparent
      );
      return resolved;
    };

    const resolved = this.hooks.db
      ? await this.hooks.db.withTransaction(async (tx) => {
          const txRepo = new PostgresAlertRepository(tx);
          const txOutbox = new PostgresOutboxStore(tx, { supportsRetryMetadata: true });
          return applyResolve(txRepo, txOutbox);
        })
      : await applyResolve(this.repo, this.outbox);

    const deliveries = this.hooks.deliveryRepo
      ? await this.hooks.deliveryRepo.listByAlertId(resolved.id)
      : [];
    return {
      id: resolved.id,
      userId: resolved.userId,
      userName: resolved.userName,
      sessionId: resolved.sessionId,
      alertType: resolved.alertType,
      triggerType: resolved.alertType,
      severity: resolved.severity,
      status: resolved.status,
      escalationLevel: resolved.escalationLevel,
      maxEscalationLevel: resolved.maxEscalationLevel,
      isCovert: resolved.isCovert,
      isRead: resolved.isRead,
      createdAt: resolved.createdAt,
      resolvedAt: resolved.resolvedAt,
      deliveries,
      deliverySummary: summarizeAlertDeliveries(deliveries),
    };
  }

  public async listActiveEscalationsForAdmin(
    options: { readonly limit?: number; readonly cursor?: string | null; readonly includeLocation?: boolean } = {}
  ) {
    const limit = Math.min(Math.max(Math.trunc(options.limit ?? 50) || 50, 1), 100);
    const includeLocation = Boolean(options.includeLocation);
    const [rows, total] = await Promise.all([
      this.repo.listActiveEscalations({ limit, cursor: options.cursor }),
      this.repo.countActiveEscalations(),
    ]);
    const page = buildCursorPage(rows, limit, (a) => ({ ts: a.createdAt, id: a.id }));
    const enriched = await this.attachDeliveries(page.items);
    const items = enriched.map((a) => {
      const latestDelivery =
        a.deliveries.length > 0 ? a.deliveries[a.deliveries.length - 1]! : null;
      return {
        id: a.id,
        alertId: a.id,
        userId: a.userId,
        userName: a.userName,
        sessionId: a.sessionId,
        alertType: a.alertType,
        severity: a.severity,
        status: a.status,
        level: a.escalationLevel,
        escalationLevel: a.escalationLevel,
        maxEscalationLevel: a.maxEscalationLevel,
        nextEscalationAt: a.nextEscalationAt,
        lastEscalatedAt: a.lastEscalatedAt,
        channel: latestDelivery?.channel ?? null,
        deliveryStatus: latestDelivery?.status ?? a.deliverySummary.overallStatus,
        createdAt: a.createdAt,
        lastLat: includeLocation ? a.lastLat : null,
        lastLng: includeLocation ? a.lastLng : null,
        locationRedacted: !includeLocation,
        ...(!includeLocation ? { locationAccessDeniedReason: 'role_restricted' } : {}),
        deliverySummary: a.deliverySummary,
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

  public async forceEscalateAlertForAdmin(
    alertId: string,
    actorId: string,
    traceparent?: string
  ) {
    const existing = await this.repo.findById(alertId);
    if (!existing) throw new NotFoundError('Alert not found.');
    if (existing.status === 'resolved') {
      throw new ConflictError('Cannot escalate a resolved alert.');
    }
    const nowIso = new Date(this.nowMs()).toISOString();
    const nextLevel = Math.min(existing.escalationLevel + 1, Math.max(existing.maxEscalationLevel, existing.escalationLevel + 1));
    const intervals = existing.escalationIntervalsSeconds;
    const nextIntervalSec =
      nextLevel < existing.maxEscalationLevel
        ? (intervals[nextLevel - 1] ?? intervals[intervals.length - 1] ?? null)
        : null;
    const nextEscalationAt =
      nextIntervalSec && nextIntervalSec > 0
        ? new Date(this.nowMs() + nextIntervalSec * 1000).toISOString()
        : null;

    const updated: AlertRecord = {
      ...existing,
      status: 'active',
      escalationLevel: nextLevel,
      maxEscalationLevel: Math.max(existing.maxEscalationLevel, nextLevel),
      lastEscalatedAt: nowIso,
      nextEscalationAt,
    };

    const persistEscalation = async (repo: AlertRepository, outbox: OutboxStore) => {
      await repo.update(updated);
      await outbox.enqueue(
        'alerting-service',
        KAFKA_TOPICS.ALERT_ESCALATED,
        'alert.escalated',
        'alert',
        updated.id,
        {
          alertId: updated.id,
          userId: updated.userId,
          sessionId: updated.sessionId,
          alertType: updated.alertType,
          severity: updated.severity,
          escalationLevel: updated.escalationLevel,
          status: updated.status,
          escalatedByAdminId: actorId,
        },
        `alert:admin-esc:${updated.id}:${updated.escalationLevel}:${Date.parse(nowIso)}`,
        traceparent
      );
    };

    if (this.hooks.db) {
      await this.hooks.db.withTransaction(async (tx) => {
        const txRepo = new PostgresAlertRepository(tx);
        const txOutbox = new PostgresOutboxStore(tx, { supportsRetryMetadata: true });
        await persistEscalation(txRepo, txOutbox);
      });
    } else {
      await persistEscalation(this.repo, this.outbox);
    }

    return {
      alertId: updated.id,
      userId: updated.userId,
      status: updated.status,
      escalationLevel: updated.escalationLevel,
      maxEscalationLevel: updated.maxEscalationLevel,
      lastEscalatedAt: updated.lastEscalatedAt,
      nextEscalationAt: updated.nextEscalationAt,
    };
  }
}
