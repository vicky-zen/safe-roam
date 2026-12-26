import crypto from 'node:crypto';
import {
  ACCESS_GRANT_DURATION_HOURS,
  ACCESS_GRANT_STATUSES,
  ADMIN_ROLE_DISPLAY_NAMES,
  buildCursorPage,
  computeActiveGrantExpiry,
  computeEffectiveGrantStatus,
  computeEffectivePermissions,
  computePendingGrantExpiry,
  computeSupportTicketSlaDeadline,
  ConflictError,
  ForbiddenError,
  GRANTABLE_ADMIN_ROLES,
  INCIDENT_SEVERITIES,
  INCIDENT_STATUSES,
  isAccessGrantTransitionAllowed,
  isIncidentTransitionAllowed,
  isSupportTicketSlaBreached,
  isSupportTicketTransitionAllowed,
  listAdminPermissions,
  NotFoundError,
  requiredApproverCount,
  requiresDualApproval,
  SUPPORT_TICKET_PRIORITIES,
  SUPPORT_TICKET_SLA_HOURS,
  SUPPORT_TICKET_STATUSES,
  USER_STANDING_FILTERS,
  ValidationError,
  type AccessGrantDecisionStatus,
  type AccessGrantDurationHours,
  type AccessGrantStatus,
  type AdminPermission,
  type AdminRole,
  type AuditEventPayload,
  type GrantableAdminRole,
  type IncidentSeverity,
  type IncidentStatus,
  type SupportTicketPriority,
  type SupportTicketStatus,
} from '@saferoam/contracts';
import {
  isSafeWebhookUrl,
  type AdminAccessGrant,
  type AdminAccessGrantEvent,
  type AdminIncident,
  type AdminIncidentEvent,
  type ListAccessGrantsOptions,
  type ListIncidentsOptions,
  type ListSupportTicketsOptions,
  type OperationsRepository,
  type SupportTicket,
  type WebhookSubscription,
} from '../domain/models.js';

function humanizeEnumLabel(value: string): string {
  return value
    .split('_')
    .map((part) => (part.length > 0 ? part[0]!.toUpperCase() + part.slice(1) : part))
    .join(' ');
}

function isHighSeverity(severity: IncidentSeverity): boolean {
  return severity === 'P1' || severity === 'P2';
}

export class OperationsApplicationService {
  private readonly now: () => number;

  constructor(
    private readonly repo: OperationsRepository,
    options: { readonly now?: () => number } = {}
  ) {
    this.now = options.now ?? (() => Date.now());
  }

  public currentNowMs(): number {
    return this.now();
  }

  public getUiMetadata() {
    return {
      incidentStatuses: INCIDENT_STATUSES.map((value) => ({
        value,
        label: humanizeEnumLabel(value),
      })),
      incidentSeverities: INCIDENT_SEVERITIES.map((value) => ({
        value,
        label: value,
      })),
      supportTicketStatuses: SUPPORT_TICKET_STATUSES.map((value) => ({
        value,
        label: humanizeEnumLabel(value),
      })),
      supportTicketPriorities: SUPPORT_TICKET_PRIORITIES.map((value) => ({
        value,
        label: `${humanizeEnumLabel(value)} (${SUPPORT_TICKET_SLA_HOURS[value]}h SLA)`,
      })),
      userStandingFilters: USER_STANDING_FILTERS.map((value) => ({
        value,
        label: humanizeEnumLabel(value),
      })),
      webhookMethods: [{ value: 'POST', label: 'POST' }],
      accessGrantStatuses: ACCESS_GRANT_STATUSES.map((value) => ({
        value,
        label: humanizeEnumLabel(value),
      })),
      accessGrantDurations: ACCESS_GRANT_DURATION_HOURS.map((value) => ({
        value,
        label: value === 1 ? '1 hour' : `${value} hours`,
      })),
      grantableRoles: GRANTABLE_ADMIN_ROLES.map((value) => ({
        value,
        label: ADMIN_ROLE_DISPLAY_NAMES[value],
        requiredApprovals: requiredApproverCount(value),
      })),
    };
  }

