import crypto from 'node:crypto';
import {
  AUDIT_CHAIN_GENESIS_HASH,
  AUDIT_CHAIN_VERSION,
  computeAuditEntryHash,
  ConflictError,
  decodeCursor,
  resolveAuditChainHmacKey,
  verifyAuditLogChain,
  type AccessGrantDurationHours,
  type AccessGrantStatus,
  type AuditChainVerificationResult,
  type ChainedAuditEntry,
  type GrantableAdminRole,
  type IncidentSeverity,
  type IncidentStatus,
  type SqlExecutor,
  type SupportTicketPriority,
  type SupportTicketStatus,
} from '@saferoam/contracts';
import type {
  AdminAccessGrant,
  AdminAccessGrantEvent,
  AdminIncident,
  AdminIncidentEvent,
  FeatureFlag,
  ListAccessGrantsOptions,
  ListIncidentsOptions,
  ListSupportTicketsOptions,
  OperationsRepository,
  StoredAuditLog,
  SupportTicket,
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

interface IncidentRow {
  id: string;
  title: string;
  description: string;
  severity: IncidentSeverity;
  status: IncidentStatus;
  linked_alert_id: string | null;
  linked_session_id: string | null;
  user_id: string | null;
  responders: string[] | string;
  root_cause: string | null;
  postmortem: string | null;
  version: number;
  created_by: string;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
}

interface IncidentEventRow {
  id: string;
  incident_id: string;
  event: string;
  actor_id: string;
  actor_role: string;
  recorded_at: string;
}

interface SupportTicketRow {
  id: string;
  user_id: string | null;
  subject: string;
  description: string;
  priority: SupportTicketPriority;
  status: SupportTicketStatus;
  assigned_to: string | null;
  sla_deadline: string;
  resolution_note: string | null;
  version: number;
  created_by: string;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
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

function mapIncident(r: IncidentRow): AdminIncident {
  return {
    id: r.id,
    title: r.title,
    description: r.description,
    severity: r.severity,
    status: r.status,
    linkedAlertId: r.linked_alert_id,
    linkedSessionId: r.linked_session_id,
    userId: r.user_id,
    responders: typeof r.responders === 'string' ? (JSON.parse(r.responders) as string[]) : r.responders,
    rootCause: r.root_cause,
    postmortem: r.postmortem,
    version: Number(r.version),
    createdBy: r.created_by,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    resolvedAt: r.resolved_at,
  };
}

function mapIncidentEvent(r: IncidentEventRow): AdminIncidentEvent {
  return {
    id: r.id,
    incidentId: r.incident_id,
    event: r.event,
    actorId: r.actor_id,
    actorRole: r.actor_role,
    recordedAt: r.recorded_at,
  };
}

function mapSupportTicket(r: SupportTicketRow): SupportTicket {
  return {
    id: r.id,
    userId: r.user_id,
    subject: r.subject,
    description: r.description,
    priority: r.priority,
    status: r.status,
    assignedTo: r.assigned_to,
    slaDeadline: r.sla_deadline,
    resolutionNote: r.resolution_note,
    version: Number(r.version),
    createdBy: r.created_by,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    resolvedAt: r.resolved_at,
  };
}

function normalizeAuditTimestamp(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export class PostgresOperationsRepository implements OperationsRepository {
  private readonly hmacKey: string | undefined;

  constructor(
    private readonly db: SqlExecutor,
    options: { readonly auditChainHmacKey?: string } = {}
  ) {
    this.hmacKey = resolveAuditChainHmacKey(options.auditChainHmacKey);
  }

  public async recordAudit(log: StoredAuditLog): Promise<StoredAuditLog> {
    const recordedAtIso = normalizeAuditTimestamp(log.recordedAt);
    return this.db.withTransaction(async (tx) => {
      // Serialize chain appends across replicas to prevent forks
      await tx.query(`SELECT pg_advisory_xact_lock(741852963)`);
      const latestRes = await tx.query<{ seq: string | number; entry_hash: string | null }>(
        `SELECT seq, entry_hash FROM audit_logs ORDER BY seq DESC LIMIT 1`
      );
      const latest = latestRes.rows[0];
      const nextSeq = latest ? Number(latest.seq) + 1 : 1;
      const prevHash = latest?.entry_hash ?? AUDIT_CHAIN_GENESIS_HASH;
      const entryHash = computeAuditEntryHash(
        {
          chainVersion: AUDIT_CHAIN_VERSION,
          seq: nextSeq,
          id: log.id,
          actorId: log.actorId,
          actorRole: log.actorRole,
          action: log.action,
          resourceType: log.resourceType,
          resourceId: log.resourceId,
          outcome: log.outcome,
          metadata: log.metadata ?? null,
          recordedAt: recordedAtIso,
        },
        prevHash,
        this.hmacKey
      );

      await tx.query(
        `INSERT INTO audit_logs
           (id, actor_id, actor_role, action, resource_type, resource_id, outcome, metadata, recorded_at, seq, prev_hash, entry_hash, chain_version)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12, $13)`,
        [
          log.id,
          log.actorId,
          log.actorRole,
          log.action,
          log.resourceType,
          log.resourceId,
          log.outcome,
          log.metadata ? JSON.stringify(log.metadata) : null,
          recordedAtIso,
          nextSeq,
          prevHash,
          entryHash,
          AUDIT_CHAIN_VERSION,
        ]
      );

      return {
        ...log,
        recordedAt: recordedAtIso,
        seq: nextSeq,
        prevHash,
        entryHash,
        chainVersion: AUDIT_CHAIN_VERSION,
      };
    });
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
      recorded_at: string | Date;
      seq?: string | number | null;
      prev_hash?: string | null;
      entry_hash?: string | null;
      chain_version?: number | null;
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
      recordedAt: r.recorded_at instanceof Date ? r.recorded_at.toISOString() : r.recorded_at,
      seq: r.seq != null ? Number(r.seq) : undefined,
      prevHash: r.prev_hash ?? undefined,
      entryHash: r.entry_hash ?? undefined,
      chainVersion: r.chain_version ?? undefined,
    }));
  }

  public async countAuditLogs(): Promise<number> {
    const res = await this.db.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM audit_logs`);
    return Number(res.rows[0]?.count ?? 0);
  }

  public async verifyAuditChain(): Promise<AuditChainVerificationResult> {
    const res = await this.db.query<{
      id: string;
      actor_id: string;
      actor_role: string;
      action: string;
      resource_type: string;
      resource_id: string;
      outcome: string;
      metadata: Record<string, unknown> | null;
      recorded_at: string | Date;
      seq: string | number;
      prev_hash: string | null;
      entry_hash: string | null;
      chain_version: number;
    }>(
      `SELECT id, actor_id, actor_role, action, resource_type, resource_id, outcome, metadata, recorded_at, seq, prev_hash, entry_hash, chain_version
       FROM audit_logs
       ORDER BY seq ASC`
    );

    const entries: ChainedAuditEntry[] = res.rows.map((r) => ({
      chainVersion: Number(r.chain_version ?? AUDIT_CHAIN_VERSION),
      seq: Number(r.seq),
      id: r.id,
      actorId: r.actor_id,
      actorRole: r.actor_role,
      action: r.action,
      resourceType: r.resource_type,
      resourceId: r.resource_id,
      outcome: r.outcome,
      metadata: r.metadata ?? null,
      recordedAt: normalizeAuditTimestamp(r.recorded_at),
      prevHash: r.prev_hash ?? '',
      entryHash: r.entry_hash ?? '',
    }));

    return verifyAuditLogChain(entries, this.hmacKey);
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

  // ── Incidents (insert-only events written transactionally) ──
  public async createIncidentWithEvent(
    incident: AdminIncident,
    events: readonly AdminIncidentEvent[]
  ): Promise<{ incident: AdminIncident; events: AdminIncidentEvent[] }> {
    return this.db.withTransaction(async (tx) => {
      await tx.query(
        `INSERT INTO admin_incidents
           (id, title, description, severity, status, linked_alert_id, linked_session_id, user_id, responders, root_cause, postmortem, version, created_by, created_at, updated_at, resolved_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12, $13, $14, $15, $16)`,
        [
          incident.id,
          incident.title,
          incident.description,
          incident.severity,
          incident.status,
          incident.linkedAlertId,
          incident.linkedSessionId,
          incident.userId,
          JSON.stringify(incident.responders),
          incident.rootCause,
          incident.postmortem,
          incident.version,
          incident.createdBy,
          incident.createdAt,
          incident.updatedAt,
          incident.resolvedAt,
        ]
      );
      for (const ev of events) {
        await tx.query(
          `INSERT INTO admin_incident_events (id, incident_id, event, actor_id, actor_role, recorded_at)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [ev.id, ev.incidentId, ev.event, ev.actorId, ev.actorRole, ev.recordedAt]
        );
      }
      return { incident, events: [...events] };
    });
  }

  public async getIncidentById(incidentId: string): Promise<AdminIncident | null> {
    const res = await this.db.query<IncidentRow>(`SELECT * FROM admin_incidents WHERE id = $1`, [
      incidentId,
    ]);
    return res.rows[0] ? mapIncident(res.rows[0]) : null;
  }

  public async updateIncidentWithEvent(
    incident: AdminIncident,
    expectedVersion: number,
    events: readonly AdminIncidentEvent[]
  ): Promise<AdminIncident | null> {
    return this.db.withTransaction(async (tx) => {
      const res = await tx.query<IncidentRow>(
        `UPDATE admin_incidents
         SET title = $3,
             description = $4,
             severity = $5,
             status = $6,
             responders = $7::jsonb,
             root_cause = $8,
             postmortem = $9,
             version = version + 1,
             updated_at = $10,
             resolved_at = $11
         WHERE id = $1 AND version = $2
         RETURNING *`,
        [
          incident.id,
          expectedVersion,
          incident.title,
          incident.description,
          incident.severity,
          incident.status,
          JSON.stringify(incident.responders),
          incident.rootCause,
          incident.postmortem,
          incident.updatedAt,
          incident.resolvedAt,
        ]
      );
      if (!res.rows[0]) {
        return null;
      }
      for (const ev of events) {
        await tx.query(
          `INSERT INTO admin_incident_events (id, incident_id, event, actor_id, actor_role, recorded_at)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [ev.id, ev.incidentId, ev.event, ev.actorId, ev.actorRole, ev.recordedAt]
        );
      }
      return mapIncident(res.rows[0]);
    });
  }

  public async listIncidents(options: ListIncidentsOptions = {}): Promise<AdminIncident[]> {
    const limit = Math.min(Math.max(Math.trunc(options.limit ?? 25) || 25, 1), 100);
    const params: unknown[] = [];
    const clauses: string[] = [];
    if (options.status) {
      params.push(options.status);
      clauses.push(`status = $${params.length}`);
    }
    if (options.severity) {
      params.push(options.severity);
      clauses.push(`severity = $${params.length}`);
    }
    if (options.responder) {
      params.push(JSON.stringify([options.responder]));
      clauses.push(`responders @> $${params.length}::jsonb`);
    }
    if (options.cursor) {
      const cur = decodeCursor(options.cursor);
      params.push(cur.ts, cur.id);
      clauses.push(`(created_at, id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
    }
    params.push(limit + 1);
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const res = await this.db.query<IncidentRow>(
      `SELECT * FROM admin_incidents ${whereSql} ORDER BY created_at DESC, id DESC LIMIT $${params.length}`,
      params
    );
    return res.rows.map(mapIncident);
  }

  public async countIncidents(
    options: Omit<ListIncidentsOptions, 'limit' | 'cursor'> = {}
  ): Promise<number> {
    const params: unknown[] = [];
    const clauses: string[] = [];
    if (options.status) {
      params.push(options.status);
      clauses.push(`status = $${params.length}`);
    }
    if (options.severity) {
      params.push(options.severity);
      clauses.push(`severity = $${params.length}`);
    }
    if (options.responder) {
      params.push(JSON.stringify([options.responder]));
      clauses.push(`responders @> $${params.length}::jsonb`);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const res = await this.db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM admin_incidents ${whereSql}`,
      params
    );
    return Number(res.rows[0]?.count ?? 0);
  }

  public async listIncidentEventsByIncidentIds(
    incidentIds: readonly string[]
  ): Promise<Map<string, AdminIncidentEvent[]>> {
    const map = new Map<string, AdminIncidentEvent[]>();
    if (incidentIds.length === 0) return map;
    const res = await this.db.query<IncidentEventRow>(
      `SELECT * FROM admin_incident_events
       WHERE incident_id = ANY($1::uuid[])
       ORDER BY recorded_at ASC, id ASC`,
      [[...incidentIds]]
    );
    for (const row of res.rows) {
      const ev = mapIncidentEvent(row);
      const list = map.get(ev.incidentId) ?? [];
      list.push(ev);
      map.set(ev.incidentId, list);
    }
    return map;
  }

  // ── Support Tickets ─────────────────────────────────────────
  public async createSupportTicket(ticket: SupportTicket): Promise<SupportTicket> {
    await this.db.query(
      `INSERT INTO support_tickets
         (id, user_id, subject, description, priority, status, assigned_to, sla_deadline, resolution_note, version, created_by, created_at, updated_at, resolved_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [
        ticket.id,
        ticket.userId,
        ticket.subject,
        ticket.description,
        ticket.priority,
        ticket.status,
        ticket.assignedTo,
        ticket.slaDeadline,
        ticket.resolutionNote,
        ticket.version,
        ticket.createdBy,
        ticket.createdAt,
        ticket.updatedAt,
        ticket.resolvedAt,
      ]
    );
    return ticket;
  }

  public async getSupportTicketById(ticketId: string): Promise<SupportTicket | null> {
    const res = await this.db.query<SupportTicketRow>(
      `SELECT * FROM support_tickets WHERE id = $1`,
      [ticketId]
    );
    return res.rows[0] ? mapSupportTicket(res.rows[0]) : null;
  }

  public async updateSupportTicket(
    ticket: SupportTicket,
    expectedVersion: number
  ): Promise<SupportTicket | null> {
    const res = await this.db.query<SupportTicketRow>(
      `UPDATE support_tickets
       SET subject = $3,
           description = $4,
           priority = $5,
           status = $6,
           assigned_to = $7,
           sla_deadline = $8,
           resolution_note = $9,
           version = version + 1,
           updated_at = $10,
           resolved_at = $11
       WHERE id = $1 AND version = $2
       RETURNING *`,
      [
        ticket.id,
        expectedVersion,
        ticket.subject,
        ticket.description,
        ticket.priority,
        ticket.status,
        ticket.assignedTo,
        ticket.slaDeadline,
        ticket.resolutionNote,
        ticket.updatedAt,
        ticket.resolvedAt,
      ]
    );
    return res.rows[0] ? mapSupportTicket(res.rows[0]) : null;
  }

  public async listSupportTickets(
    options: ListSupportTicketsOptions = {}
  ): Promise<SupportTicket[]> {
    const limit = Math.min(Math.max(Math.trunc(options.limit ?? 25) || 25, 1), 100);
    const params: unknown[] = [];
    const clauses: string[] = [];
    if (options.status) {
      params.push(options.status);
      clauses.push(`status = $${params.length}`);
    }
    if (options.priority) {
      params.push(options.priority);
      clauses.push(`priority = $${params.length}`);
    }
    if (options.assignedTo) {
      params.push(options.assignedTo);
      clauses.push(`assigned_to = $${params.length}`);
    }
    if (options.cursor) {
      const cur = decodeCursor(options.cursor);
      params.push(cur.ts, cur.id);
      clauses.push(`(created_at, id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
    }
    params.push(limit + 1);
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const res = await this.db.query<SupportTicketRow>(
      `SELECT * FROM support_tickets ${whereSql} ORDER BY created_at DESC, id DESC LIMIT $${params.length}`,
      params
    );
    return res.rows.map(mapSupportTicket);
  }

  public async countSupportTickets(
    options: Omit<ListSupportTicketsOptions, 'limit' | 'cursor'> = {}
  ): Promise<number> {
    const params: unknown[] = [];
    const clauses: string[] = [];
    if (options.status) {
      params.push(options.status);
      clauses.push(`status = $${params.length}`);
    }
    if (options.priority) {
      params.push(options.priority);
      clauses.push(`priority = $${params.length}`);
    }
    if (options.assignedTo) {
      params.push(options.assignedTo);
      clauses.push(`assigned_to = $${params.length}`);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const res = await this.db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM support_tickets ${whereSql}`,
      params
    );
    return Number(res.rows[0]?.count ?? 0);
  }

  // ── Governance Grants (insert-only events, optimistic locking) ──
  public async createAccessGrantWithEvent(
    grant: AdminAccessGrant,
    event: AdminAccessGrantEvent
  ): Promise<{ grant: AdminAccessGrant; events: AdminAccessGrantEvent[] }> {
    const nowIso = new Date().toISOString();
    try {
      return await this.db.withTransaction(async (tx) => {
        // Expire stale pending/approved grants for the same (target_admin_id, target_role)
        // inside the same transaction so the partial unique index does not block re-requests.
        const expiredRes = await tx.query<{ id: string }>(
          `UPDATE admin_access_grants
              SET status = 'expired',
                  version = version + 1,
                  updated_at = $3::timestamptz
            WHERE target_admin_id = $1
              AND target_role = $2
              AND status IN ('pending', 'pending_second_approval', 'approved')
              AND expires_at <= $3::timestamptz
            RETURNING id`,
          [grant.targetAdminId, grant.targetRole, nowIso]
        );
        for (const row of expiredRes.rows) {
          await tx.query(
            `INSERT INTO admin_access_grant_events
               (id, grant_id, event, actor_id, actor_role, recorded_at)
             VALUES ($1, $2, 'expired', 'system', 'system', $3::timestamptz)`,
            [crypto.randomUUID(), row.id, nowIso]
          );
        }

        await tx.query(
          `INSERT INTO admin_access_grants
             (id, requester_id, target_admin_id, target_role, duration_hours, reason, status,
              requested_at, expires_at, approved_by, approved_at, second_approved_by, second_approved_at,
              rejected_by, rejected_at, revoked_by, revoked_at, decision_note, version, updated_at)
           VALUES
             ($1, $2, $3, $4, $5, $6, $7,
              $8, $9, $10, $11, $12, $13,
              $14, $15, $16, $17, $18, $19, $20)`,
          [
            grant.id,
            grant.requesterId,
            grant.targetAdminId,
            grant.targetRole,
            grant.durationHours,
            grant.reason,
            grant.status,
            grant.requestedAt,
            grant.expiresAt,
            grant.approvedBy,
            grant.approvedAt,
            grant.secondApprovedBy,
            grant.secondApprovedAt,
            grant.rejectedBy,
            grant.rejectedAt,
            grant.revokedBy,
            grant.revokedAt,
            grant.decisionNote,
            grant.version,
            grant.updatedAt,
          ]
        );
        await tx.query(
          `INSERT INTO admin_access_grant_events
             (id, grant_id, event, actor_id, actor_role, recorded_at)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [event.id, event.grantId, event.event, event.actorId, event.actorRole, event.recordedAt]
        );
        return { grant: { ...grant }, events: [{ ...event }] };
      });
    } catch (err) {
      if ((err as { code?: string })?.code === '23505') {
        throw new ConflictError(
          `An active or pending "${grant.targetRole}" grant already exists for this administrator.`
        );
      }
      throw err;
    }
  }

  public async getAccessGrantById(grantId: string): Promise<AdminAccessGrant | null> {
    const res = await this.db.query<AccessGrantRow>(
      `SELECT * FROM admin_access_grants WHERE id = $1 LIMIT 1`,
      [grantId]
    );
    return res.rows[0] ? mapAccessGrant(res.rows[0]) : null;
  }

  public async updateAccessGrantWithEvent(
    grant: AdminAccessGrant,
    expectedVersion: number,
    event: AdminAccessGrantEvent
  ): Promise<AdminAccessGrant | null> {
    return this.db.withTransaction(async (tx) => {
      const res = await tx.query<AccessGrantRow>(
        `UPDATE admin_access_grants
         SET status = $3,
             expires_at = $4,
             approved_by = $5,
             approved_at = $6,
             second_approved_by = $7,
             second_approved_at = $8,
             rejected_by = $9,
             rejected_at = $10,
             revoked_by = $11,
             revoked_at = $12,
             decision_note = $13,
             version = version + 1,
             updated_at = $14
         WHERE id = $1 AND version = $2
         RETURNING *`,
        [
          grant.id,
          expectedVersion,
          grant.status,
          grant.expiresAt,
          grant.approvedBy,
          grant.approvedAt,
          grant.secondApprovedBy,
          grant.secondApprovedAt,
          grant.rejectedBy,
          grant.rejectedAt,
          grant.revokedBy,
          grant.revokedAt,
          grant.decisionNote,
          grant.updatedAt,
        ]
      );
      if (res.rows.length === 0) return null;
      await tx.query(
        `INSERT INTO admin_access_grant_events
           (id, grant_id, event, actor_id, actor_role, recorded_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [event.id, event.grantId, event.event, event.actorId, event.actorRole, event.recordedAt]
      );
      return mapAccessGrant(res.rows[0]!);
    });
  }

  public async listAccessGrants(options: ListAccessGrantsOptions = {}): Promise<AdminAccessGrant[]> {
    const limit = Math.min(Math.max(Math.trunc(options.limit ?? 25) || 25, 1), 100);
    const params: unknown[] = [];
    const clauses: string[] = [];
    if (options.status) {
      params.push(options.status);
      clauses.push(`status = $${params.length}`);
    }
    if (options.targetRole) {
      params.push(options.targetRole);
      clauses.push(`target_role = $${params.length}`);
    }
    if (options.requesterId) {
      params.push(options.requesterId);
      clauses.push(`requester_id = $${params.length}`);
    }
    if (options.targetAdminId) {
      params.push(options.targetAdminId);
      clauses.push(`target_admin_id = $${params.length}`);
    }
    if (options.visibleToAdminId) {
      params.push(options.visibleToAdminId);
      clauses.push(`(requester_id = $${params.length} OR target_admin_id = $${params.length})`);
    }
    if (options.cursor) {
      const cur = decodeCursor(options.cursor);
      params.push(cur.ts, cur.id);
      clauses.push(`(requested_at, id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
    }
    params.push(limit + 1);
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const res = await this.db.query<AccessGrantRow>(
      `SELECT * FROM admin_access_grants ${whereSql} ORDER BY requested_at DESC, id DESC LIMIT $${params.length}`,
      params
    );
    return res.rows.map(mapAccessGrant);
  }

  public async countAccessGrants(
    options: Omit<ListAccessGrantsOptions, 'limit' | 'cursor'> = {}
  ): Promise<number> {
    const params: unknown[] = [];
    const clauses: string[] = [];
    if (options.status) {
      params.push(options.status);
      clauses.push(`status = $${params.length}`);
    }
    if (options.targetRole) {
      params.push(options.targetRole);
      clauses.push(`target_role = $${params.length}`);
    }
    if (options.requesterId) {
      params.push(options.requesterId);
      clauses.push(`requester_id = $${params.length}`);
    }
    if (options.targetAdminId) {
      params.push(options.targetAdminId);
      clauses.push(`target_admin_id = $${params.length}`);
    }
    if (options.visibleToAdminId) {
      params.push(options.visibleToAdminId);
      clauses.push(`(requester_id = $${params.length} OR target_admin_id = $${params.length})`);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const res = await this.db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM admin_access_grants ${whereSql}`,
      params
    );
    return Number(res.rows[0]?.count ?? 0);
  }

  public async listActiveApprovedGrantsForAdmin(
    targetAdminId: string,
    nowIso: string
  ): Promise<AdminAccessGrant[]> {
    const res = await this.db.query<AccessGrantRow>(
      `SELECT * FROM admin_access_grants
       WHERE target_admin_id = $1 AND status = 'approved' AND expires_at > $2::timestamptz`,
      [targetAdminId, nowIso]
    );
    return res.rows.map(mapAccessGrant);
  }

  public async listAccessGrantEventsByGrantIds(
    grantIds: readonly string[]
  ): Promise<Map<string, AdminAccessGrantEvent[]>> {
    const map = new Map<string, AdminAccessGrantEvent[]>();
    if (grantIds.length === 0) return map;
    const res = await this.db.query<AccessGrantEventRow>(
      `SELECT * FROM admin_access_grant_events
       WHERE grant_id = ANY($1::uuid[])
       ORDER BY recorded_at ASC, id ASC`,
      [[...grantIds]]
    );
    for (const r of res.rows) {
      const ev: AdminAccessGrantEvent = {
        id: r.id,
        grantId: r.grant_id,
        event: r.event,
        actorId: r.actor_id,
        actorRole: r.actor_role,
        recordedAt: r.recorded_at,
      };
      const list = map.get(ev.grantId) ?? [];
      list.push(ev);
      map.set(ev.grantId, list);
    }
    return map;
  }

  public async countRecentAccessGrantsByRequester(
    requesterId: string,
    sinceIso: string
  ): Promise<number> {
    const res = await this.db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM admin_access_grants
       WHERE requester_id = $1 AND requested_at >= $2::timestamptz`,
      [requesterId, sinceIso]
    );
    return Number(res.rows[0]?.count ?? 0);
  }
}

interface AccessGrantRow {
  id: string;
  requester_id: string;
  target_admin_id: string;
  target_role: string;
  duration_hours: number;
  reason: string;
  status: string;
  requested_at: string;
  expires_at: string;
  approved_by: string | null;
  approved_at: string | null;
  second_approved_by: string | null;
  second_approved_at: string | null;
  rejected_by: string | null;
  rejected_at: string | null;
  revoked_by: string | null;
  revoked_at: string | null;
  decision_note: string | null;
  version: number;
  updated_at: string;
}

interface AccessGrantEventRow {
  id: string;
  grant_id: string;
  event: string;
  actor_id: string;
  actor_role: string;
  recorded_at: string;
}

function mapAccessGrant(r: AccessGrantRow): AdminAccessGrant {
  return {
    id: r.id,
    requesterId: r.requester_id,
    targetAdminId: r.target_admin_id,
    targetRole: r.target_role as GrantableAdminRole,
    durationHours: Number(r.duration_hours) as AccessGrantDurationHours,
    reason: r.reason,
    status: r.status as AccessGrantStatus,
    requestedAt: r.requested_at,
    expiresAt: r.expires_at,
    approvedBy: r.approved_by,
    approvedAt: r.approved_at,
    secondApprovedBy: r.second_approved_by,
    secondApprovedAt: r.second_approved_at,
    rejectedBy: r.rejected_by,
    rejectedAt: r.rejected_at,
    revokedBy: r.revoked_by,
    revokedAt: r.revoked_at,
    decisionNote: r.decision_note,
    version: Number(r.version),
    updatedAt: r.updated_at,
  };
}

export class InMemoryOperationsRepository implements OperationsRepository {
  private readonly webhooks: WebhookSubscription[] = [];
  private readonly auditLogs: StoredAuditLog[] = [];
  private readonly incidents = new Map<string, AdminIncident>();
  private readonly incidentEvents: AdminIncidentEvent[] = []; // Insert-only
  private readonly supportTickets = new Map<string, SupportTicket>();
  private readonly accessGrants = new Map<string, AdminAccessGrant>();
  private readonly accessGrantEvents: AdminAccessGrantEvent[] = []; // Insert-only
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

  private readonly auditChainHmacKey: string | undefined;

  constructor(options: { readonly auditChainHmacKey?: string } = {}) {
    this.auditChainHmacKey = resolveAuditChainHmacKey(options.auditChainHmacKey);
  }

  public async recordAudit(log: StoredAuditLog): Promise<StoredAuditLog> {
    const recordedAtIso = normalizeAuditTimestamp(log.recordedAt);
    const latest = this.auditLogs[0];
    const nextSeq = latest?.seq !== undefined ? latest.seq + 1 : 1;
    const prevHash = latest?.entryHash ?? AUDIT_CHAIN_GENESIS_HASH;
    const entryHash = computeAuditEntryHash(
      {
        chainVersion: AUDIT_CHAIN_VERSION,
        seq: nextSeq,
        id: log.id,
        actorId: log.actorId,
        actorRole: log.actorRole,
        action: log.action,
        resourceType: log.resourceType,
        resourceId: log.resourceId,
        outcome: log.outcome,
        metadata: log.metadata ?? null,
        recordedAt: recordedAtIso,
      },
      prevHash,
      this.auditChainHmacKey
    );
    const stored: StoredAuditLog = {
      ...log,
      recordedAt: recordedAtIso,
      seq: nextSeq,
      prevHash,
      entryHash,
      chainVersion: AUDIT_CHAIN_VERSION,
    };
    this.auditLogs.unshift(stored);
    return stored;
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

  public async verifyAuditChain(): Promise<AuditChainVerificationResult> {
    const entries: ChainedAuditEntry[] = this.auditLogs.map((log) => ({
      chainVersion: log.chainVersion ?? AUDIT_CHAIN_VERSION,
      seq: log.seq ?? 0,
      id: log.id,
      actorId: log.actorId,
      actorRole: log.actorRole,
      action: log.action,
      resourceType: log.resourceType,
      resourceId: log.resourceId,
      outcome: log.outcome,
      metadata: log.metadata ?? null,
      recordedAt: normalizeAuditTimestamp(log.recordedAt),
      prevHash: log.prevHash ?? '',
      entryHash: log.entryHash ?? '',
    }));
    return verifyAuditLogChain(entries, this.auditChainHmacKey);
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

  // ── Incidents (insert-only events) ──────────────────────────
  public async createIncidentWithEvent(
    incident: AdminIncident,
    events: readonly AdminIncidentEvent[]
  ): Promise<{ incident: AdminIncident; events: AdminIncidentEvent[] }> {
    const copy: AdminIncident = { ...incident, responders: [...incident.responders] };
    this.incidents.set(copy.id, copy);
    const evCopies = events.map((e) => Object.freeze({ ...e }));
    this.incidentEvents.push(...evCopies);
    return { incident: { ...copy, responders: [...copy.responders] }, events: evCopies };
  }

  public async getIncidentById(incidentId: string): Promise<AdminIncident | null> {
    const found = this.incidents.get(incidentId);
    return found ? { ...found, responders: [...found.responders] } : null;
  }

  public async updateIncidentWithEvent(
    incident: AdminIncident,
    expectedVersion: number,
    events: readonly AdminIncidentEvent[]
  ): Promise<AdminIncident | null> {
    const existing = this.incidents.get(incident.id);
    if (!existing || existing.version !== expectedVersion) {
      return null;
    }
    const next: AdminIncident = {
      ...incident,
      responders: [...incident.responders],
      version: existing.version + 1,
    };
    this.incidents.set(next.id, next);
    const evCopies = events.map((e) => Object.freeze({ ...e }));
    this.incidentEvents.push(...evCopies);
    return { ...next, responders: [...next.responders] };
  }

  public async listIncidents(options: ListIncidentsOptions = {}): Promise<AdminIncident[]> {
    const limit = Math.min(Math.max(Math.trunc(options.limit ?? 25) || 25, 1), 100);
    let rows = [...this.incidents.values()].filter((i) => {
      if (options.status && i.status !== options.status) return false;
      if (options.severity && i.severity !== options.severity) return false;
      if (options.responder && !i.responders.includes(options.responder)) return false;
      return true;
    });
    rows.sort((a, b) => {
      const diff = Date.parse(b.createdAt) - Date.parse(a.createdAt);
      return diff !== 0 ? diff : b.id.localeCompare(a.id);
    });
    if (options.cursor) {
      const cur = decodeCursor(options.cursor);
      const curEpoch = Date.parse(cur.ts);
      rows = rows.filter((i) => {
        const ts = Date.parse(i.createdAt);
        if (ts < curEpoch) return true;
        if (ts > curEpoch) return false;
        return i.id.localeCompare(cur.id) < 0;
      });
    }
    return rows.slice(0, limit + 1).map((i) => ({ ...i, responders: [...i.responders] }));
  }

  public async countIncidents(
    options: Omit<ListIncidentsOptions, 'limit' | 'cursor'> = {}
  ): Promise<number> {
    return [...this.incidents.values()].filter((i) => {
      if (options.status && i.status !== options.status) return false;
      if (options.severity && i.severity !== options.severity) return false;
      if (options.responder && !i.responders.includes(options.responder)) return false;
      return true;
    }).length;
  }

  public async listIncidentEventsByIncidentIds(
    incidentIds: readonly string[]
  ): Promise<Map<string, AdminIncidentEvent[]>> {
    const set = new Set(incidentIds);
    const map = new Map<string, AdminIncidentEvent[]>();
    const filtered = this.incidentEvents
      .filter((e) => set.has(e.incidentId))
      .sort((a, b) => {
        const diff = Date.parse(a.recordedAt) - Date.parse(b.recordedAt);
        return diff !== 0 ? diff : a.id.localeCompare(b.id);
      });
    for (const ev of filtered) {
      const list = map.get(ev.incidentId) ?? [];
      list.push({ ...ev });
      map.set(ev.incidentId, list);
    }
    return map;
  }

  // ── Support Tickets ─────────────────────────────────────────
  public async createSupportTicket(ticket: SupportTicket): Promise<SupportTicket> {
    const copy: SupportTicket = { ...ticket };
    this.supportTickets.set(copy.id, copy);
    return { ...copy };
  }

  public async getSupportTicketById(ticketId: string): Promise<SupportTicket | null> {
    const found = this.supportTickets.get(ticketId);
    return found ? { ...found } : null;
  }

  public async updateSupportTicket(
    ticket: SupportTicket,
    expectedVersion: number
  ): Promise<SupportTicket | null> {
    const existing = this.supportTickets.get(ticket.id);
    if (!existing || existing.version !== expectedVersion) {
      return null;
    }
    const next: SupportTicket = { ...ticket, version: existing.version + 1 };
    this.supportTickets.set(next.id, next);
    return { ...next };
  }

  public async listSupportTickets(
    options: ListSupportTicketsOptions = {}
  ): Promise<SupportTicket[]> {
    const limit = Math.min(Math.max(Math.trunc(options.limit ?? 25) || 25, 1), 100);
    let rows = [...this.supportTickets.values()].filter((t) => {
      if (options.status && t.status !== options.status) return false;
      if (options.priority && t.priority !== options.priority) return false;
      if (options.assignedTo && t.assignedTo !== options.assignedTo) return false;
      return true;
    });
    rows.sort((a, b) => {
      const diff = Date.parse(b.createdAt) - Date.parse(a.createdAt);
      return diff !== 0 ? diff : b.id.localeCompare(a.id);
    });
    if (options.cursor) {
      const cur = decodeCursor(options.cursor);
      const curEpoch = Date.parse(cur.ts);
      rows = rows.filter((t) => {
        const ts = Date.parse(t.createdAt);
        if (ts < curEpoch) return true;
        if (ts > curEpoch) return false;
        return t.id.localeCompare(cur.id) < 0;
      });
    }
    return rows.slice(0, limit + 1).map((t) => ({ ...t }));
  }

  public async countSupportTickets(
    options: Omit<ListSupportTicketsOptions, 'limit' | 'cursor'> = {}
  ): Promise<number> {
    return [...this.supportTickets.values()].filter((t) => {
      if (options.status && t.status !== options.status) return false;
      if (options.priority && t.priority !== options.priority) return false;
      if (options.assignedTo && t.assignedTo !== options.assignedTo) return false;
      return true;
    }).length;
  }

  // ── Governance Grants (insert-only events, partial unique index emulation) ──
  public async createAccessGrantWithEvent(
    grant: AdminAccessGrant,
    event: AdminAccessGrantEvent
  ): Promise<{ grant: AdminAccessGrant; events: AdminAccessGrantEvent[] }> {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const staleGrants: AdminAccessGrant[] = [];
    // Enforce partial unique index on (targetAdminId, targetRole) for open/approved unexpired grants.
    // Check for unexpired conflicts before mutating stale rows to match Postgres transaction rollback.
    for (const existing of this.accessGrants.values()) {
      const isOpenStatus =
        existing.status === 'pending' ||
        existing.status === 'pending_second_approval' ||
        existing.status === 'approved';
      if (
        isOpenStatus &&
        existing.targetAdminId === grant.targetAdminId &&
        existing.targetRole === grant.targetRole
      ) {
        if (Date.parse(existing.expiresAt) > nowMs) {
          throw new ConflictError(
            `An active or pending "${grant.targetRole}" grant already exists for this administrator.`
          );
        }
        staleGrants.push(existing);
      }
    }
    for (const stale of staleGrants) {
      stale.status = 'expired';
      stale.version += 1;
      stale.updatedAt = nowIso;
      this.accessGrantEvents.push(
        Object.freeze({
          id: crypto.randomUUID(),
          grantId: stale.id,
          event: 'expired',
          actorId: 'system',
          actorRole: 'system',
          recordedAt: nowIso,
        })
      );
    }
    const copy: AdminAccessGrant = { ...grant };
    this.accessGrants.set(copy.id, copy);
    const evCopy = Object.freeze({ ...event });
    this.accessGrantEvents.push(evCopy);
    return { grant: { ...copy }, events: [{ ...evCopy }] };
  }

  public async getAccessGrantById(grantId: string): Promise<AdminAccessGrant | null> {
    const found = this.accessGrants.get(grantId);
    return found ? { ...found } : null;
  }

  public async updateAccessGrantWithEvent(
    grant: AdminAccessGrant,
    expectedVersion: number,
    event: AdminAccessGrantEvent
  ): Promise<AdminAccessGrant | null> {
    const existing = this.accessGrants.get(grant.id);
    if (!existing || existing.version !== expectedVersion) {
      return null;
    }
    const next: AdminAccessGrant = { ...grant, version: existing.version + 1 };
    this.accessGrants.set(next.id, next);
    const evCopy = Object.freeze({ ...event });
    this.accessGrantEvents.push(evCopy);
    return { ...next };
  }

  public async listAccessGrants(options: ListAccessGrantsOptions = {}): Promise<AdminAccessGrant[]> {
    const limit = Math.min(Math.max(Math.trunc(options.limit ?? 25) || 25, 1), 100);
    let rows = [...this.accessGrants.values()].filter((g) => {
      if (options.status && g.status !== options.status) return false;
      if (options.targetRole && g.targetRole !== options.targetRole) return false;
      if (options.requesterId && g.requesterId !== options.requesterId) return false;
      if (options.targetAdminId && g.targetAdminId !== options.targetAdminId) return false;
      if (
        options.visibleToAdminId &&
        g.requesterId !== options.visibleToAdminId &&
        g.targetAdminId !== options.visibleToAdminId
      ) {
        return false;
      }
      return true;
    });
    rows.sort((a, b) => {
      const diff = Date.parse(b.requestedAt) - Date.parse(a.requestedAt);
      return diff !== 0 ? diff : b.id.localeCompare(a.id);
    });
    if (options.cursor) {
      const cur = decodeCursor(options.cursor);
      const curEpoch = Date.parse(cur.ts);
      rows = rows.filter((g) => {
        const ts = Date.parse(g.requestedAt);
        if (ts < curEpoch) return true;
        if (ts > curEpoch) return false;
        return g.id.localeCompare(cur.id) < 0;
      });
    }
    return rows.slice(0, limit + 1).map((g) => ({ ...g }));
  }

  public async countAccessGrants(
    options: Omit<ListAccessGrantsOptions, 'limit' | 'cursor'> = {}
  ): Promise<number> {
    return [...this.accessGrants.values()].filter((g) => {
      if (options.status && g.status !== options.status) return false;
      if (options.targetRole && g.targetRole !== options.targetRole) return false;
      if (options.requesterId && g.requesterId !== options.requesterId) return false;
      if (options.targetAdminId && g.targetAdminId !== options.targetAdminId) return false;
      if (
        options.visibleToAdminId &&
        g.requesterId !== options.visibleToAdminId &&
        g.targetAdminId !== options.visibleToAdminId
      ) {
        return false;
      }
      return true;
    }).length;
  }

  public async listActiveApprovedGrantsForAdmin(
    targetAdminId: string,
    nowIso: string
  ): Promise<AdminAccessGrant[]> {
    const nowMs = Date.parse(nowIso);
    return [...this.accessGrants.values()]
      .filter(
        (g) =>
          g.targetAdminId === targetAdminId &&
          g.status === 'approved' &&
          Date.parse(g.expiresAt) > nowMs
      )
      .map((g) => ({ ...g }));
  }

  public async listAccessGrantEventsByGrantIds(
    grantIds: readonly string[]
  ): Promise<Map<string, AdminAccessGrantEvent[]>> {
    const set = new Set(grantIds);
    const map = new Map<string, AdminAccessGrantEvent[]>();
    const filtered = this.accessGrantEvents
      .filter((e) => set.has(e.grantId))
      .sort((a, b) => {
        const diff = Date.parse(a.recordedAt) - Date.parse(b.recordedAt);
        return diff !== 0 ? diff : a.id.localeCompare(b.id);
      });
    for (const ev of filtered) {
      const list = map.get(ev.grantId) ?? [];
      list.push({ ...ev });
      map.set(ev.grantId, list);
    }
    return map;
  }

  public async countRecentAccessGrantsByRequester(
    requesterId: string,
    sinceIso: string
  ): Promise<number> {
    const sinceMs = Date.parse(sinceIso);
    let count = 0;
    for (const g of this.accessGrants.values()) {
      if (g.requesterId === requesterId && Date.parse(g.requestedAt) >= sinceMs) {
        count += 1;
      }
    }
    return count;
  }
}
