import type {
  AccessGrantDurationHours,
  AccessGrantStatus,
  AuditChainVerificationResult,
  AuditEventPayload,
  GrantableAdminRole,
  IncidentSeverity,
  IncidentStatus,
  SupportTicketPriority,
  SupportTicketStatus,
} from '@saferoam/contracts';

export interface WebhookSubscription {
  id: string;
  name: string;
  targetUrl: string;
  events: string[];
  secretPreview: string;
  secretHash: string;
  enabled: boolean;
  createdAt: string;
}

export interface FeatureFlag {
  key: string;
  enabled: boolean;
  description: string;
  updatedAt: string;
}

export type StoredAuditLog = AuditEventPayload & {
  id: string;
  recordedAt: string;
  seq?: number;
  prevHash?: string;
  entryHash?: string;
  chainVersion?: number;
};

export interface AdminIncident {
  id: string;
  title: string;
  description: string;
  severity: IncidentSeverity;
  status: IncidentStatus;
  linkedAlertId: string | null;
  linkedSessionId: string | null;
  userId: string | null;
  responders: string[];
  rootCause: string | null;
  postmortem: string | null;
  version: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
}

export interface AdminIncidentEvent {
  readonly id: string;
  readonly incidentId: string;
  readonly event: string;
  readonly actorId: string;
  readonly actorRole: string;
  readonly recordedAt: string;
}

export interface SupportTicket {
  id: string;
  userId: string | null;
  subject: string;
  description: string;
  priority: SupportTicketPriority;
  status: SupportTicketStatus;
  assignedTo: string | null;
  slaDeadline: string;
  resolutionNote: string | null;
  version: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
}

export interface ListIncidentsOptions {
  status?: IncidentStatus;
  severity?: IncidentSeverity;
  responder?: string;
  limit?: number;
  cursor?: string | null;
}

export interface ListSupportTicketsOptions {
  status?: SupportTicketStatus;
  priority?: SupportTicketPriority;
  assignedTo?: string;
  limit?: number;
  cursor?: string | null;
}

export interface OperationsRepository {
  recordAudit(log: StoredAuditLog): Promise<StoredAuditLog>;
  listAuditLogs(limit: number, cursor?: string | null): Promise<StoredAuditLog[]>;
  countAuditLogs(): Promise<number>;
  verifyAuditChain(): Promise<AuditChainVerificationResult>;
  listFeatureFlags(): Promise<FeatureFlag[]>;
  upsertFeatureFlag(key: string, enabled: boolean, description?: string): Promise<FeatureFlag>;
  listWebhooks(): Promise<WebhookSubscription[]>;
  createWebhook(hook: WebhookSubscription): Promise<WebhookSubscription>;
  toggleWebhook(webhookId: string, enabled: boolean): Promise<WebhookSubscription | null>;
  deleteWebhook(webhookId: string): Promise<boolean>;

  // Incidents (insert-only events written transactionally; no hard-delete)
  createIncidentWithEvent(
    incident: AdminIncident,
    events: readonly AdminIncidentEvent[]
  ): Promise<{ incident: AdminIncident; events: AdminIncidentEvent[] }>;
  getIncidentById(incidentId: string): Promise<AdminIncident | null>;
  updateIncidentWithEvent(
    incident: AdminIncident,
    expectedVersion: number,
    events: readonly AdminIncidentEvent[]
  ): Promise<AdminIncident | null>;
  listIncidents(options?: ListIncidentsOptions): Promise<AdminIncident[]>;
  countIncidents(options?: Omit<ListIncidentsOptions, 'limit' | 'cursor'>): Promise<number>;
  listIncidentEventsByIncidentIds(
    incidentIds: readonly string[]
  ): Promise<Map<string, AdminIncidentEvent[]>>;

  // Support tickets (no hard-delete)
  createSupportTicket(ticket: SupportTicket): Promise<SupportTicket>;
  getSupportTicketById(ticketId: string): Promise<SupportTicket | null>;
  updateSupportTicket(
    ticket: SupportTicket,
    expectedVersion: number
  ): Promise<SupportTicket | null>;
  listSupportTickets(options?: ListSupportTicketsOptions): Promise<SupportTicket[]>;
  countSupportTickets(
    options?: Omit<ListSupportTicketsOptions, 'limit' | 'cursor'>
  ): Promise<number>;

  // Governance grants (insert-only events written transactionally; no hard-delete)
  createAccessGrantWithEvent(
    grant: AdminAccessGrant,
    event: AdminAccessGrantEvent
  ): Promise<{ grant: AdminAccessGrant; events: AdminAccessGrantEvent[] }>;
  getAccessGrantById(grantId: string): Promise<AdminAccessGrant | null>;
  updateAccessGrantWithEvent(
    grant: AdminAccessGrant,
    expectedVersion: number,
    event: AdminAccessGrantEvent
  ): Promise<AdminAccessGrant | null>;
  listAccessGrants(options?: ListAccessGrantsOptions): Promise<AdminAccessGrant[]>;
  countAccessGrants(
    options?: Omit<ListAccessGrantsOptions, 'limit' | 'cursor'>
  ): Promise<number>;
  listActiveApprovedGrantsForAdmin(
    targetAdminId: string,
    nowIso: string
  ): Promise<AdminAccessGrant[]>;
  listAccessGrantEventsByGrantIds(
    grantIds: readonly string[]
  ): Promise<Map<string, AdminAccessGrantEvent[]>>;
  countRecentAccessGrantsByRequester(requesterId: string, sinceIso: string): Promise<number>;
}

export interface AdminAccessGrant {
  id: string;
  requesterId: string;
  targetAdminId: string;
  targetRole: GrantableAdminRole;
  durationHours: AccessGrantDurationHours;
  reason: string;
  status: AccessGrantStatus;
  requestedAt: string;
  expiresAt: string;
  approvedBy: string | null;
  approvedAt: string | null;
  secondApprovedBy: string | null;
  secondApprovedAt: string | null;
  rejectedBy: string | null;
  rejectedAt: string | null;
  revokedBy: string | null;
  revokedAt: string | null;
  decisionNote: string | null;
  version: number;
  updatedAt: string;
}

export interface AdminAccessGrantEvent {
  readonly id: string;
  readonly grantId: string;
  readonly event: string;
  readonly actorId: string;
  readonly actorRole: string;
  readonly recordedAt: string;
}

export interface ListAccessGrantsOptions {
  status?: AccessGrantStatus;
  targetRole?: GrantableAdminRole;
  requesterId?: string;
  targetAdminId?: string;
  /** Optional visibility restriction for non-privileged roles (returns grants where requester OR target matches). */
  visibleToAdminId?: string;
  limit?: number;
  cursor?: string | null;
}

/**
 * Validates that an outbound webhook destination uses public HTTPS
 * and blocks loopback, private network, and cloud metadata endpoints.
 */
export function isSafeWebhookUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      /^\[?fe80:/i.test(host) ||
      /^\[?fc/i.test(host) ||
      /^\[?fd/i.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}