  /**
   * Computes live effective permissions from the admin's current base role plus
   * unexpired approved governance grants.
   *
   * Fails safe: if the grant lookup throws, log the error and return base permissions only.
   *
   * TODO (Change 8): Cascade-revoke active/pending grants automatically when an admin
   * account is suspended or deleted. Currently mitigated because effective permissions are
   * only evaluated for active, non-deleted accounts verified by identity-service.
   */
  public async getEffectivePermissionsForAdmin(
    actorId: string,
    baseRole: AdminRole
  ): Promise<{ permissions: AdminPermission[]; grantLookupFailed: boolean }> {
    const basePermissions = [...listAdminPermissions(baseRole)];
    try {
      const nowIso = new Date(this.now()).toISOString();
      const activeGrants = await this.repo.listActiveApprovedGrantsForAdmin(actorId, nowIso);
      const grantRolePerms = activeGrants.map((grant) => listAdminPermissions(grant.targetRole));
      return {
        permissions: computeEffectivePermissions(baseRole, basePermissions, grantRolePerms),
        grantLookupFailed: false,
      };
    } catch (err) {
      console.error(
        `[operations-service] Failed to load active governance grants for admin "${actorId}"; falling back to base role "${baseRole}".`,
        err instanceof Error ? err.message : String(err)
      );
      return {
        permissions: basePermissions,
        grantLookupFailed: true,
      };
    }
  }

  public async recordAudit(payload: AuditEventPayload) {
    const log = {
      ...payload,
      id: crypto.randomUUID(),
      recordedAt: new Date().toISOString(),
    };
    await this.repo.recordAudit(log);
    return { id: log.id };
  }

  public async getDashboardSummary() {
    const [auditCount, webhooks, flags] = await Promise.all([
      this.repo.countAuditLogs(),
      this.repo.listWebhooks(),
      this.repo.listFeatureFlags(),
    ]);
    return {
      auditCount,
      activeWebhooks: webhooks.filter((w) => w.enabled).length,
      featureFlagCount: flags.length,
    };
  }

  public async listAuditLogs(limit = 50, cursor?: string | null) {
    const safeLimit = Math.min(Math.max(Math.trunc(limit) || 50, 1), 100);
    const [rows, total] = await Promise.all([
      this.repo.listAuditLogs(safeLimit, cursor),
      this.repo.countAuditLogs(),
    ]);
    const page = buildCursorPage(rows, safeLimit, (log) => ({ ts: log.recordedAt, id: log.id }));
    return {
      items: page.items,
      meta: { ...page.meta, total },
    };
  }

  public async verifyAuditChain() {
    return this.repo.verifyAuditChain();
  }

  public async listFeatureFlags() {
    return this.repo.listFeatureFlags();
  }

  public async setFeatureFlag(key: string, enabled: boolean, description?: string) {
    if (!key.trim()) throw new ValidationError('Feature flag key is required.');
    return this.repo.upsertFeatureFlag(key.trim(), enabled, description);
  }

  public async listWebhooks() {
    return this.repo.listWebhooks();
  }

  public async createWebhook(input: { name?: string; targetUrl?: string; events?: string[] }) {
    if (!input.name?.trim() || !input.targetUrl || !isSafeWebhookUrl(input.targetUrl)) {
      throw new ValidationError('Webhook requires a name and a public HTTPS targetUrl.');
    }
    const rawSecret = crypto.randomBytes(24).toString('hex');
    const hook: WebhookSubscription = {
      id: crypto.randomUUID(),
      name: input.name.trim(),
      targetUrl: input.targetUrl,
      events: Array.isArray(input.events) && input.events.length > 0 ? input.events.map(String) : ['alert.escalated'],
      secretPreview: `${rawSecret.slice(0, 6)}...`,
      secretHash: crypto.createHash('sha256').update(rawSecret).digest('hex'),
      enabled: true,
      createdAt: new Date().toISOString(),
    };
    await this.repo.createWebhook(hook);
    return { ...hook, signingSecret: rawSecret };
  }

