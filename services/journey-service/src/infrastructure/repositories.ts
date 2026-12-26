import crypto from 'node:crypto';
import { ConflictError, decodeCursor, type SqlExecutor } from '@saferoam/contracts';
import type {
  AdminListSessionsOptions,
  Checkin,
  CheckinStatus,
  EncryptedEnvelope,
  JourneyRepository,
  ListSessionsOptions,
  TravelSession,
} from '../domain/models.js';

const ACTIVE_JOURNEY_CONFLICT_MSG =
  'An active journey already exists for this user. End your current journey before starting a new one.';

function isUniqueActiveSessionViolation(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const pgErr = err as { code?: string; constraint?: string; message?: string };
  if (pgErr.code === '23505') {
    if (!pgErr.constraint || pgErr.constraint === 'uq_travel_sessions_one_active_per_user') {
      return true;
    }
    if (pgErr.message?.includes('uq_travel_sessions_one_active_per_user')) {
      return true;
    }
  }
  return false;
}

interface SessionRow {
  session_id: string;
  user_id: string;
  status: 'active' | 'completed';
  client_platform: 'android' | 'ios_pwa' | 'web';
  started_at: string;
  expected_end_at: string | null;
  dest_address: string | null;
  snoozed_until: number | null;
  encrypted_last_location: EncryptedEnvelope | string | null;
  last_ping_at: string | null;
  ping_count: number;
  share_token_hash: string;
  ended_share_token_hash?: string | null;
  ended_at?: string | null;
  has_alert: boolean;
}

interface CheckinRow {
  id: string;
  user_id: string;
  deadline: string;
  message: string | null;
  contact_ids: string[] | string;
  status: CheckinStatus;
  reminder_at: string | null;
  reminded_at: string | null;
  missed_at: string | null;
  escalated_alert_id: string | null;
  created_at: string;
  updated_at: string;
}

function mapSessionRow(r: SessionRow): TravelSession {
  const loc =
    typeof r.encrypted_last_location === 'string'
      ? (JSON.parse(r.encrypted_last_location) as EncryptedEnvelope)
      : r.encrypted_last_location;
  return {
    sessionId: r.session_id,
    userId: r.user_id,
    status: r.status,
    clientPlatform: r.client_platform,
    startedAt: r.started_at,
    expectedEndAt: r.expected_end_at,
    destAddress: r.dest_address,
    snoozedUntil: r.snoozed_until !== null ? Number(r.snoozed_until) : null,
    encryptedLastLocation: loc,
    lastPingAt: r.last_ping_at,
    pingCount: r.ping_count,
    shareTokenHash: r.share_token_hash,
    endedShareTokenHash: r.ended_share_token_hash ?? null,
    endedAt: r.ended_at ?? null,
    hasAlert: r.has_alert,
  };
}

function mapCheckinRow(r: CheckinRow): Checkin {
  return {
    id: r.id,
    userId: r.user_id,
    deadline: r.deadline,
    message: r.message,
    contactIds: typeof r.contact_ids === 'string' ? (JSON.parse(r.contact_ids) as string[]) : r.contact_ids,
    status: r.status,
    reminderAt: r.reminder_at ?? null,
    remindedAt: r.reminded_at ?? null,
    missedAt: r.missed_at ?? null,
    escalatedAlertId: r.escalated_alert_id ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at ?? r.created_at,
  };
}

export class PostgresJourneyRepository implements JourneyRepository {
  constructor(private readonly db: SqlExecutor) {}

  public async createSession(s: TravelSession): Promise<TravelSession> {
    try {
      await this.db.query(
        `INSERT INTO travel_sessions
          (session_id, user_id, status, client_platform, started_at, expected_end_at, dest_address, snoozed_until, encrypted_last_location, last_ping_at, ping_count, share_token_hash, has_alert)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12, $13)`,
        [
          s.sessionId,
          s.userId,
          s.status,
          s.clientPlatform,
          s.startedAt,
          s.expectedEndAt,
          s.destAddress,
          s.snoozedUntil,
          s.encryptedLastLocation ? JSON.stringify(s.encryptedLastLocation) : null,
          s.lastPingAt,
          s.pingCount,
          s.shareTokenHash,
          s.hasAlert,
        ]
      );
      return s;
    } catch (err) {
      if (isUniqueActiveSessionViolation(err)) {
        throw new ConflictError(ACTIVE_JOURNEY_CONFLICT_MSG);
      }
      throw err;
    }
  }

