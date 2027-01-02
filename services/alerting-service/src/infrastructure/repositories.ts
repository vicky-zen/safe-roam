import { decodeCursor, type DeadLetterEnvelope, type SqlExecutor } from '@saferoam/contracts';
import type {
  AdminListAlertsOptions,
  AlertDeliveryRecord,
  AlertDeliveryRepository,
  AlertRecord,
  AlertRepository,
  AlertStatus,
  DeadLetterRepository,
  DeliveryChannel,
  DeliveryStatus,
  EscalationPolicyRepository,
  ListAlertsOptions,
  UserEscalationPolicy,
} from '../domain/models.js';

interface AlertRow {
  id: string;
  idempotency_key: string;
  user_id: string;
  user_name: string;
  session_id: string | null;
  alert_type: string;
  severity: string;
  status: AlertStatus;
  escalation_level: number;
  max_escalation_level?: number;
  next_escalation_at?: string | null;
  last_escalated_at?: string | null;
  escalation_intervals_seconds?: number[] | string;
  target_contact_ids?: string[] | string | null;
  staged_escalation?: boolean;
  last_lat: string | null;
  last_lng: string | null;
  response_token_hash: string;
  response_token_expires_at?: string | null;
  is_covert?: boolean;
  is_read: boolean;
  created_at: string;
  resolved_at: string | null;
}

interface DeadLetterRow {
  dlq_id: string;
  original_topic: string;
  dead_letter_topic: string;
  source_service: string;
  consumer_group: string | null;
  partition_key: string;
  idempotency_key: string | null;
  reason: string;
  attempts: number;
  raw_value: string;
  failed_at: string;
}

interface AlertDeliveryRow {
  id: string;
  alert_id: string;
  contact_id: string | null;
  contact_name: string;
  channel: DeliveryChannel;
  destination: string;
  provider: string;
  status: DeliveryStatus;
  escalation_level?: number;
  attempts: number;
  max_attempts: number;
  provider_message_id: string | null;
  failure_reason: string | null;
  fallback_from_delivery_id: string | null;
  next_attempt_at: string;
  last_attempt_at: string | null;
  sent_at: string | null;
  delivered_at: string | null;
  created_at: string;
  updated_at: string;
}

interface EscalationPolicyRow {
  user_id: string;
  intervals_seconds: number[] | string;
  contact_order: string[] | string;
  staged_escalation: boolean;
  reminder_lead_seconds: number;
  updated_at: string;
}

function parseJsonArray<T>(val: T[] | string | null | undefined, fallback: T[]): T[] {
  if (Array.isArray(val)) return [...val];
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? (parsed as T[]) : [...fallback];
    } catch {
      return [...fallback];
    }
  }
  return [...fallback];
}

function computeNextEscalationAt(
  nowIso: string,
  nextLevel: number,
  maxLevel: number,
  intervalsSeconds: readonly number[]
): string | null {
  if (nextLevel >= maxLevel) return null;
  // Level 1->2 uses intervals[0], Level 2->3 uses intervals[1], so after reaching nextLevel,
  // the next interval index is nextLevel - 1.
  const idx = nextLevel - 1;
  const intervalSec = intervalsSeconds[idx] ?? intervalsSeconds[intervalsSeconds.length - 1];
  if (!intervalSec || intervalSec <= 0) return null;
  return new Date(Date.parse(nowIso) + intervalSec * 1000).toISOString();
}