  public async toggleWebhook(webhookId: string, enabled: boolean) {
    const updated = await this.repo.toggleWebhook(webhookId, enabled);
    if (!updated) throw new NotFoundError('Webhook subscription not found.');
    return updated;
  }

  public async deleteWebhook(webhookId: string) {
    const deleted = await this.repo.deleteWebhook(webhookId);
    if (!deleted) throw new NotFoundError('Webhook subscription not found.');
  }

  // ── Incidents ───────────────────────────────────────────────
  public async createIncident(
    input: {
      title: string;
      description?: string;
      severity: IncidentSeverity;
      linkedAlertId?: string | null;
      linkedSessionId?: string | null;
      userId?: string | null;
      responders?: string[];
      rootCause?: string | null;
      postmortem?: string | null;
      timelineEvent?: string;
    },
    actor: { id: string; role: string }
  ): Promise<{ incident: AdminIncident; events: AdminIncidentEvent[] }> {
    const nowIso = new Date().toISOString();
    const incidentId = crypto.randomUUID();
    const uniqueResponders = [...new Set(input.responders ?? [])];
    const incident: AdminIncident = {
      id: incidentId,
      title: input.title.trim(),
      description: (input.description ?? '').trim(),
      severity: input.severity,
      status: 'open',
      linkedAlertId: input.linkedAlertId ?? null,
      linkedSessionId: input.linkedSessionId ?? null,
      userId: input.userId ?? null,
      responders: uniqueResponders,
      rootCause: input.rootCause?.trim() || null,
      postmortem: input.postmortem?.trim() || null,
      version: 1,
      createdBy: actor.id,
      createdAt: nowIso,
      updatedAt: nowIso,
      resolvedAt: null,
    };

    const events: AdminIncidentEvent[] = [
      {
        id: crypto.randomUUID(),
        incidentId,
        event: `Incident created (${incident.severity}, status: open)`,
        actorId: actor.id,
        actorRole: actor.role,
        recordedAt: nowIso,
      },
    ];
    if (input.timelineEvent?.trim()) {
      events.push({
        id: crypto.randomUUID(),
        incidentId,
        event: input.timelineEvent.trim(),
        actorId: actor.id,
        actorRole: actor.role,
        recordedAt: nowIso,
      });
    }

    return this.repo.createIncidentWithEvent(incident, events);
  }

