import crypto from 'node:crypto';
import type { DeadLetterEnvelope } from '@saferoam/contracts';

export type AlertStatus = 'active' | 'acknowledged' | 'manual_handoff_requested' | 'resolved';

export interface AlertRecord {
  id: string;
  idempotencyKey: string;
  userId: string;
  userName: string;
  sessionId: string | null;
  alertType: string;
  severity: string;
  status: AlertStatus;
  escalationLevel: number;
  maxEscalationLevel: number;
  nextEscalationAt: string | null;
  lastEscalatedAt: string | null;
  escalationIntervalsSeconds: number[];
  targetContactIds: string[] | null;
  stagedEscalation: boolean;
  lastLat: string | null;
  lastLng: string | null;
  responseTokenHash: string;
  responseTokenExpiresAt: string;
  isCovert: boolean;
  isRead: boolean;
  createdAt: string;
  resolvedAt: string | null;
}

export interface UserEscalationPolicy {
  userId: string;
  intervalsSeconds: number[];
  contactOrder: string[];
  stagedEscalation: boolean;
  reminderLeadSeconds: number;
  updatedAt: string;
}

export type DeliveryChannel = 'sms' | 'email' | 'push';

export type DeliveryStatus = 'queued' | 'retrying' | 'sent' | 'delivered' | 'failed' | 'bounced';

export type OverallDeliveryStatus =
  | 'not_dispatched'
  | 'retrying'
  | 'sent'
  | 'delivered'
  | 'partially_delivered'
  | 'failed';

