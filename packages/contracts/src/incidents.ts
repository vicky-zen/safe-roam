export const INCIDENT_SEVERITIES = ['P1', 'P2', 'P3', 'P4'] as const;
export type IncidentSeverity = (typeof INCIDENT_SEVERITIES)[number];

export const INCIDENT_STATUSES = ['open', 'investigating', 'mitigated', 'resolved', 'closed'] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];

export const SUPPORT_TICKET_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export type SupportTicketPriority = (typeof SUPPORT_TICKET_PRIORITIES)[number];

export const SUPPORT_TICKET_STATUSES = [
  'open',
  'in_progress',
  'waiting_on_user',
  'resolved',
  'closed',
] as const;
export type SupportTicketStatus = (typeof SUPPORT_TICKET_STATUSES)[number];

export const USER_STANDING_FILTERS = ['all', 'active', 'suspended'] as const;
export type UserStandingFilter = (typeof USER_STANDING_FILTERS)[number];

export const SUPPORT_TICKET_SLA_HOURS: Readonly<Record<SupportTicketPriority, number>> = {
  urgent: 1,
  high: 4,
  medium: 24,
  low: 72,
};

/**
 * Allowed status transitions for safety incidents.
 * Reopen from resolved -> investigating is permitted; closed is final.
 */
export const INCIDENT_ALLOWED_TRANSITIONS: Readonly<
  Record<IncidentStatus, readonly IncidentStatus[]>
> = {
  open: ['investigating'],
  investigating: ['mitigated'],
  mitigated: ['resolved'],
  resolved: ['closed', 'investigating'],
  closed: [],
};

/**
 * Allowed status transitions for support tickets.
 * open <-> in_progress <-> waiting_on_user -> resolved -> closed.
 * Reopen from resolved is permitted; closed is final.
 */
export const SUPPORT_TICKET_ALLOWED_TRANSITIONS: Readonly<
  Record<SupportTicketStatus, readonly SupportTicketStatus[]>
> = {
  open: ['in_progress', 'waiting_on_user'],
  in_progress: ['open', 'waiting_on_user', 'resolved'],
  waiting_on_user: ['open', 'in_progress', 'resolved'],
  resolved: ['closed', 'open', 'in_progress', 'waiting_on_user'],
  closed: [],
};

export function isIncidentTransitionAllowed(from: IncidentStatus, to: IncidentStatus): boolean {
  if (from === to) return true;
  return INCIDENT_ALLOWED_TRANSITIONS[from].includes(to);
}

export function isSupportTicketTransitionAllowed(
  from: SupportTicketStatus,
  to: SupportTicketStatus
): boolean {
  if (from === to) return true;
  return SUPPORT_TICKET_ALLOWED_TRANSITIONS[from].includes(to);
}

export function computeSupportTicketSlaDeadline(
  createdAtIso: string,
  priority: SupportTicketPriority
): string {
  const baseMs = Date.parse(createdAtIso);
  const hours = SUPPORT_TICKET_SLA_HOURS[priority];
  return new Date(baseMs + hours * 60 * 60 * 1000).toISOString();
}

export function isSupportTicketSlaBreached(
  status: SupportTicketStatus,
  slaDeadlineIso: string,
  nowMs = Date.now()
): boolean {
  if (status === 'resolved' || status === 'closed') return false;
  return Date.parse(slaDeadlineIso) < nowMs;
}