  public async patchIncident(
    incidentId: string,
    patch: {
      version: number;
      title?: string;
      description?: string;
      severity?: IncidentSeverity;
      status?: IncidentStatus;
      responders?: string[];
      rootCause?: string | null;
      postmortem?: string | null;
      timelineEvent?: string;
    },
    actor: { id: string; role: string }
  ): Promise<{ incident: AdminIncident; events: AdminIncidentEvent[]; changedFields: string[] }> {
    const existing = await this.repo.getIncidentById(incidentId);
    if (!existing) {
      throw new NotFoundError('Incident not found.');
    }
    if (existing.version !== patch.version) {
      throw new ConflictError(
        `Incident version conflict (expected ${existing.version}, received ${patch.version}). Refresh and retry.`
      );
    }

    const nextStatus = patch.status ?? existing.status;
    if (existing.status !== nextStatus && !isIncidentTransitionAllowed(existing.status, nextStatus)) {
      throw new ConflictError(
        `Invalid incident status transition from "${existing.status}" to "${nextStatus}".`
      );
    }

    const nextSeverity = patch.severity ?? existing.severity;
    const nextRootCause =
      patch.rootCause !== undefined ? patch.rootCause?.trim() || null : existing.rootCause;
    const nextPostmortem =
      patch.postmortem !== undefined ? patch.postmortem?.trim() || null : existing.postmortem;

    if (isHighSeverity(nextSeverity)) {
      if ((nextStatus === 'resolved' || nextStatus === 'closed') && !nextRootCause) {
        throw new ConflictError(
          `P1/P2 incidents require a rootCause before transitioning to "${nextStatus}".`
        );
      }
      if (nextStatus === 'closed' && !nextPostmortem) {
        throw new ConflictError(
          'P1/P2 incidents require a postmortem before transitioning to "closed".'
        );
      }
    }

    const nowIso = new Date().toISOString();
    let nextResolvedAt = existing.resolvedAt;
    if (existing.status !== nextStatus) {
      if (nextStatus === 'resolved' && !nextResolvedAt) {
        nextResolvedAt = nowIso;
      } else if (nextStatus === 'closed' && !nextResolvedAt) {
        nextResolvedAt = nowIso;
      } else if (existing.status === 'resolved' && nextStatus === 'investigating') {
        nextResolvedAt = null;
      }
    }

    const nextResponders =
      patch.responders !== undefined ? [...new Set(patch.responders)] : existing.responders;

    const changedFields: string[] = [];
    if (patch.title !== undefined && patch.title.trim() !== existing.title) changedFields.push('title');
    if (patch.description !== undefined && patch.description.trim() !== existing.description)
      changedFields.push('description');
    if (patch.severity !== undefined && patch.severity !== existing.severity)
      changedFields.push('severity');
    if (patch.status !== undefined && patch.status !== existing.status) changedFields.push('status');
    if (patch.responders !== undefined) changedFields.push('responders');
    if (patch.rootCause !== undefined && nextRootCause !== existing.rootCause)
      changedFields.push('rootCause');
    if (patch.postmortem !== undefined && nextPostmortem !== existing.postmortem)
      changedFields.push('postmortem');
    if (patch.timelineEvent?.trim()) changedFields.push('timelineEvent');
    if (nextResolvedAt !== existing.resolvedAt) changedFields.push('resolvedAt');

    const candidate: AdminIncident = {
      ...existing,
      title: patch.title !== undefined ? patch.title.trim() : existing.title,
      description:
        patch.description !== undefined ? patch.description.trim() : existing.description,
      severity: nextSeverity,
      status: nextStatus,
      responders: nextResponders,
      rootCause: nextRootCause,
      postmortem: nextPostmortem,
      updatedAt: nowIso,
      resolvedAt: nextResolvedAt,
    };

    const eventsToInsert: AdminIncidentEvent[] = [];
    if (existing.status !== nextStatus) {
      eventsToInsert.push({
        id: crypto.randomUUID(),
        incidentId,
        event:
          existing.status === 'resolved' && nextStatus === 'investigating'
            ? `Incident reopened (${existing.status} -> ${nextStatus})`
            : `Status changed (${existing.status} -> ${nextStatus})`,
        actorId: actor.id,
        actorRole: actor.role,
        recordedAt: nowIso,
      });
    }
    if (existing.severity !== nextSeverity) {
      eventsToInsert.push({
        id: crypto.randomUUID(),
        incidentId,
        event: `Severity changed (${existing.severity} -> ${nextSeverity})`,
        actorId: actor.id,
        actorRole: actor.role,
        recordedAt: nowIso,
      });
    }
    if (patch.timelineEvent?.trim()) {
      eventsToInsert.push({
        id: crypto.randomUUID(),
        incidentId,
        event: patch.timelineEvent.trim(),
        actorId: actor.id,
        actorRole: actor.role,
        recordedAt: nowIso,
      });
    }

    const updated = await this.repo.updateIncidentWithEvent(candidate, patch.version, eventsToInsert);
    if (!updated) {
      throw new ConflictError(
        `Incident version conflict (received ${patch.version}). Refresh and retry.`
      );
    }
    const eventMap = await this.repo.listIncidentEventsByIncidentIds([incidentId]);
    return {
      incident: updated,
      events: eventMap.get(incidentId) ?? [],
      changedFields,
    };
  }

