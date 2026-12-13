import {
  createMicroserviceServer,
  InMemoryOutbox,
  UnauthorizedError,
  type OutboxStore,
  type SqlExecutor,
} from '@saferoam/contracts';
import { AlertingApplicationService } from './application/alerting.service.js';
import type { AlertRepository } from './domain/models.js';
import { InMemoryAlertRepository } from './infrastructure/repositories.js';

export interface AlertingAppOptions {
  readonly port?: number;
  readonly version?: string;
  readonly internalAuthSecret?: string;
  readonly repository?: AlertRepository;
  readonly outbox?: OutboxStore;
  readonly db?: SqlExecutor;
}

export function createAlertingApp(options: AlertingAppOptions = {}) {
  const port = options.port ?? parseInt(process.env.PORT ?? '4003', 10);
  const version = options.version ?? process.env.APP_VERSION ?? '2.0.0';
  const repository = options.repository ?? new InMemoryAlertRepository();
  const outbox = options.outbox ?? new InMemoryOutbox();
  const useCases = new AlertingApplicationService(repository, outbox);

  const server = createMicroserviceServer(
    {
      serviceName: 'alerting-service',
      domain: 'safety',
      port,
      version,
      internalAuthSecret: options.internalAuthSecret,
      readinessCheck: options.db ? () => options.db!.ping() : undefined,
      onShutdown: options.db ? () => options.db!.close() : undefined,
    },
    async (ctx) => {
      // ── Internal mTLS endpoints ─────────────────────────────────
      if (ctx.method === 'POST' && ctx.pathname === '/internal/v1/alerts/trigger') {
        const body = await ctx.readJson<{
          idempotencyKey?: string;
          userId?: string;
          userName?: string;
          sessionId?: string | null;
          alertType?: string;
          severity?: string;
          lastLat?: number | null;
          lastLng?: number | null;
        }>();
        const result = await useCases.triggerAlert(body, ctx.traceparent);
        ctx.sendJson(result.deduplicated ? 200 : 201, { success: true, data: result });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/internal/v1/outbox/pending') {
        ctx.sendJson(200, { success: true, data: await outbox.listPending(50) });
        return true;
      }

      // ── Public trusted-contact emergency response links ─────────
      const emergencyMatch = ctx.pathname.match(/^\/alerts\/emergency\/([^/]+)$/);
      if (ctx.method === 'GET' && emergencyMatch) {
        const data = await useCases.getPublicEmergencyContext(decodeURIComponent(emergencyMatch[1]!));
        ctx.sendJson(200, { success: true, data });
        return true;
      }

      const ackMatch = ctx.pathname.match(/^\/alerts\/emergency\/([^/]+)\/acknowledge$/);
      if (ctx.method === 'POST' && ackMatch) {
        const body = await ctx.readJson<{ outcome?: 'acknowledged' | 'called_emergency' }>();
        const data = await useCases.acknowledgeByToken(
          decodeURIComponent(ackMatch[1]!),
          body.outcome ?? 'acknowledged',
          ctx.traceparent
        );
        ctx.sendJson(200, { success: true, data });
        return true;
      }

      // ── Authenticated Alert Lifecycle ───────────────────────────
      if (!ctx.userId) {
        throw new UnauthorizedError('Authentication required.');
      }

      if (ctx.method === 'GET' && ctx.pathname === '/alerts') {
        ctx.sendJson(200, { success: true, data: await useCases.listUserAlerts(ctx.userId) });
        return true;
      }

      const readMatch = ctx.pathname.match(/^\/alerts\/([^/]+)\/read$/);
      if (ctx.method === 'PATCH' && readMatch) {
        const updated = await useCases.markRead(ctx.userId, decodeURIComponent(readMatch[1]!));
        ctx.sendJson(200, { success: true, data: updated });
        return true;
      }

      const resolveMatch = ctx.pathname.match(/^\/alerts\/([^/]+)\/resolve$/);
      if (ctx.method === 'POST' && resolveMatch) {
        const updated = await useCases.resolveAlert(
          ctx.userId,
          decodeURIComponent(resolveMatch[1]!),
          ctx.traceparent
        );
        ctx.sendJson(200, { success: true, data: updated });
        return true;
      }

      const alertIdMatch = ctx.pathname.match(/^\/alerts\/([^/]+)$/);
      if (alertIdMatch) {
        const alertId = decodeURIComponent(alertIdMatch[1]!);
        if (ctx.method === 'GET') {
          ctx.sendJson(200, { success: true, data: await useCases.getUserAlert(ctx.userId, alertId) });
          return true;
        }
        if (ctx.method === 'DELETE') {
          await useCases.deleteAlert(ctx.userId, alertId);
          ctx.sendJson(200, { success: true, data: { deleted: true } });
          return true;
        }
      }

      return false;
    }
  );

  return { ...server, useCases, outbox };
}