  public async findSessionById(sessionId: string): Promise<TravelSession | null> {
    const res = await this.db.query<SessionRow>(
      `SELECT * FROM travel_sessions WHERE session_id = $1 LIMIT 1`,
      [sessionId]
    );
    return res.rows[0] ? mapSessionRow(res.rows[0]) : null;
  }

  public async findSessionByIdForUpdate(sessionId: string): Promise<TravelSession | null> {
    const res = await this.db.query<SessionRow>(
      `SELECT * FROM travel_sessions WHERE session_id = $1 FOR UPDATE`,
      [sessionId]
    );
    return res.rows[0] ? mapSessionRow(res.rows[0]) : null;
  }

  public async findActiveSessionByUser(userId: string): Promise<TravelSession | null> {
    const res = await this.db.query<SessionRow>(
      `SELECT * FROM travel_sessions WHERE user_id = $1 AND status = 'active' ORDER BY started_at DESC LIMIT 1`,
      [userId]
    );
    return res.rows[0] ? mapSessionRow(res.rows[0]) : null;
  }

  public async findActiveSessionByShareTokenHash(tokenHash: string): Promise<TravelSession | null> {
    const res = await this.db.query<SessionRow>(
      `SELECT * FROM travel_sessions WHERE share_token_hash = $1 AND status = 'active' LIMIT 1`,
      [tokenHash]
    );
    return res.rows[0] ? mapSessionRow(res.rows[0]) : null;
  }

  public async findEndedSessionByShareTokenHash(
    tokenHash: string,
    sinceIso: string
  ): Promise<TravelSession | null> {
    const res = await this.db.query<SessionRow>(
      `SELECT * FROM travel_sessions
       WHERE ended_share_token_hash = $1
         AND status = 'completed'
         AND ended_at IS NOT NULL
         AND ended_at >= $2::timestamptz
       ORDER BY ended_at DESC
       LIMIT 1`,
      [tokenHash, sinceIso]
    );
    return res.rows[0] ? mapSessionRow(res.rows[0]) : null;
  }

  public async clearExpiredEndedShareTokens(cutoffIso: string): Promise<number> {
    const res = await this.db.query(
      `UPDATE travel_sessions
       SET ended_share_token_hash = NULL
       WHERE status = 'completed'
         AND ended_share_token_hash IS NOT NULL
         AND (ended_at IS NULL OR ended_at < $1::timestamptz)`,
      [cutoffIso]
    );
    return res.rowCount ?? 0;
  }

  public async listAllActiveSessions(): Promise<TravelSession[]> {
    const res = await this.db.query<SessionRow>(
      `SELECT * FROM travel_sessions WHERE status = 'active' ORDER BY started_at DESC`
    );
    return res.rows.map(mapSessionRow);
  }

  public async listCompletedSessionsByUser(
    userId: string,
    options?: ListSessionsOptions
  ): Promise<TravelSession[]> {
    const limit = Math.min(Math.max(Math.trunc(options?.limit ?? 25) || 25, 1), 100);
    const params: unknown[] = [userId];
    let cursorSql = '';
    if (options?.cursor) {
      const cur = decodeCursor(options.cursor);
      params.push(cur.ts, cur.id);
      cursorSql = `AND (started_at, session_id) < ($2::timestamptz, $3::uuid)`;
    }
    params.push(limit + 1);
    const res = await this.db.query<SessionRow>(
      `SELECT * FROM travel_sessions
       WHERE user_id = $1 AND status <> 'active' ${cursorSql}
       ORDER BY started_at DESC, session_id DESC
       LIMIT $${params.length}`,
      params
    );
    return res.rows.map(mapSessionRow);
  }