  public async listIncidents(options: ListIncidentsOptions = {}) {
    const safeLimit = Math.min(Math.max(Math.trunc(options.limit ?? 25) || 25, 1), 100);
    const [rows, total] = await Promise.all([
      this.repo.listIncidents({ ...options, limit: safeLimit }),
      this.repo.countIncidents({
        status: options.status,
        severity: options.severity,
        responder: options.responder,
      }),
    ]);
    const page = buildCursorPage(rows, safeLimit, (i) => ({ ts: i.createdAt, id: i.id }));
    const eventsByIncident = await this.repo.listIncidentEventsByIncidentIds(
      page.items.map((i) => i.id)
    );
    return {
      items: page.items.map((i) => ({
        ...i,
        events: eventsByIncident.get(i.id) ?? [],
      })),
      meta: { ...page.meta, total },
    };
  }

  // ── Support Tickets ─────────────────────────────────────────
  public async createSupportTicket(
    input: {
      subject: string;
      description?: string;
      priority?: SupportTicketPriority;
      userId?: string | null;
      assignedTo?: string | null;
    },
    actorId: string
  ) {
    const nowIso = new Date().toISOString();
    const priority: SupportTicketPriority = input.priority ?? 'medium';
    const ticket: SupportTicket = {
      id: crypto.randomUUID(),
      userId: input.userId ?? null,
      subject: input.subject.trim(),
      description: (input.description ?? '').trim(),
      priority,
      status: 'open',
      assignedTo: input.assignedTo ?? null,
      slaDeadline: computeSupportTicketSlaDeadline(nowIso, priority),
      resolutionNote: null,
      version: 1,
      createdBy: actorId,
      createdAt: nowIso,
      updatedAt: nowIso,
      resolvedAt: null,
    };
    await this.repo.createSupportTicket(ticket);
    return {
      ...ticket,
      slaBreached: isSupportTicketSlaBreached(ticket.status, ticket.slaDeadline),
    };
  }

  public async patchSupportTicket(
    ticketId: string,
    patch: {
      version: number;
      subject?: string;
      description?: string;
      priority?: SupportTicketPriority;
      status?: SupportTicketStatus;
      assignedTo?: string | null;
      resolutionNote?: string | null;
    }
  ): Promise<{
    ticket: SupportTicket & { slaBreached: boolean };
    changedFields: string[];
    slaRecalculated: boolean;
  }> {
    const existing = await this.repo.getSupportTicketById(ticketId);
    if (!existing) {
      throw new NotFoundError('Support ticket not found.');
    }
    if (existing.version !== patch.version) {
      throw new ConflictError(
        `Support ticket version conflict (expected ${existing.version}, received ${patch.version}). Refresh and retry.`
      );
    }

    const nextStatus = patch.status ?? existing.status;
    if (
      existing.status !== nextStatus &&
      !isSupportTicketTransitionAllowed(existing.status, nextStatus)
    ) {
      throw new ConflictError(
        `Invalid support ticket status transition from "${existing.status}" to "${nextStatus}".`
      );
    }

    const nextPriority = patch.priority ?? existing.priority;
    const priorityChanged = nextPriority !== existing.priority;
    const nextSlaDeadline = priorityChanged
      ? computeSupportTicketSlaDeadline(existing.createdAt, nextPriority)
      : existing.slaDeadline;

    const nowIso = new Date().toISOString();
    let nextResolvedAt = existing.resolvedAt;
    if (existing.status !== nextStatus) {
      if ((nextStatus === 'resolved' || nextStatus === 'closed') && !nextResolvedAt) {
        nextResolvedAt = nowIso;
      } else if (existing.status === 'resolved' && nextStatus !== 'closed') {
        nextResolvedAt = null;
      }
    }

    const changedFields: string[] = [];
    if (patch.subject !== undefined && patch.subject.trim() !== existing.subject)
      changedFields.push('subject');
    if (patch.description !== undefined && patch.description.trim() !== existing.description)
      changedFields.push('description');
    if (priorityChanged) {
      changedFields.push('priority', 'slaDeadline');
    }
    if (patch.status !== undefined && patch.status !== existing.status) changedFields.push('status');
    if (patch.assignedTo !== undefined && patch.assignedTo !== existing.assignedTo)
      changedFields.push('assignedTo');
    if (patch.resolutionNote !== undefined) changedFields.push('resolutionNote');
    if (nextResolvedAt !== existing.resolvedAt) changedFields.push('resolvedAt');

    const candidate: SupportTicket = {
      ...existing,
      subject: patch.subject !== undefined ? patch.subject.trim() : existing.subject,
      description:
        patch.description !== undefined ? patch.description.trim() : existing.description,
      priority: nextPriority,
      status: nextStatus,
      assignedTo: patch.assignedTo !== undefined ? patch.assignedTo : existing.assignedTo,
      slaDeadline: nextSlaDeadline,
      resolutionNote:
        patch.resolutionNote !== undefined
          ? patch.resolutionNote?.trim() || null
          : existing.resolutionNote,
      updatedAt: nowIso,
      resolvedAt: nextResolvedAt,
    };

    const updated = await this.repo.updateSupportTicket(candidate, patch.version);
    if (!updated) {
      throw new ConflictError(
        `Support ticket version conflict (received ${patch.version}). Refresh and retry.`
      );
    }

    return {
      ticket: {
        ...updated,
        slaBreached: isSupportTicketSlaBreached(updated.status, updated.slaDeadline),
      },
      changedFields,
      slaRecalculated: priorityChanged,
    };
  }

