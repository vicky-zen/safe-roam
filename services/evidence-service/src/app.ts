import crypto from 'node:crypto';
import {
  createMicroserviceServer,
  InMemoryOutbox,
  UnauthorizedError,
  type OutboxStore,
  type SqlExecutor,
} from '@saferoam/contracts';
import { EvidenceApplicationService } from './application/evidence.service.js';
import { VaultCipher, type EvidenceRepository } from './domain/models.js';
import { InMemoryEvidenceRepository } from './infrastructure/repositories.js';

export interface EvidenceAppOptions {
  readonly port?: number;
  readonly version?: string;
  readonly internalAuthSecret?: string;
  readonly vaultKey?: Buffer;
  readonly repository?: EvidenceRepository;
  readonly outbox?: OutboxStore;
  readonly db?: SqlExecutor;
}

export function createEvidenceApp(options: EvidenceAppOptions = {}) {
  const port = options.port ?? parseInt(process.env.PORT ?? '4005', 10);
  const version = options.version ?? process.env.APP_VERSION ?? '2.0.0';
  const vaultKey =
    options.vaultKey ??
    (process.env.DATA_ENCRYPTION_KEY_BASE64
      ? Buffer.from(process.env.DATA_ENCRYPTION_KEY_BASE64, 'base64')
      : crypto.randomBytes(32));
  const repository = options.repository ?? new InMemoryEvidenceRepository();
  const outbox = options.outbox ?? new InMemoryOutbox();
  const cipher = new VaultCipher(vaultKey);
  const useCases = new EvidenceApplicationService(repository, outbox, cipher);

  const server = createMicroserviceServer(
    {
      serviceName: 'evidence-service',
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

      if (!ctx.userId) {
        throw new UnauthorizedError('Authentication required.');
      }

      if (ctx.method === 'GET' && ctx.pathname === '/evidence') {
        ctx.sendJson(200, { success: true, data: await useCases.listUserEvidence(ctx.userId) });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/evidence/upload') {
        const data = await useCases.issueUploadGrant(
          ctx.userId,
          Number(ctx.req.headers['content-length'] ?? 0),
          String(ctx.req.headers['content-type'] ?? 'application/octet-stream')
        );
        ctx.sendJson(201, { success: true, data });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/evidence') {
        const body = await ctx.readJson<{
          type?: 'text' | 'photo' | 'audio';
          title?: string | null;
          content?: string | null;
          sessionId?: string | null;
          uploadToken?: string;
        }>();
        const created = await useCases.storeEvidence(ctx.userId, body, ctx.traceparent);
        ctx.sendJson(201, { success: true, data: created });
        return true;
      }

      const deleteMatch = ctx.pathname.match(/^\/evidence\/([^/]+)$/);
      if (ctx.method === 'DELETE' && deleteMatch) {
        await useCases.deleteEvidence(ctx.userId, decodeURIComponent(deleteMatch[1]!));
        ctx.sendJson(200, { success: true, data: { deleted: true } });
        return true;
      }

      return false;
    }
  );

  return { ...server, useCases, outbox };
}
