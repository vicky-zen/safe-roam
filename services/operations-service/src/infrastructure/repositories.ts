import { decodeCursor, type SqlExecutor } from '@saferoam/contracts';
import type {
  FeatureFlag,
  OperationsRepository,
  StoredAuditLog,
  WebhookSubscription,
} from '../domain/models.js';

interface WebhookRow {
  id: string;
  name: string;
  target_url: string;
  events: string[] | string;
  secret_preview: string;
  secret_hash: string;
  enabled: boolean;
  created_at: string;
}

function mapWebhook(r: WebhookRow): WebhookSubscription {
  return {
    id: r.id,
    name: r.name,
    targetUrl: r.target_url,
    events: typeof r.events === 'string' ? (JSON.parse(r.events) as string[]) : r.events,
    secretPreview: r.secret_preview,
    secretHash: r.secret_hash,
    enabled: r.enabled,
    createdAt: r.created_at,
  };
}

export class PostgresOperationsRepository implements OperationsRepository {
  constructor(private readonly db: SqlExecutor) {}

  public async recordAudit(log: StoredAuditLog): Promise<StoredAuditLog> {
    await this.db.query(
      `INSERT INTO audit_logs (id, actor_id, actor_role, action, resource_type, resource_id, outcome, metadata, recorded_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)`,
      [
        log.id,
        log.actorId,
        log.actorRole,
        log.action,
        log.resourceType,
        log.resourceId,
        log.outcome,
        log.metadata ? JSON.stringify(log.metadata) : null,
        log.recordedAt,
      ]
    );
    return log;
  }

  public async listAuditLogs(limit: number, cursor?: string | null): Promise<StoredAuditLog[]> {
    const safeLimit = Math.min(Math.max(Math.trunc(limit) || 50, 1), 100);
    const params: unknown[] = [];
    let whereSql = '';
    if (cursor) {
      const cur = decodeCursor(cursor);
      params.push(cur.ts, cur.id);
      whereSql = `WHERE (recorded_at, id) < ($1::timestamptz, $2::uuid)`;
    }
    params.push(safeLimit + 1);
    const res = await this.db.query<{
      id: string;
      actor_id: string;
      actor_role: 'user' | 'admin' | 'system';
      action: string;
      resource_type: string;
      resource_id: string;
      outcome: 'success' | 'denied' | 'failure';
      metadata: Record<string, string | number | boolean | null> | null;
      recorded_at: string;
    }>(
      `SELECT * FROM audit_logs ${whereSql} ORDER BY recorded_at DESC, id DESC LIMIT $${params.length}`,
      params
    );
    return res.rows.map((r) => ({
      id: r.id,
      actorId: r.actor_id,
      actorRole: r.actor_role,
      action: r.action,
      resourceType: r.resource_type,
      resourceId: r.resource_id,
      outcome: r.outcome,
      metadata: r.metadata ?? undefined,
      recordedAt: r.recorded_at,
    }));
  }