  public async listSupportTickets(options: ListSupportTicketsOptions = {}) {
    const safeLimit = Math.min(Math.max(Math.trunc(options.limit ?? 25) || 25, 1), 100);
    const [rows, total] = await Promise.all([
      this.repo.listSupportTickets({ ...options, limit: safeLimit }),
      this.repo.countSupportTickets({
        status: options.status,
        priority: options.priority,
        assignedTo: options.assignedTo,
      }),
    ]);
    const page = buildCursorPage(rows, safeLimit, (t) => ({ ts: t.createdAt, id: t.id }));
    const nowMs = this.now();
    return {
      items: page.items.map((t) => ({
        ...t,
        slaBreached: isSupportTicketSlaBreached(t.status, t.slaDeadline, nowMs),
      })),
      meta: { ...page.meta, total },
    };
  }

  // ── Governance Grants ───────────────────────────────────────
  public async countRecentGrantRequests(requesterId: string, windowMs = 60 * 60 * 1000): Promise<number> {
    const sinceIso = new Date(this.now() - windowMs).toISOString();
    return this.repo.countRecentAccessGrantsByRequester(requesterId, sinceIso);
  }

  public async getAccessGrantById(grantId: string): Promise<AdminAccessGrant | null> {
    return this.repo.getAccessGrantById(grantId);
  }

  public async createAccessGrant(
    input: {
      targetAdminId: string;
      targetRole: GrantableAdminRole;
      durationHours: AccessGrantDurationHours;
      reason: string;
    },
    actor: { id: string; role: AdminRole }
  ): Promise<{ grant: AdminAccessGrant; events: AdminAccessGrantEvent[]; requiredApprovals: number }> {
    const nowMs = this.now();
    const nowIso = new Date(nowMs).toISOString();
    const grantId = crypto.randomUUID();
    const requiredApprovals = requiredApproverCount(input.targetRole);
    const grant: AdminAccessGrant = {
      id: grantId,
      requesterId: actor.id,
      targetAdminId: input.targetAdminId,
      targetRole: input.targetRole,
      durationHours: input.durationHours,
      reason: input.reason.trim(),
      status: 'pending',
      requestedAt: nowIso,
      expiresAt: computePendingGrantExpiry(nowIso),
      approvedBy: null,
      approvedAt: null,
      secondApprovedBy: null,
      secondApprovedAt: null,
      rejectedBy: null,
      rejectedAt: null,
      revokedBy: null,
      revokedAt: null,
      decisionNote: null,
      version: 1,
      updatedAt: nowIso,
    };

    const event: AdminAccessGrantEvent = {
      id: crypto.randomUUID(),
      grantId,
      event: `Grant requested for role "${input.targetRole}" (${input.durationHours}h, requires ${requiredApprovals} approval${requiredApprovals > 1 ? 's' : ''})`,
      actorId: actor.id,
      actorRole: actor.role,
      recordedAt: nowIso,
    };

    const created = await this.repo.createAccessGrantWithEvent(grant, event);
    return { ...created, requiredApprovals };
  }

