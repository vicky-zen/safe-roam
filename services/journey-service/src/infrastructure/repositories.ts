import type { SqlExecutor } from '@saferoam/contracts';
import type { Checkin, EncryptedEnvelope, JourneyRepository, TravelSession } from '../domain/models.js';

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
  has_alert: boolean;
}

interface CheckinRow {
  id: string;
  user_id: string;
  deadline: string;
  message: string | null;
  contact_ids: string[] | string;
  status: 'pending' | 'confirmed' | 'cancelled' | 'missed';
  created_at: string;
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
    createdAt: r.created_at,
  };
}

export class PostgresJourneyRepository implements JourneyRepository {
  constructor(private readonly db: SqlExecutor) {}

  public async createSession(s: TravelSession): Promise<TravelSession> {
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
  }

  public async findSessionById(sessionId: string): Promise<TravelSession | null> {
    const res = await this.db.query<SessionRow>(
      `SELECT * FROM travel_sessions WHERE session_id = $1 LIMIT 1`,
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

  public async listAllActiveSessions(): Promise<TravelSession[]> {
    const res = await this.db.query<SessionRow>(
      `SELECT * FROM travel_sessions WHERE status = 'active' ORDER BY started_at DESC`
    );
    return res.rows.map(mapSessionRow);
  }

  public async listCompletedSessionsByUser(userId: string): Promise<TravelSession[]> {
    const res = await this.db.query<SessionRow>(
      `SELECT * FROM travel_sessions WHERE user_id = $1 AND status <> 'active' ORDER BY started_at DESC`,
      [userId]
    );
    return res.rows.map(mapSessionRow);
  }

  public async updateSession(s: TravelSession): Promise<void> {
    await this.db.query(
      `UPDATE travel_sessions
       SET status = $2, snoozed_until = $3, encrypted_last_location = $4::jsonb,
           last_ping_at = $5, ping_count = $6, share_token_hash = $7, has_alert = $8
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

  public async listCheckinsByUser(userId: string): Promise<Checkin[]> {
    const res = await this.db.query<CheckinRow>(
      `SELECT * FROM scheduled_checkins WHERE user_id = $1 ORDER BY created_at DESC`,
      [userId]
    );
    return res.rows.map(mapCheckinRow);
  }

  public async createCheckin(c: Checkin): Promise<Checkin> {
    await this.db.query(
      `INSERT INTO scheduled_checkins (id, user_id, deadline, message, contact_ids, status, created_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)`,
      [c.id, c.userId, c.deadline, c.message, JSON.stringify(c.contactIds), c.status, c.createdAt]
    );
    return c;
  }

  public async updateCheckinStatus(
    userId: string,
    checkinId: string,
    status: 'confirmed' | 'cancelled' | 'missed'
  ): Promise<Checkin | null> {
    const res = await this.db.query<CheckinRow>(
      `UPDATE scheduled_checkins SET status = $3 WHERE id = $1 AND user_id = $2 RETURNING *`,
      [checkinId, userId, status]
    );
    return res.rows[0] ? mapCheckinRow(res.rows[0]) : null;
  }
}

export class InMemoryJourneyRepository implements JourneyRepository {
  private readonly sessions = new Map<string, TravelSession>();
  private readonly pingKeys = new Set<string>();
  private readonly checkins: Checkin[] = [];

  public async createSession(session: TravelSession): Promise<TravelSession> {
    this.sessions.set(session.sessionId, session);
    return session;
  }

  public async findSessionById(sessionId: string): Promise<TravelSession | null> {
    return this.sessions.get(sessionId) ?? null;
  }

  public async findActiveSessionByUser(userId: string): Promise<TravelSession | null> {
    return [...this.sessions.values()].find((s) => s.userId === userId && s.status === 'active') ?? null;
  }

  public async findActiveSessionByShareTokenHash(tokenHash: string): Promise<TravelSession | null> {
    return (
      [...this.sessions.values()].find((s) => s.shareTokenHash === tokenHash && s.status === 'active') ??
      null
    );
  }

  public async listAllActiveSessions(): Promise<TravelSession[]> {
    return [...this.sessions.values()].filter((s) => s.status === 'active');
  }

  public async listCompletedSessionsByUser(userId: string): Promise<TravelSession[]> {
    return [...this.sessions.values()]
      .filter((s) => s.userId === userId && s.status !== 'active')
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }

  public async updateSession(session: TravelSession): Promise<void> {
    this.sessions.set(session.sessionId, session);
  }

  public async hasProcessedPingKey(idempotencyKey: string): Promise<boolean> {
    return this.pingKeys.has(idempotencyKey);
  }

  public async recordPingKey(idempotencyKey: string): Promise<void> {
    this.pingKeys.add(idempotencyKey);
  }

  public async listCheckinsByUser(userId: string): Promise<Checkin[]> {
    return this.checkins.filter((c) => c.userId === userId);
  }

  public async createCheckin(checkin: Checkin): Promise<Checkin> {
    this.checkins.unshift(checkin);
    return checkin;
  }

  public async updateCheckinStatus(
    userId: string,
    checkinId: string,
    status: 'confirmed' | 'cancelled' | 'missed'
  ): Promise<Checkin | null> {
    const item = this.checkins.find((c) => c.id === checkinId && c.userId === userId);
    if (!item) return null;
    item.status = status;
    return item;
  }
}