  public async listAllSessions(options?: AdminListSessionsOptions): Promise<TravelSession[]> {
    const limit = Math.min(Math.max(Math.trunc(options?.limit ?? 20) || 20, 1), 100);
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (options?.status) {
      params.push(options.status);
      clauses.push(`status = $${params.length}`);
    }
    if (options?.userId) {
      params.push(options.userId);
      clauses.push(`user_id = $${params.length}`);
    }
    if (options?.cursor) {
      const cur = decodeCursor(options.cursor);
      params.push(cur.ts, cur.id);
      clauses.push(`(started_at, session_id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
    }
    params.push(limit + 1);
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const res = await this.db.query<SessionRow>(
      `SELECT * FROM travel_sessions ${whereSql} ORDER BY started_at DESC, session_id DESC LIMIT $${params.length}`,
      params
    );
    return res.rows.map(mapSessionRow);
  }

  public async countSessions(options?: {
    readonly status?: 'active' | 'completed';
    readonly userId?: string;
  }): Promise<number> {
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (options?.status) {
      params.push(options.status);
      clauses.push(`status = $${params.length}`);
    }
    if (options?.userId) {
      params.push(options.userId);
      clauses.push(`user_id = $${params.length}`);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const res = await this.db.query<{ total: string | number }>(
      `SELECT COUNT(*)::int AS total FROM travel_sessions ${whereSql}`,
      params
    );
    return Number(res.rows[0]?.total ?? 0);
  }

  public async updateSession(s: TravelSession): Promise<void> {
    await this.db.query(
      `UPDATE travel_sessions
       SET status = $2, snoozed_until = $3, encrypted_last_location = $4::jsonb,
           last_ping_at = $5, ping_count = $6, share_token_hash = $7, has_alert = $8,
           ended_share_token_hash = $9, ended_at = $10::timestamptz
       WHERE session_id = $1`,
      [
        s.sessionId,
        s.status,
        s.snoozedUntil,
        s.encryptedLastLocation ? JSON.stringify(s.encryptedLastLocation) : null,
        s.lastPingAt,
        s.pingCount,
        s.shareTokenHash,
        s.hasAlert,
        s.endedShareTokenHash ?? null,
        s.endedAt ?? null,
      ]
    );
  }

  public async hasProcessedPingKey(idempotencyKey: string): Promise<boolean> {
    const res = await this.db.query<{ idempotency_key: string }>(
      `SELECT idempotency_key FROM ping_idempotency_keys WHERE idempotency_key = $1 LIMIT 1`,
      [idempotencyKey]
    );
    return res.rows.length > 0;
  }

  public async recordPingKey(idempotencyKey: string, sessionId: string): Promise<void> {
    await this.db.query(
      `INSERT INTO ping_idempotency_keys (idempotency_key, session_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [idempotencyKey, sessionId]
    );
  }

  public async tryRecordPingKey(idempotencyKey: string, sessionId: string): Promise<boolean> {
    const res = await this.db.query<{ idempotency_key: string }>(
      `INSERT INTO ping_idempotency_keys (idempotency_key, session_id)
       VALUES ($1, $2)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING idempotency_key`,
      [idempotencyKey, sessionId]
    );
    return res.rows.length > 0;
  }

  public async deletePingKeys(idempotencyKeys: readonly string[]): Promise<void> {
    if (idempotencyKeys.length === 0) return;
    await this.db.query(
      `DELETE FROM ping_idempotency_keys WHERE idempotency_key = ANY($1::text[])`,
      [[...idempotencyKeys]]
    );
  }

  public async findSosAlertIdByKey(idempotencyKey: string): Promise<string | null> {
    const res = await this.db.query<{ alert_id: string }>(
      `SELECT alert_id FROM sos_idempotency_keys WHERE idempotency_key = $1 LIMIT 1`,
      [idempotencyKey]
    );
    return res.rows[0]?.alert_id ?? null;
  }

  public async recordSosKey(
    idempotencyKey: string,
    sessionId: string,
    alertId: string
  ): Promise<{ alertId: string; inserted: boolean }> {
    const res = await this.db.query<{ alert_id: string }>(
      `INSERT INTO sos_idempotency_keys (idempotency_key, session_id, alert_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING alert_id`,
      [idempotencyKey, sessionId, alertId]
    );
    if (res.rows[0]) {
      return { alertId: res.rows[0].alert_id, inserted: true };
    }
    const existing = await this.findSosAlertIdByKey(idempotencyKey);
    return { alertId: existing ?? alertId, inserted: false };
  }

  public async listCheckinsByUser(userId: string): Promise<Checkin[]> {
    const res = await this.db.query<CheckinRow>(
      `SELECT * FROM scheduled_checkins WHERE user_id = $1 ORDER BY created_at DESC`,
      [userId]
    );
    return res.rows.map(mapCheckinRow);
  }

  public async findCheckinById(checkinId: string): Promise<Checkin | null> {
    const res = await this.db.query<CheckinRow>(
      `SELECT * FROM scheduled_checkins WHERE id = $1 LIMIT 1`,
      [checkinId]
    );
    return res.rows[0] ? mapCheckinRow(res.rows[0]) : null;
  }

  public async createCheckin(c: Checkin): Promise<Checkin> {
    await this.db.query(
      `INSERT INTO scheduled_checkins
        (id, user_id, deadline, message, contact_ids, status, reminder_at, reminded_at, missed_at, escalated_alert_id, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, $11, $12)`,
      [
        c.id,
        c.userId,
        c.deadline,
        c.message,
        JSON.stringify(c.contactIds),
        c.status,
        c.reminderAt,
        c.remindedAt,
        c.missedAt,
        c.escalatedAlertId,
        c.createdAt,
        c.updatedAt,
      ]
    );
    return c;
  }

  public async updateCheckinStatus(
    userId: string,
    checkinId: string,
    status: 'confirmed' | 'cancelled' | 'missed',
    updatedAt = new Date().toISOString()
  ): Promise<Checkin | null> {
    const res = await this.db.query<CheckinRow>(
      `UPDATE scheduled_checkins
       SET status = $3, updated_at = $4
       WHERE id = $1 AND user_id = $2 AND status IN ('pending', 'reminded')
       RETURNING *`,
      [checkinId, userId, status, updatedAt]
    );
    return res.rows[0] ? mapCheckinRow(res.rows[0]) : null;
  }

  public async claimDueReminders(nowIso: string, limit = 25): Promise<Checkin[]> {
    const res = await this.db.query<CheckinRow>(
      `UPDATE scheduled_checkins
       SET status = 'reminded', reminded_at = $1, updated_at = $1
       WHERE id IN (
         SELECT id
         FROM scheduled_checkins
         WHERE status = 'pending'
           AND reminder_at IS NOT NULL
           AND reminded_at IS NULL
           AND reminder_at <= $1
           AND deadline > $1
         ORDER BY reminder_at ASC
         FOR UPDATE SKIP LOCKED
         LIMIT $2
       )
       RETURNING *`,
      [nowIso, limit]
    );
    return res.rows.map(mapCheckinRow);
  }

  public async claimDueMissedCheckins(nowIso: string, limit = 25): Promise<Checkin[]> {
    const res = await this.db.query<CheckinRow>(
      `UPDATE scheduled_checkins
       SET status = 'missed',
           missed_at = $1,
           escalated_alert_id = COALESCE(escalated_alert_id, gen_random_uuid()),
           updated_at = $1
       WHERE id IN (
         SELECT id
         FROM scheduled_checkins
         WHERE status IN ('pending', 'reminded')
           AND deadline <= $1
         ORDER BY deadline ASC
         FOR UPDATE SKIP LOCKED
         LIMIT $2
       )
       RETURNING *`,
      [nowIso, limit]
    );
    return res.rows.map(mapCheckinRow);
  }
}

export class InMemoryJourneyRepository implements JourneyRepository {
  private readonly sessions = new Map<string, TravelSession>();
  private readonly pingKeys = new Set<string>();
  private readonly sosKeys = new Map<string, string>();
  private readonly checkins: Checkin[] = [];

  public async createSession(session: TravelSession): Promise<TravelSession> {
    if (session.status === 'active') {
      for (const existing of this.sessions.values()) {
        if (existing.userId === session.userId && existing.status === 'active') {
          throw new ConflictError(ACTIVE_JOURNEY_CONFLICT_MSG);
        }
      }
    }
    this.sessions.set(session.sessionId, { ...session });
    return session;
  }

  public async findSessionById(sessionId: string): Promise<TravelSession | null> {
    const found = this.sessions.get(sessionId);
    return found ? { ...found } : null;
  }

  public async findSessionByIdForUpdate(sessionId: string): Promise<TravelSession | null> {
    return this.findSessionById(sessionId);
  }

  public async findActiveSessionByUser(userId: string): Promise<TravelSession | null> {
    const found = [...this.sessions.values()].find((s) => s.userId === userId && s.status === 'active');
    return found ? { ...found } : null;
  }

  public async findActiveSessionByShareTokenHash(tokenHash: string): Promise<TravelSession | null> {
    const found = [...this.sessions.values()].find(
      (s) => s.shareTokenHash === tokenHash && s.status === 'active'
    );
    return found ? { ...found } : null;
  }

  public async findEndedSessionByShareTokenHash(
    tokenHash: string,
    sinceIso: string
  ): Promise<TravelSession | null> {
    const sinceMs = Date.parse(sinceIso);
    const matches = [...this.sessions.values()]
      .filter((s) => {
        if (s.status !== 'completed' || !s.endedShareTokenHash || s.endedShareTokenHash !== tokenHash) {
          return false;
        }
        if (!s.endedAt) return false;
        const endedMs = Date.parse(s.endedAt);
        return Number.isFinite(endedMs) && endedMs >= sinceMs;
      })
      .sort((a, b) => Date.parse(b.endedAt!) - Date.parse(a.endedAt!));
    return matches[0] ? { ...matches[0] } : null;
  }

  public async clearExpiredEndedShareTokens(cutoffIso: string): Promise<number> {
    const cutoffMs = Date.parse(cutoffIso);
    let cleared = 0;
    for (const s of this.sessions.values()) {
      if (s.status !== 'completed' || !s.endedShareTokenHash) continue;
      const endedMs = s.endedAt ? Date.parse(s.endedAt) : NaN;
      if (!Number.isFinite(endedMs) || endedMs < cutoffMs) {
        s.endedShareTokenHash = null;
        cleared += 1;
      }
    }
    return cleared;
  }

  public async listAllActiveSessions(): Promise<TravelSession[]> {
    return [...this.sessions.values()].filter((s) => s.status === 'active').map((s) => ({ ...s }));
  }

  public async listCompletedSessionsByUser(
    userId: string,
    options?: ListSessionsOptions
  ): Promise<TravelSession[]> {
    const sorted = [...this.sessions.values()]
      .filter((s) => s.userId === userId && s.status !== 'active')
      .sort((a, b) => {
        const diff = Date.parse(b.startedAt) - Date.parse(a.startedAt);
        return diff !== 0 ? diff : b.sessionId.localeCompare(a.sessionId);
      });
    const limit = Math.min(Math.max(Math.trunc(options?.limit ?? 25) || 25, 1), 100);
    const cur = options?.cursor ? decodeCursor(options.cursor) : null;
    const curEpoch = cur ? Date.parse(cur.ts) : null;
    const filtered = cur
      ? sorted.filter((s) => {
          const ts = Date.parse(s.startedAt);
          if (ts < curEpoch!) return true;
          if (ts > curEpoch!) return false;
          return s.sessionId.localeCompare(cur.id) < 0;
        })
      : sorted;
    return filtered.slice(0, limit + 1).map((s) => ({ ...s }));
  }

  public async listAllSessions(options?: AdminListSessionsOptions): Promise<TravelSession[]> {
    const sorted = [...this.sessions.values()]
      .filter((s) => {
        if (options?.status && s.status !== options.status) return false;
        if (options?.userId && s.userId !== options.userId) return false;
        return true;
      })
      .sort((a, b) => {
        const diff = Date.parse(b.startedAt) - Date.parse(a.startedAt);
        return diff !== 0 ? diff : b.sessionId.localeCompare(a.sessionId);
      });
    const limit = Math.min(Math.max(Math.trunc(options?.limit ?? 20) || 20, 1), 100);
    const cur = options?.cursor ? decodeCursor(options.cursor) : null;
    const curEpoch = cur ? Date.parse(cur.ts) : null;
    const filtered = cur
      ? sorted.filter((s) => {
          const ts = Date.parse(s.startedAt);
          if (ts < curEpoch!) return true;
          if (ts > curEpoch!) return false;
          return s.sessionId.localeCompare(cur.id) < 0;
        })
      : sorted;
    return filtered.slice(0, limit + 1).map((s) => ({ ...s }));
  }

  public async countSessions(options?: {
    readonly status?: 'active' | 'completed';
    readonly userId?: string;
  }): Promise<number> {
    let total = 0;
    for (const s of this.sessions.values()) {
      if (options?.status && s.status !== options.status) continue;
      if (options?.userId && s.userId !== options.userId) continue;
      total += 1;
    }
    return total;
  }

  public async updateSession(session: TravelSession): Promise<void> {
    this.sessions.set(session.sessionId, { ...session });
  }

  public async hasProcessedPingKey(idempotencyKey: string): Promise<boolean> {
    return this.pingKeys.has(idempotencyKey);
  }

  public async recordPingKey(idempotencyKey: string): Promise<void> {
    this.pingKeys.add(idempotencyKey);
  }

  public async tryRecordPingKey(idempotencyKey: string): Promise<boolean> {
    if (this.pingKeys.has(idempotencyKey)) {
      return false;
    }
    this.pingKeys.add(idempotencyKey);
    return true;
  }

  public async deletePingKeys(idempotencyKeys: readonly string[]): Promise<void> {
    for (const key of idempotencyKeys) {
      this.pingKeys.delete(key);
    }
  }

  public async findSosAlertIdByKey(idempotencyKey: string): Promise<string | null> {
    return this.sosKeys.get(idempotencyKey) ?? null;
  }

  public async recordSosKey(
    idempotencyKey: string,
    _sessionId: string,
    alertId: string
  ): Promise<{ alertId: string; inserted: boolean }> {
    const existing = this.sosKeys.get(idempotencyKey);
    if (existing) {
      return { alertId: existing, inserted: false };
    }
    this.sosKeys.set(idempotencyKey, alertId);
    return { alertId, inserted: true };
  }

  public async listCheckinsByUser(userId: string): Promise<Checkin[]> {
    return this.checkins.filter((c) => c.userId === userId).map((c) => ({ ...c, contactIds: [...c.contactIds] }));
  }

  public async findCheckinById(checkinId: string): Promise<Checkin | null> {
    const item = this.checkins.find((c) => c.id === checkinId);
    return item ? { ...item, contactIds: [...item.contactIds] } : null;
  }

  public async createCheckin(checkin: Checkin): Promise<Checkin> {
    this.checkins.unshift({ ...checkin, contactIds: [...checkin.contactIds] });
    return { ...checkin, contactIds: [...checkin.contactIds] };
  }

  public async updateCheckinStatus(
    userId: string,
    checkinId: string,
    status: 'confirmed' | 'cancelled' | 'missed',
    updatedAt = new Date().toISOString()
  ): Promise<Checkin | null> {
    const item = this.checkins.find(
      (c) => c.id === checkinId && c.userId === userId && (c.status === 'pending' || c.status === 'reminded')
    );
    if (!item) return null;
    item.status = status;
    item.updatedAt = updatedAt;
    return { ...item, contactIds: [...item.contactIds] };
  }

  public async claimDueReminders(nowIso: string, limit = 25): Promise<Checkin[]> {
    const nowMs = Date.parse(nowIso);
    const due = this.checkins
      .filter(
        (c) =>
          c.status === 'pending' &&
          c.reminderAt !== null &&
          c.remindedAt === null &&
          Date.parse(c.reminderAt) <= nowMs &&
          Date.parse(c.deadline) > nowMs
      )
      .sort((a, b) => Date.parse(a.reminderAt!) - Date.parse(b.reminderAt!))
      .slice(0, limit);

    for (const item of due) {
      item.status = 'reminded';
      item.remindedAt = nowIso;
      item.updatedAt = nowIso;
    }
    return due.map((c) => ({ ...c, contactIds: [...c.contactIds] }));
  }

  public async claimDueMissedCheckins(nowIso: string, limit = 25): Promise<Checkin[]> {
    const nowMs = Date.parse(nowIso);
    const due = this.checkins
      .filter(
        (c) => (c.status === 'pending' || c.status === 'reminded') && Date.parse(c.deadline) <= nowMs
      )
      .sort((a, b) => Date.parse(a.deadline) - Date.parse(b.deadline))
      .slice(0, limit);

    for (const item of due) {
      item.status = 'missed';
      item.missedAt = nowIso;
      item.escalatedAlertId = item.escalatedAlertId ?? crypto.randomUUID();
      item.updatedAt = nowIso;
    }
    return due.map((c) => ({ ...c, contactIds: [...c.contactIds] }));
  }
}