  public async patchAccessGrant(
    grantId: string,
    patch: {
      version: number;
      status: AccessGrantDecisionStatus;
      decisionNote?: string;
    },
    actor: { id: string; role: AdminRole }
  ): Promise<{
    grant: AdminAccessGrant;
    events: AdminAccessGrantEvent[];
    changedFields: string[];
    previousStatus: AccessGrantStatus;
    finalizedApproval: boolean;
    wasActiveApprovedRevoked: boolean;
  }> {
    const existing = await this.repo.getAccessGrantById(grantId);
    if (!existing) {
      throw new NotFoundError('Access grant not found.');
    }

    const nowMs = this.now();
    const nowIso = new Date(nowMs).toISOString();
    const effectiveStatus = computeEffectiveGrantStatus(existing.status, existing.expiresAt, nowMs);
    if (effectiveStatus === 'expired') {
      throw new ConflictError('This access grant has already expired and can no longer be updated.');
    }

    if (existing.version !== patch.version) {
      throw new ConflictError(
        `Access grant version conflict (expected ${existing.version}, received ${patch.version}). Refresh and retry.`
      );
    }

    let nextStatus: AccessGrantStatus = patch.status;
    let nextExpiresAt = existing.expiresAt;
    let nextApprovedBy = existing.approvedBy;
    let nextApprovedAt = existing.approvedAt;
    let nextSecondApprovedBy = existing.secondApprovedBy;
    let nextSecondApprovedAt = existing.secondApprovedAt;
    let nextRejectedBy = existing.rejectedBy;
    let nextRejectedAt = existing.rejectedAt;
    let nextRevokedBy = existing.revokedBy;
    let nextRevokedAt = existing.revokedAt;
    let finalizedApproval = false;
    let eventLabel = '';
    const changedFields: string[] = [];

    if (patch.status === 'approved') {
      if (actor.id === existing.requesterId || actor.id === existing.targetAdminId) {
        throw new ForbiddenError(
          'Separation of duties: the requester and target administrator cannot approve this grant.'
        );
      }

      if (existing.status === 'pending') {
        if (requiresDualApproval(existing.targetRole)) {
          nextStatus = 'pending_second_approval';
          nextApprovedBy = actor.id;
          nextApprovedAt = nowIso;
          eventLabel = `First approval recorded (1/2) — awaiting second distinct super_admin`;
          changedFields.push('status', 'approvedBy', 'approvedAt');
        } else {
          nextStatus = 'approved';
          nextApprovedBy = actor.id;
          nextApprovedAt = nowIso;
          nextExpiresAt = computeActiveGrantExpiry(nowIso, existing.durationHours);
          finalizedApproval = true;
          eventLabel = `Grant approved (1/1) — active for ${existing.durationHours}h`;
          changedFields.push('status', 'approvedBy', 'approvedAt', 'expiresAt');
        }
      } else if (existing.status === 'pending_second_approval') {
        if (actor.id === existing.approvedBy) {
          throw new ForbiddenError(
            'Separation of duties: the second approver must be a different super_admin from the first approver.'
          );
        }
        nextStatus = 'approved';
        nextSecondApprovedBy = actor.id;
        nextSecondApprovedAt = nowIso;
        nextExpiresAt = computeActiveGrantExpiry(nowIso, existing.durationHours);
        finalizedApproval = true;
        eventLabel = `Second approval recorded (2/2) — active for ${existing.durationHours}h`;
        changedFields.push('status', 'secondApprovedBy', 'secondApprovedAt', 'expiresAt');
      } else {
        throw new ConflictError(
          `Invalid access grant transition from "${existing.status}" to "approved".`
        );
      }
    } else if (patch.status === 'rejected') {
      if (actor.id === existing.requesterId || actor.id === existing.targetAdminId) {
        throw new ForbiddenError(
          'Separation of duties: the requester and target administrator cannot reject this grant.'
        );
      }
      if (!isAccessGrantTransitionAllowed(existing.status, 'rejected')) {
        throw new ConflictError(
          `Invalid access grant transition from "${existing.status}" to "rejected".`
        );
      }
      nextStatus = 'rejected';
      nextRejectedBy = actor.id;
      nextRejectedAt = nowIso;
      eventLabel = `Grant rejected from status "${existing.status}"`;
      changedFields.push('status', 'rejectedBy', 'rejectedAt');
    } else if (patch.status === 'revoked') {
      if (!isAccessGrantTransitionAllowed(existing.status, 'revoked')) {
        throw new ConflictError(
          `Invalid access grant transition from "${existing.status}" to "revoked".`
        );
      }
      nextStatus = 'revoked';
      nextRevokedBy = actor.id;
      nextRevokedAt = nowIso;
      eventLabel =
        existing.status === 'approved'
          ? 'Active grant revoked — target sessions invalidated'
          : `Pending grant withdrawn/revoked from status "${existing.status}"`;
      changedFields.push('status', 'revokedBy', 'revokedAt');
    }

    const nextDecisionNote =
      patch.decisionNote !== undefined ? patch.decisionNote.trim() || null : existing.decisionNote;
    if (patch.decisionNote !== undefined && nextDecisionNote !== existing.decisionNote) {
      changedFields.push('decisionNote');
    }

    const candidate: AdminAccessGrant = {
      ...existing,
      status: nextStatus,
      expiresAt: nextExpiresAt,
      approvedBy: nextApprovedBy,
      approvedAt: nextApprovedAt,
      secondApprovedBy: nextSecondApprovedBy,
      secondApprovedAt: nextSecondApprovedAt,
      rejectedBy: nextRejectedBy,
      rejectedAt: nextRejectedAt,
      revokedBy: nextRevokedBy,
      revokedAt: nextRevokedAt,
      decisionNote: nextDecisionNote,
      updatedAt: nowIso,
    };

    const event: AdminAccessGrantEvent = {
      id: crypto.randomUUID(),
      grantId,
      event: eventLabel,
      actorId: actor.id,
      actorRole: actor.role,
      recordedAt: nowIso,
    };

    const updated = await this.repo.updateAccessGrantWithEvent(candidate, patch.version, event);
    if (!updated) {
      throw new ConflictError(
        `Access grant version conflict (received ${patch.version}). Refresh and retry.`
      );
    }
    const eventMap = await this.repo.listAccessGrantEventsByGrantIds([grantId]);
    return {
      grant: updated,
      events: eventMap.get(grantId) ?? [],
      changedFields,
      previousStatus: existing.status,
      finalizedApproval,
      wasActiveApprovedRevoked: existing.status === 'approved' && nextStatus === 'revoked',
    };
  }

  public async listAccessGrants(options: ListAccessGrantsOptions = {}) {
    const safeLimit = Math.min(Math.max(Math.trunc(options.limit ?? 25) || 25, 1), 100);
    const [rows, total] = await Promise.all([
      this.repo.listAccessGrants({ ...options, limit: safeLimit }),
      this.repo.countAccessGrants({
        status: options.status,
        targetRole: options.targetRole,
        requesterId: options.requesterId,
        targetAdminId: options.targetAdminId,
        visibleToAdminId: options.visibleToAdminId,
      }),
    ]);
    const page = buildCursorPage(rows, safeLimit, (g) => ({ ts: g.requestedAt, id: g.id }));
    const eventMap = await this.repo.listAccessGrantEventsByGrantIds(page.items.map((g) => g.id));
    const nowMs = this.now();
    return {
      items: page.items.map((g) => ({
        ...g,
        status: computeEffectiveGrantStatus(g.status, g.expiresAt, nowMs),
        requiredApprovals: requiredApproverCount(g.targetRole),
        events: eventMap.get(g.id) ?? [],
      })),
      meta: { ...page.meta, total },
    };
  }
}