  public async countAuditLogs(): Promise<number> {
    const res = await this.db.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM audit_logs`);
    return Number(res.rows[0]?.count ?? 0);
  }

  public async listFeatureFlags(): Promise<FeatureFlag[]> {
    const res = await this.db.query<{
      key: string;
      enabled: boolean;
      description: string;
      updated_at: string;
    }>(`SELECT key, enabled, description, updated_at FROM feature_flags ORDER BY key ASC`);
    return res.rows.map((r) => ({
      key: r.key,
      enabled: r.enabled,
      description: r.description,
      updatedAt: r.updated_at,
    }));
  }

  public async upsertFeatureFlag(key: string, enabled: boolean, description?: string): Promise<FeatureFlag> {
    const res = await this.db.query<{
      key: string;
      enabled: boolean;
      description: string;
      updated_at: string;
    }>(
      `INSERT INTO feature_flags (key, enabled, description, updated_at)
       VALUES ($1, $2, COALESCE($3, ''), NOW())
       ON CONFLICT (key) DO UPDATE
         SET enabled = EXCLUDED.enabled,
             description = COALESCE($3, feature_flags.description),
             updated_at = NOW()
       RETURNING key, enabled, description, updated_at`,
      [key, enabled, description ?? null]
    );
    const r = res.rows[0]!;
    return { key: r.key, enabled: r.enabled, description: r.description, updatedAt: r.updated_at };
  }

  public async listWebhooks(): Promise<WebhookSubscription[]> {
    const res = await this.db.query<WebhookRow>(`SELECT * FROM admin_webhooks ORDER BY created_at DESC`);
    return res.rows.map(mapWebhook);
  }

  public async createWebhook(hook: WebhookSubscription): Promise<WebhookSubscription> {
    await this.db.query(
      `INSERT INTO admin_webhooks (id, name, target_url, events, secret_preview, secret_hash, enabled, created_at)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8)`,
      [
        hook.id,
        hook.name,
        hook.targetUrl,
        JSON.stringify(hook.events),
        hook.secretPreview,
        hook.secretHash,
        hook.enabled,
        hook.createdAt,
      ]
    );
    return hook;
  }

  public async toggleWebhook(webhookId: string, enabled: boolean): Promise<WebhookSubscription | null> {
    const res = await this.db.query<WebhookRow>(
      `UPDATE admin_webhooks SET enabled = $2 WHERE id = $1 RETURNING *`,
      [webhookId, enabled]
    );
    return res.rows[0] ? mapWebhook(res.rows[0]) : null;
  }

  public async deleteWebhook(webhookId: string): Promise<boolean> {
    const res = await this.db.query(`DELETE FROM admin_webhooks WHERE id = $1`, [webhookId]);
    return res.rowCount > 0;
  }
}

export class InMemoryOperationsRepository implements OperationsRepository {
  private readonly webhooks: WebhookSubscription[] = [];
  private readonly auditLogs: StoredAuditLog[] = [];
  private readonly featureFlags = new Map<string, FeatureFlag>([
    [
      'kafka_event_pipeline',
      {
        key: 'kafka_event_pipeline',
        enabled: true,
        description: 'Publish location and safety events via Kafka Outbox',
        updatedAt: new Date().toISOString(),
      },
    ],
    [
      'late_arrival_scanner',
      {
        key: 'late_arrival_scanner',
        enabled: true,
        description: 'Evaluate 10-minute late arrival rule on active journeys',
        updatedAt: new Date().toISOString(),
      },
    ],
    [
      'covert_duress_escalation',
      {
        key: 'covert_duress_escalation',
        enabled: true,
        description: 'Trigger silent alert escalation on duress authentication',
        updatedAt: new Date().toISOString(),
      },
    ],
  ]);

  public async recordAudit(log: StoredAuditLog): Promise<StoredAuditLog> {
    this.auditLogs.unshift(log);
    return log;
  }

  public async listAuditLogs(limit: number, cursor?: string | null): Promise<StoredAuditLog[]> {
    const safeLimit = Math.min(Math.max(Math.trunc(limit) || 50, 1), 100);
    const sorted = [...this.auditLogs].sort((a, b) => {
      const diff = Date.parse(b.recordedAt) - Date.parse(a.recordedAt);
      return diff !== 0 ? diff : b.id.localeCompare(a.id);
    });
    const cur = cursor ? decodeCursor(cursor) : null;
    const curEpoch = cur ? Date.parse(cur.ts) : null;
    const filtered = cur
      ? sorted.filter((log) => {
          const ts = Date.parse(log.recordedAt);
          if (ts < curEpoch!) return true;
          if (ts > curEpoch!) return false;
          return log.id.localeCompare(cur.id) < 0;
        })
      : sorted;
    return filtered.slice(0, safeLimit + 1);
  }

  public async countAuditLogs(): Promise<number> {
    return this.auditLogs.length;
  }

  public async listFeatureFlags(): Promise<FeatureFlag[]> {
    return [...this.featureFlags.values()];
  }

  public async upsertFeatureFlag(key: string, enabled: boolean, description?: string): Promise<FeatureFlag> {
    const existing = this.featureFlags.get(key);
    const updated: FeatureFlag = {
      key,
      enabled,
      description: description ?? existing?.description ?? '',
      updatedAt: new Date().toISOString(),
    };
    this.featureFlags.set(key, updated);
    return updated;
  }

  public async listWebhooks(): Promise<WebhookSubscription[]> {
    return [...this.webhooks];
  }

  public async createWebhook(hook: WebhookSubscription): Promise<WebhookSubscription> {
    this.webhooks.unshift(hook);
    return hook;
  }

  public async toggleWebhook(webhookId: string, enabled: boolean): Promise<WebhookSubscription | null> {
    const hook = this.webhooks.find((w) => w.id === webhookId);
    if (!hook) return null;
    hook.enabled = enabled;
    return hook;
  }

  public async deleteWebhook(webhookId: string): Promise<boolean> {
    const idx = this.webhooks.findIndex((w) => w.id === webhookId);
    if (idx === -1) return false;
    this.webhooks.splice(idx, 1);
    return true;
  }
}
