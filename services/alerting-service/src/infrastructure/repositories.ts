import type { SqlExecutor } from '@saferoam/contracts';
import type { AlertRecord, AlertRepository, AlertStatus } from '../domain/models.js';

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
  last_lat: string | null;
  last_lng: string | null;
  response_token_hash: string;
  is_read: boolean;
  created_at: string;
  resolved_at: string | null;
}

function mapAlertRow(r: AlertRow): AlertRecord {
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
    lastLat: r.last_lat,
    lastLng: r.last_lng,
    responseTokenHash: r.response_token_hash,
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

  public async listByUser(userId: string): Promise<AlertRecord[]> {
    const res = await this.db.query<AlertRow>(
      `SELECT * FROM alerts WHERE user_id = $1 ORDER BY created_at DESC`,
      [userId]
    );
    return res.rows.map(mapAlertRow);
  }

  public async create(a: AlertRecord): Promise<AlertRecord> {
    await this.db.query(
      `INSERT INTO alerts
        (id, idempotency_key, user_id, user_name, session_id, alert_type, severity, status, escalation_level, last_lat, last_lng, response_token_hash, is_read, created_at, resolved_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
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
        a.lastLat,
        a.lastLng,
        a.responseTokenHash,
        a.isRead,
        a.createdAt,
        a.resolvedAt,
      ]
    );
    return a;
  }

  public async update(a: AlertRecord): Promise<void> {
    await this.db.query(
      `UPDATE alerts SET status = $2, escalation_level = $3, is_read = $4, resolved_at = $5 WHERE id = $1`,
      [a.id, a.status, a.escalationLevel, a.isRead, a.resolvedAt]
    );
  }

  public async deleteByIdForUser(userId: string, alertId: string): Promise<boolean> {
    const res = await this.db.query(`DELETE FROM alerts WHERE id = $1 AND user_id = $2`, [alertId, userId]);
    return res.rowCount > 0;
  }
}

export class InMemoryAlertRepository implements AlertRepository {
  private readonly byId = new Map<string, AlertRecord>();
  private readonly byKey = new Map<string, string>();

  public async findByIdempotencyKey(key: string): Promise<AlertRecord | null> {
    const id = this.byKey.get(key);
    return id ? (this.byId.get(id) ?? null) : null;
  }

  public async findById(id: string): Promise<AlertRecord | null> {
    return this.byId.get(id) ?? null;
  }

  public async findByResponseTokenHash(tokenHash: string): Promise<AlertRecord | null> {
    return [...this.byId.values()].find((a) => a.responseTokenHash === tokenHash) ?? null;
  }

  public async listByUser(userId: string): Promise<AlertRecord[]> {
    return [...this.byId.values()]
      .filter((a) => a.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public async create(alert: AlertRecord): Promise<AlertRecord> {
    this.byId.set(alert.id, alert);
    this.byKey.set(alert.idempotencyKey, alert.id);
    return alert;
  }

  public async update(alert: AlertRecord): Promise<void> {
    this.byId.set(alert.id, alert);
  }

  public async deleteByIdForUser(userId: string, alertId: string): Promise<boolean> {
    const existing = this.byId.get(alertId);
    if (!existing || existing.userId !== userId) return false;
    this.byId.delete(alertId);
    this.byKey.delete(existing.idempotencyKey);
    return true;
  }
}
