import {
  adminVerifyZoneBodySchema,
  adminZonesQuerySchema,
  createMicroserviceServer,
  InMemoryOutbox,
  parseQueryWithSchema,
  parseWithSchema,
  reportZoneBodySchema,
  UnauthorizedError,
  zonesListQuerySchema,
  type OutboxStore,
  type SqlExecutor,
} from '@saferoam/contracts';
import { CommunityApplicationService } from './application/community.service.js';
import type { CommunityRepository } from './domain/models.js';
import { InMemoryCommunityRepository } from './infrastructure/repositories.js';

export interface CommunityAppOptions {
  readonly port?: number;
  readonly version?: string;
  readonly internalAuthSecret?: string;
  readonly repository?: CommunityRepository;
  readonly outbox?: OutboxStore;
  readonly db?: SqlExecutor;
}

export function createCommunityApp(options: CommunityAppOptions = {}) {
  const port = options.port ?? parseInt(process.env.PORT ?? '4004', 10);
  const version = options.version ?? process.env.APP_VERSION ?? '2.0.0';
  const repository = options.repository ?? new InMemoryCommunityRepository();
  const outbox = options.outbox ?? new InMemoryOutbox();
  const useCases = new CommunityApplicationService(repository, outbox);

  const server = createMicroserviceServer(
    {
      serviceName: 'community-service',
      domain: 'core',
      port,
      version,
      internalAuthSecret: options.internalAuthSecret,
      readinessCheck: options.db ? () => options.db!.ping() : undefined,
      onShutdown: options.db ? () => options.db!.close() : undefined,
    },
    async (ctx) => {
      if (ctx.method === 'GET' && ctx.pathname === '/internal/v1/outbox/pending') {
        ctx.sendJson(200, { success: true, data: await outbox.listPending(50) });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/internal/v1/admin/zones') {
        const query = parseQueryWithSchema(adminZonesQuerySchema, ctx.query, 'admin zones query');
        const reporterUserId = ctx.query.get('reporterUserId')?.trim() || undefined;
        const page = await useCases.listZonesForAdmin({
          status: query.status,
          reporterUserId,
          limit: query.limit,
          cursor: query.cursor,
        });
        ctx.sendJson(200, { success: true, data: page.items, meta: page.meta });
        return true;
      }

      const internalAdminVerifyZoneMatch = ctx.pathname.match(/^\/internal\/v1\/admin\/zones\/([^/]+)\/verify$/);
      if (ctx.method === 'PUT' && internalAdminVerifyZoneMatch) {
        const body = parseWithSchema(adminVerifyZoneBodySchema, await ctx.readJson(), 'admin verify zone');
        const updated = await useCases.verifyZoneForAdmin(
          decodeURIComponent(internalAdminVerifyZoneMatch[1]!),
          body.status
        );
        ctx.sendJson(200, { success: true, data: updated });
        return true;
      }

      const internalAdminDeleteZoneMatch = ctx.pathname.match(/^\/internal\/v1\/admin\/zones\/([^/]+)$/);
      if (ctx.method === 'DELETE' && internalAdminDeleteZoneMatch) {
        await useCases.deleteZoneForAdmin(decodeURIComponent(internalAdminDeleteZoneMatch[1]!));
        ctx.sendJson(200, { success: true, data: { deleted: true } });
        return true;
      }

      if (!ctx.userId) {
        throw new UnauthorizedError('Authentication required.');
      }

      if (ctx.method === 'GET' && ctx.pathname === '/zones') {
        const query = parseQueryWithSchema(zonesListQuerySchema, ctx.query, 'zones query');
        const page = await useCases.listZones(query);
        ctx.sendJson(200, { success: true, data: page.items, meta: page.meta });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/zones') {
        const body = parseWithSchema(reportZoneBodySchema, await ctx.readJson(), 'zone report');
        const zone = await useCases.reportZone(ctx.userId, body, ctx.traceparent);
        ctx.sendJson(201, { success: true, data: zone });
        return true;
      }

      const voteMatch = ctx.pathname.match(/^\/zones\/([^/]+)\/vote$/);
      if (ctx.method === 'POST' && voteMatch) {
        const result = await useCases.voteZone(ctx.userId, decodeURIComponent(voteMatch[1]!));
        ctx.sendJson(200, { success: true, data: result.zone, meta: { alreadyVoted: result.alreadyVoted } });
        return true;
      }

      const flagMatch = ctx.pathname.match(/^\/zones\/([^/]+)\/flag$/);
      if (ctx.method === 'POST' && flagMatch) {
        const data = await useCases.flagZone(ctx.userId, decodeURIComponent(flagMatch[1]!), ctx.traceparent);
        ctx.sendJson(200, { success: true, data });
        return true;
      }

      return false;
    }
  );

  return { ...server, useCases, outbox };
}
