import {
  auditLogsQuerySchema,
  createMicroserviceServer,
  createWebhookBodySchema,
  ForbiddenError,
  MfaRequiredError,
  parseQueryWithSchema,
  parseWithSchema,
  recordAuditBodySchema,
  setFeatureFlagBodySchema,
  toggleWebhookBodySchema,
  type AuditEventPayload,
  type SqlExecutor,
} from '@saferoam/contracts';
import { OperationsApplicationService } from './application/operations.service.js';
import type { OperationsRepository } from './domain/models.js';
import { InMemoryOperationsRepository } from './infrastructure/repositories.js';

export interface OperationsAppOptions {
  readonly port?: number;
  readonly version?: string;
  readonly internalAuthSecret?: string;
  readonly repository?: OperationsRepository;
  readonly db?: SqlExecutor;
}

export function createOperationsApp(options: OperationsAppOptions = {}) {
  const port = options.port ?? parseInt(process.env.PORT ?? '4006', 10);
  const version = options.version ?? process.env.APP_VERSION ?? '2.0.0';
  const repository = options.repository ?? new InMemoryOperationsRepository();
  const useCases = new OperationsApplicationService(repository);

  const server = createMicroserviceServer(
    {
      serviceName: 'operations-service',
      domain: 'ops',
      port,
      version,
      internalAuthSecret: options.internalAuthSecret,
      readinessCheck: options.db ? () => options.db!.ping() : undefined,
      onShutdown: options.db ? () => options.db!.close() : undefined,
    },
    async (ctx) => {
      // Internal audit ingestion from peer domain services
      if (ctx.method === 'POST' && ctx.pathname === '/internal/v1/audit') {
        const payload = parseWithSchema(recordAuditBodySchema, await ctx.readJson(), 'audit event');
        const data = await useCases.recordAudit(payload as AuditEventPayload);
        ctx.sendJson(201, { success: true, data });
        return true;
      }

      // Admin RBAC & mandatory MFA enforcement
      if (!ctx.isAdmin) {
        throw new ForbiddenError('Administrator privileges required.');
      }
      if (!ctx.mfaVerified || ctx.isDuress) {
        throw new MfaRequiredError(
          'Multi-factor authentication is required for administrator access.',
          403,
          { mfaRequired: true }
        );
      }

      if (ctx.method === 'GET' && ctx.pathname === '/admin/dashboard') {
        ctx.sendJson(200, { success: true, data: await useCases.getDashboardSummary() });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/admin/audit-logs') {
        const query = parseQueryWithSchema(auditLogsQuerySchema, ctx.query, 'audit logs query');
        const page = await useCases.listAuditLogs(query.limit, query.cursor);
        ctx.sendJson(200, { success: true, data: page.items, meta: page.meta });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/admin/feature-flags') {
        ctx.sendJson(200, { success: true, data: await useCases.listFeatureFlags() });
        return true;
      }

      const flagMatch = ctx.pathname.match(/^\/admin\/feature-flags\/([^/]+)$/);
      if (ctx.method === 'PATCH' && flagMatch) {
        const body = parseWithSchema(setFeatureFlagBodySchema, await ctx.readJson(), 'feature flag update');
        const flag = await useCases.setFeatureFlag(
          decodeURIComponent(flagMatch[1]!),
          body.enabled,
          body.description
        );
        ctx.sendJson(200, { success: true, data: flag });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/admin/webhooks') {
        ctx.sendJson(200, { success: true, data: await useCases.listWebhooks() });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/admin/webhooks') {
        const body = parseWithSchema(createWebhookBodySchema, await ctx.readJson(), 'webhook creation');
        const created = await useCases.createWebhook(body);
        ctx.sendJson(201, { success: true, data: created });
        return true;
      }

      const webhookMatch = ctx.pathname.match(/^\/admin\/webhooks\/([^/]+)$/);
      if (webhookMatch) {
        const webhookId = decodeURIComponent(webhookMatch[1]!);
        if (ctx.method === 'PATCH') {
          const body = parseWithSchema(toggleWebhookBodySchema, await ctx.readJson(), 'webhook update');
          const updated = await useCases.toggleWebhook(webhookId, body.enabled);
          ctx.sendJson(200, { success: true, data: updated });
          return true;
        }
        if (ctx.method === 'DELETE') {
          await useCases.deleteWebhook(webhookId);
          ctx.sendJson(200, { success: true, data: { deleted: true } });
          return true;
        }
      }

      return false;
    }
  );

  return { ...server, useCases };
}
