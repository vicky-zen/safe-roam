import crypto from 'node:crypto';
import {
  KAFKA_TOPICS,
  PostgresOutboxStore,
  type CheckinMissedPayload,
  type CheckinReminderPayload,
  type OutboxFlushResult,
  type OutboxStore,
  type SqlExecutor,
} from '@saferoam/contracts';
import type { Checkin, JourneyRepository } from '../domain/models.js';
import { PostgresJourneyRepository } from '../infrastructure/repositories.js';

export interface ContactOwnershipVerifier {
  listOwnedContactIds(userId: string, traceparent?: string): Promise<Set<string>>;
}

export interface HttpIdentityContactVerifierOptions {
  readonly identityServiceUrl: string;
  readonly internalAuthSecret: string;
  readonly timeoutMs?: number;
  readonly fetchImpl?: typeof fetch;
}

/**
 * Verifies against identity-service that every contactId attached to a scheduled
 * check-in belongs to the authenticated user's own active trusted contacts.
 */
export class HttpIdentityContactVerifier implements ContactOwnershipVerifier {
  private readonly baseUrl: string;
  private readonly internalAuthSecret: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: HttpIdentityContactVerifierOptions) {
    this.baseUrl = options.identityServiceUrl.replace(/\/+$/, '');
    this.internalAuthSecret = options.internalAuthSecret;
    this.timeoutMs = options.timeoutMs ?? 5_000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  public async listOwnedContactIds(userId: string, traceparent?: string): Promise<Set<string>> {
    const headers: Record<string, string> = {
      'x-saferoam-internal-token': this.internalAuthSecret,
    };
    if (traceparent) {
      headers.traceparent = traceparent;
    }

    const url = `${this.baseUrl}/internal/v1/contacts/${encodeURIComponent(userId)}`;
    const res = await this.fetchImpl(url, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) {
      throw new Error(`Identity service contact ownership lookup failed (HTTP ${res.status}).`);
    }
    const json = (await res.json()) as {
      data?: Array<{ id?: string; isActive?: boolean }>;
    };
    const ids = new Set<string>();
    for (const contact of json.data ?? []) {
      if (typeof contact.id === 'string' && contact.id.trim() && contact.isActive !== false) {
        ids.add(contact.id.trim());
      }
    }
    return ids;
  }
}

export interface CheckinSchedulerOptions {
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

export interface CheckinSchedulerTickResult {
  readonly remindersClaimed: number;
  readonly missedClaimed: number;
}

export interface CheckinSchedulerStats {
  readonly ticksTotal: number;
  readonly remindersSentTotal: number;
  readonly missedDetectedTotal: number;
}

/**
 * Multi-replica safe, restart-resilient scheduled check-in worker.
 * Uses PostgreSQL FOR UPDATE SKIP LOCKED + transactional outbox writes so concurrent
 * replicas never double-remind or double-escalate, and crashes never drop due check-ins.
 */
export class CheckinSchedulerWorker {
  private readonly now: () => number;
  private readonly pollIntervalMs: number;
  private readonly batchSize: number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private inflight: Promise<CheckinSchedulerTickResult> | null = null;
  private readonly stats = {
    ticksTotal: 0,
    remindersSentTotal: 0,
    missedDetectedTotal: 0,
  };

  constructor(
    private readonly repo: JourneyRepository,
    private readonly outbox: OutboxStore,
    private readonly options: CheckinSchedulerOptions = {}
  ) {
    this.now = options.now ?? (() => Date.now());
    this.pollIntervalMs = Math.max(50, options.pollIntervalMs ?? 5_000);
    this.batchSize = Math.max(1, options.batchSize ?? 25);
  }

  public isRunning(): boolean {
    return this.running;
  }

  public getStats(): CheckinSchedulerStats {
    return { ...this.stats };
  }

  private async enqueueReminder(outbox: OutboxStore, checkin: Checkin, nowIso: string): Promise<void> {
    const payload: CheckinReminderPayload = {
      checkinId: checkin.id,
      userId: checkin.userId,
      deadline: checkin.deadline,
      reminderAt: checkin.reminderAt ?? nowIso,
      message: checkin.message,
    };
    await outbox.enqueue(
      'journey-service',
      KAFKA_TOPICS.CHECKIN_REMINDER,
      'checkin.reminder',
      'checkin',
      checkin.id,
      payload,
      `checkin:reminder:${checkin.id}`
    );
  }

  private async enqueueMissed(outbox: OutboxStore, checkin: Checkin): Promise<void> {
    const alertId = checkin.escalatedAlertId ?? crypto.randomUUID();
    const payload: CheckinMissedPayload = {
      checkinId: checkin.id,
      alertId,
      userId: checkin.userId,
      deadline: checkin.deadline,
      message: checkin.message,
      contactIds: [...checkin.contactIds],
    };
    await outbox.enqueue(
      'journey-service',
      KAFKA_TOPICS.CHECKIN_MISSED,
      'checkin.missed',
      'checkin',
      checkin.id,
      payload,
      `checkin:missed:${checkin.id}`
    );
  }

  public async tick(): Promise<CheckinSchedulerTickResult> {
    if (this.inflight) return this.inflight;
    this.inflight = this.runTickInternal().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private async runTickInternal(): Promise<CheckinSchedulerTickResult> {
    this.stats.ticksTotal += 1;
    const nowIso = new Date(this.now()).toISOString();

    let reminders: Checkin[];
    let missed: Checkin[];

    if (this.options.db) {
      const result = await this.options.db.withTransaction(async (tx) => {
        const txRepo = new PostgresJourneyRepository(tx);
        const txOutbox = new PostgresOutboxStore(tx, { supportsRetryMetadata: true });
        const claimedReminders = await txRepo.claimDueReminders(nowIso, this.batchSize);
        for (const checkin of claimedReminders) {
          await this.enqueueReminder(txOutbox, checkin, nowIso);
        }
        const claimedMissed = await txRepo.claimDueMissedCheckins(nowIso, this.batchSize);
        for (const checkin of claimedMissed) {
          await this.enqueueMissed(txOutbox, checkin);
        }
        return { claimedReminders, claimedMissed };
      });
      reminders = result.claimedReminders;
      missed = result.claimedMissed;
    } else {
      reminders = await this.repo.claimDueReminders(nowIso, this.batchSize);
      for (const checkin of reminders) {
        await this.enqueueReminder(this.outbox, checkin, nowIso);
      }
      missed = await this.repo.claimDueMissedCheckins(nowIso, this.batchSize);
      for (const checkin of missed) {
        await this.enqueueMissed(this.outbox, checkin);
      }
    }

    this.stats.remindersSentTotal += reminders.length;
    this.stats.missedDetectedTotal += missed.length;

    if (reminders.length > 0 || missed.length > 0) {
      this.options.logger?.info('Processed scheduled check-ins', {
        remindersClaimed: reminders.length,
        missedClaimed: missed.length,
      });
      if (this.options.flushOutbox) {
        await this.options.flushOutbox().catch((err) => {
          this.options.logger?.warn('Outbox flush after check-in scheduler tick failed; will retry', {
            error: err instanceof Error ? err.message : String(err),
          });
        });
      }
    }

    return {
      remindersClaimed: reminders.length,
      missedClaimed: missed.length,
    };
  }

  public start(): void {
    if (this.running) return;
    this.running = true;
    this.timer = setInterval(() => {
      void this.tick().catch((err) => {
        this.options.logger?.error('Check-in scheduler tick failed', {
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
