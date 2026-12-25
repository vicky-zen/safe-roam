import type { AuditEventPayload } from '@saferoam/contracts';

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

export type StoredAuditLog = AuditEventPayload & { id: string; recordedAt: string };

export interface OperationsRepository {
  recordAudit(log: StoredAuditLog): Promise<StoredAuditLog>;
  listAuditLogs(limit: number, cursor?: string | null): Promise<StoredAuditLog[]>;
  countAuditLogs(): Promise<number>;
  listFeatureFlags(): Promise<FeatureFlag[]>;
  upsertFeatureFlag(key: string, enabled: boolean, description?: string): Promise<FeatureFlag>;
  listWebhooks(): Promise<WebhookSubscription[]>;
  createWebhook(hook: WebhookSubscription): Promise<WebhookSubscription>;
  toggleWebhook(webhookId: string, enabled: boolean): Promise<WebhookSubscription | null>;
  deleteWebhook(webhookId: string): Promise<boolean>;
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
