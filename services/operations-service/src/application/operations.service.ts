import crypto from 'node:crypto';
import {
  buildCursorPage,
  NotFoundError,
  ValidationError,
  type AuditEventPayload,
} from '@saferoam/contracts';
import {
  isSafeWebhookUrl,
  type OperationsRepository,
  type WebhookSubscription,
} from '../domain/models.js';

export class OperationsApplicationService {
  constructor(private readonly repo: OperationsRepository) {}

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
}
