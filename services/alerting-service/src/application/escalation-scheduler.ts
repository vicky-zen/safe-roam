import {
  KAFKA_TOPICS,
  PostgresOutboxStore,
  type AlertEscalatedPayload,
  type OutboxFlushResult,
  type OutboxStore,
  type SqlExecutor,
} from '@saferoam/contracts';
import type { AlertRecord, AlertRepository } from '../domain/models.js';
import { PostgresAlertRepository } from '../infrastructure/repositories.js';
import type { AlertDeliveryOrchestrator } from './delivery.service.js';

export interface AlertEscalationSchedulerOptions {
  readonly db?: SqlExecutor;
  readonly flushOutbox?: () => Promise<OutboxFlushResult & { readonly lastError?: string }>;
  readonly now?: () => number;
  readonly pollIntervalMs?: number;
  readonly batchSize?: number;
  readonly logger?: {
    info: (msg: string, fields?: Record<string, unknown>) => void;
    warn: (msg: string, fields?: Record<string, unknown>) => void;
    error: (msg: string, fields?: Record<string, unknown>) => void;
  };
}

export interface AlertEscalationTickResult {
  readonly escalatedCount: number;
  readonly escalatedAlertIds: string[];
}

export interface AlertEscalationSchedulerStats {
  readonly ticksTotal: number;
  readonly escalationsTriggeredTotal: number;
}

/**
 * Multi-replica safe, restart-resilient unanswered alert escalation scheduler.
 * Claims due active alerts atomically (FOR UPDATE SKIP LOCKED in PostgreSQL) and
 * writes alert.escalated outbox events in the same transaction before dispatching
 * follow-up notifications for the new escalation level.
 */
export class AlertEscalationScheduler {
  private readonly now: () => number;
  private readonly pollIntervalMs: number;
  private readonly batchSize: number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private inflight: Promise<AlertEscalationTickResult> | null = null;
  private readonly stats = {
    ticksTotal: 0,
    escalationsTriggeredTotal: 0,
  };

  constructor(
    private readonly alertRepo: AlertRepository,
    private readonly outbox: OutboxStore,
    private readonly deliveryOrchestrator: AlertDeliveryOrchestrator | null,
    private readonly options: AlertEscalationSchedulerOptions = {}
  ) {
    this.now = options.now ?? (() => Date.now());
    this.pollIntervalMs = Math.max(50, options.pollIntervalMs ?? 5_000);
    this.batchSize = Math.max(1, options.batchSize ?? 25);
  }

  public isRunning(): boolean {
    return this.running;
  }

  public getStats(): AlertEscalationSchedulerStats {
    return { ...this.stats };
  }

  private async enqueueEscalationEvent(outbox: OutboxStore, alert: AlertRecord): Promise<void> {
    const payload: AlertEscalatedPayload = {
      alertId: alert.id,
      userId: alert.userId,
      sessionId: alert.sessionId,
      alertType: alert.alertType,
      severity: alert.severity,
      escalationLevel: alert.escalationLevel,
      status: alert.status,
    };
    await outbox.enqueue(
      'alerting-service',
      KAFKA_TOPICS.ALERT_ESCALATED,
      'alert.escalated',
      'alert',
      alert.id,
      payload,
      `alert:esc:${alert.id}:${alert.escalationLevel}`
    );
  }

  public async tick(): Promise<AlertEscalationTickResult> {
    if (this.inflight) return this.inflight;
    this.inflight = this.runTickInternal().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private async runTickInternal(): Promise<AlertEscalationTickResult> {
    this.stats.ticksTotal += 1;
    const nowIso = new Date(this.now()).toISOString();

    let claimed: AlertRecord[];
    if (this.options.db) {
      claimed = await this.options.db.withTransaction(async (tx) => {
        const txRepo = new PostgresAlertRepository(tx);
        const txOutbox = new PostgresOutboxStore(tx, { supportsRetryMetadata: true });
        const due = await txRepo.claimDueEscalations(nowIso, this.batchSize);
        for (const alert of due) {
          await this.enqueueEscalationEvent(txOutbox, alert);
        }
        return due;
      });
    } else {
      claimed = await this.alertRepo.claimDueEscalations(nowIso, this.batchSize);
      for (const alert of claimed) {
        await this.enqueueEscalationEvent(this.outbox, alert);
      }
    }

    if (claimed.length > 0) {
      this.stats.escalationsTriggeredTotal += claimed.length;
      for (const alert of claimed) {
        this.options.logger?.info('Escalating unanswered alert', {
          alertId: alert.id,
          userId: alert.userId,
          escalationLevel: alert.escalationLevel,
          maxEscalationLevel: alert.maxEscalationLevel,
          nextEscalationAt: alert.nextEscalationAt,
        });
        if (this.deliveryOrchestrator) {
          await this.deliveryOrchestrator
            .dispatchEscalationLevel(alert, alert.escalationLevel)
            .catch((err) => {
              this.options.logger?.error('Alert escalation delivery dispatch failed', {
                alertId: alert.id,
                escalationLevel: alert.escalationLevel,
                error: err instanceof Error ? err.message : String(err),
              });
            });
        }
      }

      if (this.options.flushOutbox) {
        await this.options.flushOutbox().catch((err) => {
          this.options.logger?.warn('Outbox flush after alert escalation failed; will retry', {
            error: err instanceof Error ? err.message : String(err),
          });
        });
      }
    }

    return {
      escalatedCount: claimed.length,
      escalatedAlertIds: claimed.map((a) => a.id),
    };
  }

  public start(): void {
    if (this.running) return;
    this.running = true;
    this.timer = setInterval(() => {
      void this.tick().catch((err) => {
        this.options.logger?.error('Alert escalation scheduler tick failed', {
          error: err instanceof Error ? err.message : String(err),
        });
      });
    }, this.pollIntervalMs);
    this.timer.unref?.();
  }

  public stop(): void {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