function mapDeliveryRow(r: AlertDeliveryRow): AlertDeliveryRecord {
  return {
    id: r.id,
    alertId: r.alert_id,
    contactId: r.contact_id,
    contactName: r.contact_name,
    channel: r.channel,
    destination: r.destination,
    provider: r.provider,
    status: r.status,
    escalationLevel: r.escalation_level ?? 1,
    attempts: r.attempts,
    maxAttempts: r.max_attempts,
    providerMessageId: r.provider_message_id,
    failureReason: r.failure_reason,
    fallbackFromDeliveryId: r.fallback_from_delivery_id,
    nextAttemptAt: r.next_attempt_at,
    lastAttemptAt: r.last_attempt_at,
    sentAt: r.sent_at,
    deliveredAt: r.delivered_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function mapAlertRow(r: AlertRow): AlertRecord {
  const intervals = parseJsonArray<number>(r.escalation_intervals_seconds, [120, 300]);
  const targetContacts =
    r.target_contact_ids === null || r.target_contact_ids === undefined
      ? null
      : parseJsonArray<string>(r.target_contact_ids, []);
  return {
    id: r.id,
    idempotencyKey: r.idempotency_key,
    userId: r.user_id,
    userName: r.user_name,
    sessionId: r.session_id,
    alertType: r.alert_type,
    severity: r.severity,
    status: r.status,
    escalationLevel: r.escalation_level,
    maxEscalationLevel: r.max_escalation_level ?? 1 + intervals.length,
    nextEscalationAt: r.next_escalation_at ?? null,
    lastEscalatedAt: r.last_escalated_at ?? null,
    escalationIntervalsSeconds: intervals,
    targetContactIds: targetContacts,
    stagedEscalation: Boolean(r.staged_escalation),
    lastLat: r.last_lat,
    lastLng: r.last_lng,
    responseTokenHash: r.response_token_hash,
    responseTokenExpiresAt:
      r.response_token_expires_at ??
      (r.resolved_at ?? new Date(Date.parse(r.created_at) + 86_400_000).toISOString()),
    isCovert: Boolean(r.is_covert),
    isRead: r.is_read,
    createdAt: r.created_at,
    resolvedAt: r.resolved_at,
  };
}

export class PostgresAlertRepository implements AlertRepository {
  constructor(private readonly db: SqlExecutor) {}

  public async findByIdempotencyKey(key: string): Promise<AlertRecord | null> {
    const res = await this.db.query<AlertRow>(
      `SELECT * FROM alerts WHERE idempotency_key = $1 LIMIT 1`,
      [key]
    );
    return res.rows[0] ? mapAlertRow(res.rows[0]) : null;
  }

  public async findById(id: string): Promise<AlertRecord | null> {
    const res = await this.db.query<AlertRow>(`SELECT * FROM alerts WHERE id = $1 LIMIT 1`, [id]);
    return res.rows[0] ? mapAlertRow(res.rows[0]) : null;
  }

  public async findByResponseTokenHash(tokenHash: string): Promise<AlertRecord | null> {
    const res = await this.db.query<AlertRow>(
      `SELECT * FROM alerts WHERE response_token_hash = $1 LIMIT 1`,
      [tokenHash]
    );
    return res.rows[0] ? mapAlertRow(res.rows[0]) : null;
  }

  public async listByUser(userId: string, options?: ListAlertsOptions): Promise<AlertRecord[]> {
    const limit = Math.min(Math.max(Math.trunc(options?.limit ?? 25) || 25, 1), 100);
    const params: unknown[] = [userId];
    const clauses: string[] = ['user_id = $1'];
    if (!options?.includeCovert) {
      clauses.push('is_covert = FALSE');
    }
    if (options?.status) {
      params.push(options.status);
      clauses.push(`status = $${params.length}`);
    }
    if (options?.cursor) {
      const cur = decodeCursor(options.cursor);
      params.push(cur.ts, cur.id);
      clauses.push(`(created_at, id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
    }
    params.push(limit + 1);
    const res = await this.db.query<AlertRow>(
      `SELECT * FROM alerts WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC, id DESC LIMIT $${params.length}`,
      params
    );
    return res.rows.map(mapAlertRow);
  }

  public async listAllAlerts(options?: AdminListAlertsOptions): Promise<AlertRecord[]> {
    const limit = Math.min(Math.max(Math.trunc(options?.limit ?? 20) || 20, 1), 100);
    const params: unknown[] = [];
    const clauses: string[] = [];
    if (!options?.includeCovert) {
      clauses.push('is_covert = FALSE');
    }
    if (options?.userId) {
      params.push(options.userId);
      clauses.push(`user_id = $${params.length}`);
    }
    if (options?.status) {
      params.push(options.status);
      clauses.push(`status = $${params.length}`);
    }
    if (options?.cursor) {
      const cur = decodeCursor(options.cursor);
      params.push(cur.ts, cur.id);
      clauses.push(`(created_at, id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
    }
    params.push(limit + 1);
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const res = await this.db.query<AlertRow>(
      `SELECT * FROM alerts ${whereSql} ORDER BY created_at DESC, id DESC LIMIT $${params.length}`,
      params
    );
    return res.rows.map(mapAlertRow);
  }

  public async countAlerts(options?: {
    readonly status?: AlertStatus;
    readonly userId?: string;
    readonly includeCovert?: boolean;
  }): Promise<number> {
    const params: unknown[] = [];
    const clauses: string[] = [];
    if (!options?.includeCovert) {
      clauses.push('is_covert = FALSE');
    }
    if (options?.userId) {
      params.push(options.userId);
      clauses.push(`user_id = $${params.length}`);
    }
    if (options?.status) {
      params.push(options.status);
      clauses.push(`status = $${params.length}`);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const res = await this.db.query<{ total: string | number }>(
      `SELECT COUNT(*)::int AS total FROM alerts ${whereSql}`,
      params
    );
    return Number(res.rows[0]?.total ?? 0);
  }

  public async listActiveEscalations(options?: {
    readonly limit?: number;
    readonly cursor?: string | null;
  }): Promise<AlertRecord[]> {
    const limit = Math.min(Math.max(Math.trunc(options?.limit ?? 50) || 50, 1), 100);
    const params: unknown[] = [];
    const clauses: string[] = [`status IN ('active', 'acknowledged', 'manual_handoff_requested')`];
    if (options?.cursor) {
      const cur = decodeCursor(options.cursor);
      params.push(cur.ts, cur.id);
      clauses.push(`(created_at, id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
    }
    params.push(limit + 1);
    const res = await this.db.query<AlertRow>(
      `SELECT * FROM alerts WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC, id DESC LIMIT $${params.length}`,
      params
    );
    return res.rows.map(mapAlertRow);
  }

  public async countActiveEscalations(): Promise<number> {
    const res = await this.db.query<{ total: string | number }>(
      `SELECT COUNT(*)::int AS total FROM alerts WHERE status IN ('active', 'acknowledged', 'manual_handoff_requested')`
    );
    return Number(res.rows[0]?.total ?? 0);
  }

  public async create(a: AlertRecord): Promise<AlertRecord> {
    const { alert } = await this.createIdempotent(a);
    return alert;
  }

  public async createIdempotent(a: AlertRecord): Promise<{ alert: AlertRecord; created: boolean }> {
    const res = await this.db.query<AlertRow>(
      `INSERT INTO alerts
        (id, idempotency_key, user_id, user_name, session_id, alert_type, severity, status,
         escalation_level, max_escalation_level, next_escalation_at, last_escalated_at,
         escalation_intervals_seconds, target_contact_ids, staged_escalation,
         last_lat, last_lng, response_token_hash, response_token_expires_at, is_covert,
         is_read, created_at, resolved_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14::jsonb, $15, $16, $17, $18, $19, $20, $21, $22, $23)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING *`,
      [
        a.id,
        a.idempotencyKey,
        a.userId,
        a.userName,
        a.sessionId,
        a.alertType,
        a.severity,
        a.status,
        a.escalationLevel,
        a.maxEscalationLevel,
        a.nextEscalationAt,
        a.lastEscalatedAt,
        JSON.stringify(a.escalationIntervalsSeconds),
        a.targetContactIds ? JSON.stringify(a.targetContactIds) : null,
        a.stagedEscalation,
        a.lastLat,
        a.lastLng,
        a.responseTokenHash,
        a.responseTokenExpiresAt,
        a.isCovert,
        a.isRead,
        a.createdAt,
        a.resolvedAt,
      ]
    );
    if (res.rows[0]) {
      return { alert: mapAlertRow(res.rows[0]), created: true };
    }
    const existing = await this.findByIdempotencyKey(a.idempotencyKey);
    if (!existing) {
      throw new Error(`Alert insert conflicted on idempotency_key "${a.idempotencyKey}" but row was not found.`);
    }
    return { alert: existing, created: false };
  }

  public async update(a: AlertRecord): Promise<void> {
    await this.db.query(
      `UPDATE alerts
       SET status = $2,
           escalation_level = $3,
           next_escalation_at = $4,
           last_escalated_at = $5,
           is_read = $6,
           resolved_at = $7,
           response_token_expires_at = $8
       WHERE id = $1`,
      [
        a.id,
        a.status,
        a.escalationLevel,
        a.nextEscalationAt,
        a.lastEscalatedAt,
        a.isRead,
        a.resolvedAt,
        a.responseTokenExpiresAt,
      ]
    );
  }

  public async acknowledgeIfMutable(
    alertId: string,
    nextStatus: 'acknowledged' | 'manual_handoff_requested',
    nowIso: string
  ): Promise<AlertRecord | null> {
    const res = await this.db.query<AlertRow>(
      `UPDATE alerts
       SET status = $2,
           next_escalation_at = NULL
       WHERE id = $1
         AND status <> 'resolved'
         AND (response_token_expires_at IS NULL OR response_token_expires_at > $3)
       RETURNING *`,
      [alertId, nextStatus, nowIso]
    );
    return res.rows[0] ? mapAlertRow(res.rows[0]) : null;
  }

  public async resolveAlertState(alertId: string, nowIso: string): Promise<AlertRecord | null> {
    const res = await this.db.query<AlertRow>(
      `UPDATE alerts
       SET status = 'resolved',
           is_read = TRUE,
           next_escalation_at = NULL,
           resolved_at = COALESCE(resolved_at, $2),
           response_token_expires_at = LEAST(COALESCE(response_token_expires_at, $2), $2)
       WHERE id = $1
       RETURNING *`,
      [alertId, nowIso]
    );
    return res.rows[0] ? mapAlertRow(res.rows[0]) : null;
  }

  public async deleteByIdForUser(userId: string, alertId: string): Promise<boolean> {
    const res = await this.db.query(
      `DELETE FROM alerts WHERE id = $1 AND user_id = $2 AND is_covert = FALSE`,
      [alertId, userId]
    );
    return res.rowCount > 0;
  }

  public async claimDueEscalations(nowIso: string, limit = 25): Promise<AlertRecord[]> {
    const res = await this.db.query<AlertRow>(
      `SELECT *
       FROM alerts
       WHERE status = 'active'
         AND next_escalation_at IS NOT NULL
         AND next_escalation_at <= $1
         AND escalation_level < max_escalation_level
       ORDER BY next_escalation_at ASC
       FOR UPDATE SKIP LOCKED
       LIMIT $2`,
      [nowIso, limit]
    );

    const claimed: AlertRecord[] = [];
    for (const row of res.rows) {
      const alert = mapAlertRow(row);
      const nextLevel = alert.escalationLevel + 1;
      const nextEscalationAt = computeNextEscalationAt(
        nowIso,
        nextLevel,
        alert.maxEscalationLevel,
        alert.escalationIntervalsSeconds
      );
      await this.db.query(
        `UPDATE alerts
         SET escalation_level = $2,
             last_escalated_at = $3,
             next_escalation_at = $4
         WHERE id = $1`,
        [alert.id, nextLevel, nowIso, nextEscalationAt]
      );
      claimed.push({
        ...alert,
        escalationLevel: nextLevel,
        lastEscalatedAt: nowIso,
        nextEscalationAt,
      });
    }
    return claimed;
  }
}

export class PostgresDeadLetterRepository implements DeadLetterRepository {
  constructor(private readonly db: SqlExecutor) {}

  public async record(entry: DeadLetterEnvelope): Promise<void> {
    await this.db.query(
      `INSERT INTO dead_letter_events
        (dlq_id, original_topic, dead_letter_topic, source_service, consumer_group, partition_key, idempotency_key, reason, attempts, raw_value, failed_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (dlq_id) DO NOTHING`,
      [
        entry.dlqId,
        entry.originalTopic,
        entry.deadLetterTopic,
        entry.sourceService,
        entry.consumerGroup ?? null,
        entry.partitionKey,
        entry.idempotencyKey ?? null,
        entry.reason,
        entry.attempts,
        entry.rawValue,
        entry.failedAt,
      ]
    );
  }

  public async list(limit = 50): Promise<DeadLetterEnvelope[]> {
    const res = await this.db.query<DeadLetterRow>(
      `SELECT * FROM dead_letter_events ORDER BY failed_at DESC LIMIT $1`,
      [limit]
    );
    return res.rows.map((r) => ({
      dlqId: r.dlq_id,
      originalTopic: r.original_topic,
      deadLetterTopic: r.dead_letter_topic,
      sourceService: r.source_service,
      consumerGroup: r.consumer_group ?? undefined,
      partitionKey: r.partition_key,
      idempotencyKey: r.idempotency_key ?? undefined,
      reason: r.reason,
      attempts: r.attempts,
      rawValue: r.raw_value,
      failedAt: r.failed_at,
    }));
  }
}

export class InMemoryAlertRepository implements AlertRepository {
  private readonly byId = new Map<string, AlertRecord>();
  private readonly byKey = new Map<string, string>();

  public async findByIdempotencyKey(key: string): Promise<AlertRecord | null> {
    const id = this.byKey.get(key);
    const found = id ? this.byId.get(id) : undefined;
    return found ? { ...found } : null;
  }

  public async findById(id: string): Promise<AlertRecord | null> {
    const found = this.byId.get(id);
    return found ? { ...found } : null;
  }

  public async findByResponseTokenHash(tokenHash: string): Promise<AlertRecord | null> {
    const found = [...this.byId.values()].find((a) => a.responseTokenHash === tokenHash);
    return found ? { ...found } : null;
  }

  public async listByUser(userId: string, options?: ListAlertsOptions): Promise<AlertRecord[]> {
    const sorted = [...this.byId.values()]
      .filter(
        (a) =>
          a.userId === userId &&
          (options?.includeCovert || !a.isCovert) &&
          (!options?.status || a.status === options.status)
      )
      .sort((a, b) => {
        const diff = Date.parse(b.createdAt) - Date.parse(a.createdAt);
        return diff !== 0 ? diff : b.id.localeCompare(a.id);
      });
    const limit = Math.min(Math.max(Math.trunc(options?.limit ?? 25) || 25, 1), 100);
    const cur = options?.cursor ? decodeCursor(options.cursor) : null;
    const curEpoch = cur ? Date.parse(cur.ts) : null;
    const filtered = cur
      ? sorted.filter((a) => {
          const ts = Date.parse(a.createdAt);
          if (ts < curEpoch!) return true;
          if (ts > curEpoch!) return false;
          return a.id.localeCompare(cur.id) < 0;
        })
      : sorted;
    return filtered.slice(0, limit + 1).map((a) => ({ ...a }));
  }

  public async listAllAlerts(options?: AdminListAlertsOptions): Promise<AlertRecord[]> {
    const sorted = [...this.byId.values()]
      .filter((a) => {
        if (!options?.includeCovert && a.isCovert) return false;
        if (options?.userId && a.userId !== options.userId) return false;
        if (options?.status && a.status !== options.status) return false;
        return true;
      })
      .sort((a, b) => {
        const diff = Date.parse(b.createdAt) - Date.parse(a.createdAt);
        return diff !== 0 ? diff : b.id.localeCompare(a.id);
      });
    const limit = Math.min(Math.max(Math.trunc(options?.limit ?? 20) || 20, 1), 100);
    const cur = options?.cursor ? decodeCursor(options.cursor) : null;
    const curEpoch = cur ? Date.parse(cur.ts) : null;
    const filtered = cur
      ? sorted.filter((a) => {
          const ts = Date.parse(a.createdAt);
          if (ts < curEpoch!) return true;
          if (ts > curEpoch!) return false;
          return a.id.localeCompare(cur.id) < 0;
        })
      : sorted;
    return filtered.slice(0, limit + 1).map((a) => ({ ...a }));
  }

  public async countAlerts(options?: {
    readonly status?: AlertStatus;
    readonly userId?: string;
    readonly includeCovert?: boolean;
  }): Promise<number> {
    let total = 0;
    for (const a of this.byId.values()) {
      if (!options?.includeCovert && a.isCovert) continue;
      if (options?.userId && a.userId !== options.userId) continue;
      if (options?.status && a.status !== options.status) continue;
      total += 1;
    }
    return total;
  }

  public async listActiveEscalations(options?: {
    readonly limit?: number;
    readonly cursor?: string | null;
  }): Promise<AlertRecord[]> {
    const sorted = [...this.byId.values()]
      .filter(
        (a) =>
          a.status === 'active' ||
          a.status === 'acknowledged' ||
          a.status === 'manual_handoff_requested'
      )
      .sort((a, b) => {
        const diff = Date.parse(b.createdAt) - Date.parse(a.createdAt);
        return diff !== 0 ? diff : b.id.localeCompare(a.id);
      });
    const limit = Math.min(Math.max(Math.trunc(options?.limit ?? 50) || 50, 1), 100);
    const cur = options?.cursor ? decodeCursor(options.cursor) : null;
    const curEpoch = cur ? Date.parse(cur.ts) : null;
    const filtered = cur
      ? sorted.filter((a) => {
          const ts = Date.parse(a.createdAt);
          if (ts < curEpoch!) return true;
          if (ts > curEpoch!) return false;
          return a.id.localeCompare(cur.id) < 0;
        })
      : sorted;
    return filtered.slice(0, limit + 1).map((a) => ({ ...a }));
  }

  public async countActiveEscalations(): Promise<number> {
    let total = 0;
    for (const a of this.byId.values()) {
      if (
        a.status === 'active' ||
        a.status === 'acknowledged' ||
        a.status === 'manual_handoff_requested'
      ) {
        total += 1;
      }
    }
    return total;
  }

  public async create(alert: AlertRecord): Promise<AlertRecord> {
    const res = await this.createIdempotent(alert);
    return res.alert;
  }

  public async createIdempotent(alert: AlertRecord): Promise<{ alert: AlertRecord; created: boolean }> {
    const existingId = this.byKey.get(alert.idempotencyKey);
    if (existingId) {
      const existing = this.byId.get(existingId);
      if (existing) {
        return { alert: { ...existing }, created: false };
      }
    }
    const copy = { ...alert };
    this.byId.set(copy.id, copy);
    this.byKey.set(copy.idempotencyKey, copy.id);
    return { alert: { ...copy }, created: true };
  }

  public async update(alert: AlertRecord): Promise<void> {
    this.byId.set(alert.id, { ...alert });
  }

  public async acknowledgeIfMutable(
    alertId: string,
    nextStatus: 'acknowledged' | 'manual_handoff_requested',
    nowIso: string
  ): Promise<AlertRecord | null> {
    const existing = this.byId.get(alertId);
    if (!existing) return null;
    if (existing.status === 'resolved') return null;
    if (
      existing.responseTokenExpiresAt &&
      Date.parse(existing.responseTokenExpiresAt) <= Date.parse(nowIso)
    ) {
      return null;
    }
    const updated: AlertRecord = {
      ...existing,
      status: nextStatus,
      nextEscalationAt: null,
    };
    this.byId.set(alertId, updated);
    return { ...updated };
  }

  public async resolveAlertState(alertId: string, nowIso: string): Promise<AlertRecord | null> {
    const existing = this.byId.get(alertId);
    if (!existing) return null;
    const nowMs = Date.parse(nowIso);
    const existingExpMs = existing.responseTokenExpiresAt ? Date.parse(existing.responseTokenExpiresAt) : nowMs;
    const effectiveExpiresAt = existingExpMs < nowMs ? existing.responseTokenExpiresAt : nowIso;
    const updated: AlertRecord = {
      ...existing,
      status: 'resolved',
      isRead: true,
      nextEscalationAt: null,
      resolvedAt: existing.resolvedAt ?? nowIso,
      responseTokenExpiresAt: effectiveExpiresAt,
    };
    this.byId.set(alertId, updated);
    return { ...updated };
  }

  public async deleteByIdForUser(userId: string, alertId: string): Promise<boolean> {
    const existing = this.byId.get(alertId);
    if (!existing || existing.userId !== userId || existing.isCovert) return false;
    this.byId.delete(alertId);
    this.byKey.delete(existing.idempotencyKey);
    return true;
  }

  public async claimDueEscalations(nowIso: string, limit = 25): Promise<AlertRecord[]> {
    const nowMs = Date.parse(nowIso);
    const due = [...this.byId.values()]
      .filter(
        (a) =>
          a.status === 'active' &&
          a.nextEscalationAt !== null &&
          Date.parse(a.nextEscalationAt) <= nowMs &&
          a.escalationLevel < a.maxEscalationLevel
      )
      .sort((a, b) => Date.parse(a.nextEscalationAt!) - Date.parse(b.nextEscalationAt!))
      .slice(0, limit);

    const claimed: AlertRecord[] = [];
    for (const item of due) {
      const nextLevel = item.escalationLevel + 1;
      const nextEscalationAt = computeNextEscalationAt(
        nowIso,
        nextLevel,
        item.maxEscalationLevel,
        item.escalationIntervalsSeconds
      );
      const updated: AlertRecord = {
        ...item,
        escalationLevel: nextLevel,
        lastEscalatedAt: nowIso,
        nextEscalationAt,
      };
      this.byId.set(updated.id, updated);
      claimed.push({ ...updated });
    }
    return claimed;
  }
}

export class PostgresAlertDeliveryRepository implements AlertDeliveryRepository {
  constructor(private readonly db: SqlExecutor) {}

  public async create(d: AlertDeliveryRecord): Promise<AlertDeliveryRecord> {
    await this.db.query(
      `INSERT INTO alert_deliveries
        (id, alert_id, contact_id, contact_name, channel, destination, provider, status, escalation_level,
         attempts, max_attempts, provider_message_id, failure_reason, fallback_from_delivery_id,
         next_attempt_at, last_attempt_at, sent_at, delivered_at, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)`,
      [
        d.id,
        d.alertId,
        d.contactId,
        d.contactName,
        d.channel,
        d.destination,
        d.provider,
        d.status,
        d.escalationLevel ?? 1,
        d.attempts,
        d.maxAttempts,
        d.providerMessageId,
        d.failureReason,
        d.fallbackFromDeliveryId,
        d.nextAttemptAt,
        d.lastAttemptAt,
        d.sentAt,
        d.deliveredAt,
        d.createdAt,
        d.updatedAt,
      ]
    );
    return d;
  }

  public async createOrGetPrimary(
    d: AlertDeliveryRecord
  ): Promise<{ delivery: AlertDeliveryRecord; created: boolean }> {
    const res = await this.db.query<AlertDeliveryRow>(
      `INSERT INTO alert_deliveries
        (id, alert_id, contact_id, contact_name, channel, destination, provider, status, escalation_level,
         attempts, max_attempts, provider_message_id, failure_reason, fallback_from_delivery_id,
         next_attempt_at, last_attempt_at, sent_at, delivered_at, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
       ON CONFLICT (alert_id, escalation_level, channel, destination)
       WHERE fallback_from_delivery_id IS NULL
       DO NOTHING
       RETURNING *`,
      [
        d.id,
        d.alertId,
        d.contactId,
        d.contactName,
        d.channel,
        d.destination,
        d.provider,
        d.status,
        d.escalationLevel ?? 1,
        d.attempts,
        d.maxAttempts,
        d.providerMessageId,
        d.failureReason,
        d.fallbackFromDeliveryId,
        d.nextAttemptAt,
        d.lastAttemptAt,
        d.sentAt,
        d.deliveredAt,
        d.createdAt,
        d.updatedAt,
      ]
    );
    if (res.rows[0]) {
      return { delivery: mapDeliveryRow(res.rows[0]), created: true };
    }
    const existing = await this.db.query<AlertDeliveryRow>(
      `SELECT * FROM alert_deliveries
       WHERE alert_id = $1 AND escalation_level = $2 AND channel = $3 AND destination = $4
         AND fallback_from_delivery_id IS NULL
       LIMIT 1`,
      [d.alertId, d.escalationLevel ?? 1, d.channel, d.destination]
    );
    if (!existing.rows[0]) {
      throw new Error(`Conflict creating primary alert delivery for alert ${d.alertId}, but existing row not found.`);
    }
    return { delivery: mapDeliveryRow(existing.rows[0]), created: false };
  }

  public async claimForAttempt(id: string, leaseMs = 30_000): Promise<AlertDeliveryRecord | null> {
    const leaseSeconds = Math.max(1, Math.ceil(leaseMs / 1000));
    const res = await this.db.query<AlertDeliveryRow>(
      `UPDATE alert_deliveries
       SET next_attempt_at = NOW() + make_interval(secs => $2),
           updated_at = NOW()
       WHERE id = $1
         AND status IN ('queued', 'retrying')
         AND next_attempt_at <= NOW()
       RETURNING *`,
      [id, leaseSeconds]
    );
    return res.rows[0] ? mapDeliveryRow(res.rows[0]) : null;
  }

  public async findById(id: string): Promise<AlertDeliveryRecord | null> {
    const res = await this.db.query<AlertDeliveryRow>(
      `SELECT * FROM alert_deliveries WHERE id = $1 LIMIT 1`,
      [id]
    );
    return res.rows[0] ? mapDeliveryRow(res.rows[0]) : null;
  }

  public async findByProviderMessageId(
    provider: string,
    providerMessageId: string
  ): Promise<AlertDeliveryRecord | null> {
    const res = await this.db.query<AlertDeliveryRow>(
      `SELECT * FROM alert_deliveries WHERE provider = $1 AND provider_message_id = $2 LIMIT 1`,
      [provider, providerMessageId]
    );
    return res.rows[0] ? mapDeliveryRow(res.rows[0]) : null;
  }

  public async listByAlertId(alertId: string): Promise<AlertDeliveryRecord[]> {
    const res = await this.db.query<AlertDeliveryRow>(
      `SELECT * FROM alert_deliveries WHERE alert_id = $1 ORDER BY created_at ASC`,
      [alertId]
    );
    return res.rows.map(mapDeliveryRow);
  }

  public async listByAlertIds(alertIds: readonly string[]): Promise<Map<string, AlertDeliveryRecord[]>> {
    const map = new Map<string, AlertDeliveryRecord[]>();
    if (alertIds.length === 0) return map;
    const res = await this.db.query<AlertDeliveryRow>(
      `SELECT * FROM alert_deliveries WHERE alert_id = ANY($1::uuid[]) ORDER BY created_at ASC`,
      [[...alertIds]]
    );
    for (const row of res.rows) {
      const mapped = mapDeliveryRow(row);
      const list = map.get(mapped.alertId);
      if (list) list.push(mapped);
      else map.set(mapped.alertId, [mapped]);
    }
    return map;
  }

  public async listDueRetries(limit = 25): Promise<AlertDeliveryRecord[]> {
    const res = await this.db.query<AlertDeliveryRow>(
      `SELECT * FROM alert_deliveries
       WHERE status IN ('queued', 'retrying') AND next_attempt_at <= NOW()
       ORDER BY next_attempt_at ASC, created_at ASC
       LIMIT $1`,
      [limit]
    );
    return res.rows.map(mapDeliveryRow);
  }

  public async update(d: AlertDeliveryRecord): Promise<void> {
    await this.db.query(
      `UPDATE alert_deliveries
       SET provider = $2,
           status = $3,
           attempts = $4,
           provider_message_id = $5,
           failure_reason = $6,
           next_attempt_at = $7,
           last_attempt_at = $8,
           sent_at = $9,
           delivered_at = $10,
           updated_at = $11
       WHERE id = $1`,
      [
        d.id,
        d.provider,
        d.status,
        d.attempts,
        d.providerMessageId,
        d.failureReason,
        d.nextAttemptAt,
        d.lastAttemptAt,
        d.sentAt,
        d.deliveredAt,
        d.updatedAt,
      ]
    );
  }
}

export class InMemoryAlertDeliveryRepository implements AlertDeliveryRepository {
  private readonly byId = new Map<string, AlertDeliveryRecord>();

  public async create(delivery: AlertDeliveryRecord): Promise<AlertDeliveryRecord> {
    this.byId.set(delivery.id, { ...delivery });
    return { ...delivery };
  }

  public async createOrGetPrimary(
    delivery: AlertDeliveryRecord
  ): Promise<{ delivery: AlertDeliveryRecord; created: boolean }> {
    for (const existing of this.byId.values()) {
      if (
        !existing.fallbackFromDeliveryId &&
        existing.alertId === delivery.alertId &&
        (existing.escalationLevel ?? 1) === (delivery.escalationLevel ?? 1) &&
        existing.channel === delivery.channel &&
        existing.destination === delivery.destination
      ) {
        return { delivery: { ...existing }, created: false };
      }
    }
    this.byId.set(delivery.id, { ...delivery });
    return { delivery: { ...delivery }, created: true };
  }

  public async claimForAttempt(id: string, leaseMs = 30_000): Promise<AlertDeliveryRecord | null> {
    const rec = this.byId.get(id);
    if (!rec) return null;
    if (rec.status !== 'queued' && rec.status !== 'retrying') return null;
    const now = Date.now();
    if (Date.parse(rec.nextAttemptAt) > now) return null;
    rec.nextAttemptAt = new Date(now + Math.max(1_000, leaseMs)).toISOString();
    rec.updatedAt = new Date(now).toISOString();
    return { ...rec };
  }

  public async findById(id: string): Promise<AlertDeliveryRecord | null> {
    const rec = this.byId.get(id);
    return rec ? { ...rec } : null;
  }

  public async findByProviderMessageId(
    provider: string,
    providerMessageId: string
  ): Promise<AlertDeliveryRecord | null> {
    for (const rec of this.byId.values()) {
      if (rec.provider === provider && rec.providerMessageId === providerMessageId) {
        return { ...rec };
      }
    }
    return null;
  }

  public async listByAlertId(alertId: string): Promise<AlertDeliveryRecord[]> {
    return [...this.byId.values()]
      .filter((d) => d.alertId === alertId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((d) => ({ ...d }));
  }

  public async listByAlertIds(alertIds: readonly string[]): Promise<Map<string, AlertDeliveryRecord[]>> {
    const idSet = new Set(alertIds);
    const map = new Map<string, AlertDeliveryRecord[]>();
    for (const rec of this.byId.values()) {
      if (!idSet.has(rec.alertId)) continue;
      const list = map.get(rec.alertId);
      if (list) list.push({ ...rec });
      else map.set(rec.alertId, [{ ...rec }]);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    }
    return map;
  }

  public async listDueRetries(limit = 25): Promise<AlertDeliveryRecord[]> {
    const now = Date.now();
    return [...this.byId.values()]
      .filter(
        (d) =>
          (d.status === 'queued' || d.status === 'retrying') && Date.parse(d.nextAttemptAt) <= now
      )
      .sort((a, b) => a.nextAttemptAt.localeCompare(b.nextAttemptAt))
      .slice(0, limit)
      .map((d) => ({ ...d }));
  }

  public async update(delivery: AlertDeliveryRecord): Promise<void> {
    this.byId.set(delivery.id, { ...delivery });
  }
}

export class InMemoryDeadLetterRepository implements DeadLetterRepository {
  private readonly records: DeadLetterEnvelope[] = [];

  public async record(entry: DeadLetterEnvelope): Promise<void> {
    this.records.unshift(entry);
  }

  public async list(limit = 50): Promise<DeadLetterEnvelope[]> {
    return this.records.slice(0, limit);
  }
}

export class PostgresEscalationPolicyRepository implements EscalationPolicyRepository {
  constructor(private readonly db: SqlExecutor) {}

  public async getByUserId(userId: string): Promise<UserEscalationPolicy | null> {
    const res = await this.db.query<EscalationPolicyRow>(
      `SELECT * FROM user_escalation_policies WHERE user_id = $1 LIMIT 1`,
      [userId]
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      userId: row.user_id,
      intervalsSeconds: parseJsonArray<number>(row.intervals_seconds, [120, 300]),
      contactOrder: parseJsonArray<string>(row.contact_order, []),
      stagedEscalation: Boolean(row.staged_escalation),
      reminderLeadSeconds: row.reminder_lead_seconds,
      updatedAt: row.updated_at,
    };
  }

  public async upsert(policy: UserEscalationPolicy): Promise<UserEscalationPolicy> {
    await this.db.query(
      `INSERT INTO user_escalation_policies
        (user_id, intervals_seconds, contact_order, staged_escalation, reminder_lead_seconds, updated_at)
       VALUES ($1, $2::jsonb, $3::jsonb, $4, $5, $6)
       ON CONFLICT (user_id) DO UPDATE SET
         intervals_seconds = EXCLUDED.intervals_seconds,
         contact_order = EXCLUDED.contact_order,
         staged_escalation = EXCLUDED.staged_escalation,
         reminder_lead_seconds = EXCLUDED.reminder_lead_seconds,
         updated_at = EXCLUDED.updated_at`,
      [
        policy.userId,
        JSON.stringify(policy.intervalsSeconds),
        JSON.stringify(policy.contactOrder),
        policy.stagedEscalation,
        policy.reminderLeadSeconds,
        policy.updatedAt,
      ]
    );
    return policy;
  }

  public async claimCheckinReminderSent(
    checkinId: string,
    userId: string,
    sentAtIso: string
  ): Promise<boolean> {
    const res = await this.db.query<{ checkin_id: string }>(
      `INSERT INTO checkin_reminders_sent (checkin_id, user_id, sent_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (checkin_id) DO NOTHING
       RETURNING checkin_id`,
      [checkinId, userId, sentAtIso]
    );
    return res.rows.length > 0;
  }
}

export class InMemoryEscalationPolicyRepository implements EscalationPolicyRepository {
  private readonly policies = new Map<string, UserEscalationPolicy>();
  private readonly sentReminders = new Set<string>();

  public async getByUserId(userId: string): Promise<UserEscalationPolicy | null> {
    const found = this.policies.get(userId);
    return found
      ? {
          ...found,
          intervalsSeconds: [...found.intervalsSeconds],
          contactOrder: [...found.contactOrder],
        }
      : null;
  }

  public async upsert(policy: UserEscalationPolicy): Promise<UserEscalationPolicy> {
    const copy: UserEscalationPolicy = {
      ...policy,
      intervalsSeconds: [...policy.intervalsSeconds],
      contactOrder: [...policy.contactOrder],
    };
    this.policies.set(policy.userId, copy);
    return copy;
  }

  public async claimCheckinReminderSent(checkinId: string): Promise<boolean> {
    if (this.sentReminders.has(checkinId)) return false;
    this.sentReminders.add(checkinId);
    return true;
  }
}