export interface AlertDeliveryRecord {
  id: string;
  alertId: string;
  contactId: string | null;
  contactName: string;
  channel: DeliveryChannel;
  destination: string;
  provider: string;
  status: DeliveryStatus;
  escalationLevel: number;
  attempts: number;
  maxAttempts: number;
  providerMessageId: string | null;
  failureReason: string | null;
  fallbackFromDeliveryId: string | null;
  nextAttemptAt: string;
  lastAttemptAt: string | null;
  sentAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DeliverySummary {
  totalDeliveries: number;
  totalContacts: number;
  deliveredContacts: number;
  sentContacts: number;
  pendingContacts: number;
  failedContacts: number;
  overallStatus: OverallDeliveryStatus;
}

export interface AlertWithDeliveries extends AlertRecord {
  deliveries: AlertDeliveryRecord[];
  deliverySummary: DeliverySummary;
}

export interface ListAlertsOptions {
  readonly includeCovert?: boolean;
  readonly status?: AlertStatus;
  readonly limit?: number;
  readonly cursor?: string | null;
}

export interface AdminListAlertsOptions extends ListAlertsOptions {
  readonly userId?: string;
}

export interface AlertRepository {
  findByIdempotencyKey(key: string): Promise<AlertRecord | null>;
  findById(id: string): Promise<AlertRecord | null>;
  findByResponseTokenHash(tokenHash: string): Promise<AlertRecord | null>;
  listByUser(userId: string, options?: ListAlertsOptions): Promise<AlertRecord[]>;
  listAllAlerts(options?: AdminListAlertsOptions): Promise<AlertRecord[]>;
  countAlerts(options?: { readonly status?: AlertStatus; readonly userId?: string; readonly includeCovert?: boolean }): Promise<number>;
  listActiveEscalations(options?: { readonly limit?: number; readonly cursor?: string | null }): Promise<AlertRecord[]>;
  countActiveEscalations(): Promise<number>;
  create(alert: AlertRecord): Promise<AlertRecord>;
  createIdempotent(alert: AlertRecord): Promise<{ alert: AlertRecord; created: boolean }>;
  update(alert: AlertRecord): Promise<void>;
  acknowledgeIfMutable(
    alertId: string,
    nextStatus: 'acknowledged' | 'manual_handoff_requested',
    nowIso: string
  ): Promise<AlertRecord | null>;
  resolveAlertState(alertId: string, nowIso: string): Promise<AlertRecord | null>;
  deleteByIdForUser(userId: string, alertId: string): Promise<boolean>;
  claimDueEscalations(nowIso: string, limit?: number): Promise<AlertRecord[]>;
}

export interface EscalationPolicyRepository {
  getByUserId(userId: string): Promise<UserEscalationPolicy | null>;
  upsert(policy: UserEscalationPolicy): Promise<UserEscalationPolicy>;
  claimCheckinReminderSent(checkinId: string, userId: string, sentAtIso: string): Promise<boolean>;
}

export interface AlertDeliveryRepository {
  create(delivery: AlertDeliveryRecord): Promise<AlertDeliveryRecord>;
  createOrGetPrimary?(
    delivery: AlertDeliveryRecord
  ): Promise<{ delivery: AlertDeliveryRecord; created: boolean }>;
  claimForAttempt?(id: string, leaseMs?: number): Promise<AlertDeliveryRecord | null>;
  findById(id: string): Promise<AlertDeliveryRecord | null>;
  findByProviderMessageId(provider: string, providerMessageId: string): Promise<AlertDeliveryRecord | null>;
  listByAlertId(alertId: string): Promise<AlertDeliveryRecord[]>;
  listByAlertIds(alertIds: readonly string[]): Promise<Map<string, AlertDeliveryRecord[]>>;
  listDueRetries(limit?: number): Promise<AlertDeliveryRecord[]>;
  update(delivery: AlertDeliveryRecord): Promise<void>;
}

export interface DeadLetterRepository {
  record(entry: DeadLetterEnvelope): Promise<void>;
  list(limit?: number): Promise<DeadLetterEnvelope[]>;
}

export const DEFAULT_ESCALATION_INTERVALS_SECONDS: readonly number[] = [120, 300];
export const DEFAULT_RESPONSE_TOKEN_TTL_SECONDS = 86_400;

export function parseEscalationIntervalsSeconds(
  raw: string | undefined,
  fallback: readonly number[] = DEFAULT_ESCALATION_INTERVALS_SECONDS
): number[] {
  if (!raw || !raw.trim()) return [...fallback];
  const parsed = raw
    .split(',')
    .map((part) => parseInt(part.trim(), 10))
    .filter((n) => Number.isFinite(n) && n > 0);
  return parsed.length > 0 ? parsed : [...fallback];
}

export function summarizeAlertDeliveries(deliveries: readonly AlertDeliveryRecord[]): DeliverySummary {
  if (deliveries.length === 0) {
    return {
      totalDeliveries: 0,
      totalContacts: 0,
      deliveredContacts: 0,
      sentContacts: 0,
      pendingContacts: 0,
      failedContacts: 0,
      overallStatus: 'not_dispatched',
    };
  }

  // Group deliveries per recipient contact (falling back to destination if contactId is null)
  const byContact = new Map<string, AlertDeliveryRecord[]>();
  for (const d of deliveries) {
    const key = d.contactId ?? `dest:${d.contactName}:${d.destination}`;
    const list = byContact.get(key);
    if (list) list.push(d);
    else byContact.set(key, [d]);
  }

  let deliveredContacts = 0;
  let sentContacts = 0;
  let pendingContacts = 0;
  let failedContacts = 0;

  for (const group of byContact.values()) {
    if (group.some((d) => d.status === 'delivered')) {
      deliveredContacts += 1;
    } else if (group.some((d) => d.status === 'sent')) {
      sentContacts += 1;
    } else if (group.some((d) => d.status === 'queued' || d.status === 'retrying')) {
      pendingContacts += 1;
    } else {
      failedContacts += 1;
    }
  }

  const totalContacts = byContact.size;
  const succeededContacts = deliveredContacts + sentContacts;

  let overallStatus: OverallDeliveryStatus;
  if (deliveredContacts === totalContacts) {
    overallStatus = 'delivered';
  } else if (succeededContacts === totalContacts) {
    overallStatus = 'sent';
  } else if (succeededContacts > 0) {
    overallStatus = 'partially_delivered';
  } else if (pendingContacts > 0) {
    overallStatus = 'retrying';
  } else {
    overallStatus = 'failed';
  }

  return {
    totalDeliveries: deliveries.length,
    totalContacts,
    deliveredContacts,
    sentContacts,
    pendingContacts,
    failedContacts,
    overallStatus,
  };
}

export function hashResponseToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}
