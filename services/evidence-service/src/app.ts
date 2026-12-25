import type http from 'node:http';
import { pipeline } from 'node:stream/promises';
import Busboy from 'busboy';
import {
  applyApiSecurityHeaders,
  createMicroserviceServer,
  evidenceDownloadQuerySchema,
  evidenceListQuerySchema,
  InMemoryOutbox,
  MAX_EVIDENCE_UPLOAD_BYTES,
  parseQueryWithSchema,
  parseWithSchema,
  PayloadTooLargeError,
  pqcHandshakeBodySchema,
  pqcKeyQuerySchema,
  pqcRotateBodySchema,
  resolveAes256KeyBase64,
  storeEvidenceBodySchema,
  UnauthorizedError,
  ValidationError,
  type OutboxStore,
  type SqlExecutor,
} from '@saferoam/contracts';
import {
  EvidenceApplicationService,
  UploadGrantCleanupWorker,
  type UploadEvidenceResult,
} from './application/evidence.service.js';
import { PqcApplicationService } from './application/pqc.service.js';
import { VaultCipher, type EvidenceRepository } from './domain/models.js';
import { PqcKeyWrapCipher, type PqcKeyStore } from './domain/pqc.js';
import {
  InMemoryObjectStorage,
  type ObjectStorage,
} from './infrastructure/object-storage.js';
import { InMemoryPqcKeyStore } from './infrastructure/pqc-key-store.js';
import { InMemoryEvidenceRepository } from './infrastructure/repositories.js';

export interface EvidenceAppOptions {
  readonly port?: number;
  readonly version?: string;
  readonly internalAuthSecret?: string;
  readonly vaultKey?: Buffer;
  readonly repository?: EvidenceRepository;
  readonly pqcKeyStore?: PqcKeyStore;
  readonly requirePqc?: boolean;
  readonly pqcPendingKeyTtlSeconds?: number;
  readonly pqcSessionKeyTtlSeconds?: number;
  readonly storage?: ObjectStorage;
  readonly outbox?: OutboxStore;
  readonly db?: SqlExecutor;
  readonly now?: () => number;
  readonly uploadGrantTtlSeconds?: number;
  readonly downloadTokenTtlSeconds?: number;
  readonly maxUploadBytes?: number;
  readonly cleanupIntervalMs?: number;
  readonly autoStartCleanupWorker?: boolean;
}

function handleMultipartEvidenceUpload(
  req: http.IncomingMessage,
  userId: string,
  useCases: EvidenceApplicationService,
  maxUploadBytes: number
): Promise<UploadEvidenceResult> {
  return new Promise((resolve, reject) => {
    let busboy: Busboy.Busboy;
    try {
      busboy = Busboy({
        headers: req.headers,
        limits: {
          files: 1,
          fields: 10,
          fileSize: maxUploadBytes,
        },
      });
    } catch (err) {
      reject(
        new ValidationError(
          `Invalid multipart upload request: ${err instanceof Error ? err.message : String(err)}`
        )
      );
      return;
    }

    let settled = false;
    let fileSeen = false;
    let uploadPromise: Promise<UploadEvidenceResult> | null = null;

    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      req.unpipe(busboy);
      req.resume();
      reject(err);
    };

    busboy.on('file', (_fieldName, fileStream, info) => {
      if (fileSeen) {
        fileStream.resume();
        fail(new ValidationError('Only one evidence file may be uploaded per request.'));
        return;
      }
      fileSeen = true;

      fileStream.on('limit', () => {
        const limitErr = new PayloadTooLargeError(
          `Evidence upload exceeds maximum allowed size of ${Math.floor(maxUploadBytes / (1024 * 1024))} MiB.`
        );
        fileStream.destroy(limitErr);
      });

      uploadPromise = useCases.uploadEvidenceStream(userId, {
        stream: fileStream,
        mimeType: info.mimeType || 'application/octet-stream',
        declaredSizeBytes: null,
        originalFilename: info.filename || null,
      });
      uploadPromise.catch(fail);
    });

    busboy.on('filesLimit', () => {
      fail(new ValidationError('Only one evidence file may be uploaded per request.'));
    });

    busboy.on('error', (err) => {
      fail(
        new ValidationError(
          `Malformed multipart upload stream: ${err instanceof Error ? err.message : String(err)}`
        )
      );
    });

    busboy.on('close', () => {
      if (settled) return;
      if (!fileSeen || !uploadPromise) {
        fail(new ValidationError('Multipart upload must include a file field.'));
        return;
      }
      uploadPromise.then(
        (result) => {
          if (!settled) {
            settled = true;
            resolve(result);
          }
        },
        (err) => fail(err)
      );
    });

    req.on('aborted', () => fail(new ValidationError('Upload stream aborted by client.')));
    req.on('error', fail);
    req.pipe(busboy);
  });
}

export function createEvidenceApp(options: EvidenceAppOptions = {}) {
  const port = options.port ?? parseInt(process.env.PORT ?? '4005', 10);
  const version = options.version ?? process.env.APP_VERSION ?? '2.0.0';
  const vaultKey = resolveAes256KeyBase64('DATA_ENCRYPTION_KEY_BASE64', {
    explicitKey: options.vaultKey,
  });
  const repository = options.repository ?? new InMemoryEvidenceRepository();
  const pqcKeyStore = options.pqcKeyStore ?? new InMemoryPqcKeyStore();
  const storage = options.storage ?? new InMemoryObjectStorage();
  const outbox = options.outbox ?? new InMemoryOutbox();
  const cipher = new VaultCipher(vaultKey);
  const pqcWrapCipher = new PqcKeyWrapCipher(vaultKey);
  const pqcService = new PqcApplicationService(pqcKeyStore, pqcWrapCipher, {
    now: options.now,
    requirePqc: options.requirePqc,
    pendingKeyTtlSeconds: options.pqcPendingKeyTtlSeconds,
    sessionKeyTtlSeconds: options.pqcSessionKeyTtlSeconds,
  });
  const maxUploadBytes = options.maxUploadBytes ?? MAX_EVIDENCE_UPLOAD_BYTES;
  const useCases = new EvidenceApplicationService(repository, outbox, cipher, storage, {
    now: options.now,
    uploadGrantTtlSeconds: options.uploadGrantTtlSeconds,
    downloadTokenTtlSeconds: options.downloadTokenTtlSeconds,
    maxUploadBytes,
    pqcService,
  });

  const cleanupIntervalMs =
    options.cleanupIntervalMs ?? parseInt(process.env.EVIDENCE_GRANT_CLEANUP_INTERVAL_MS ?? '60000', 10);
  let cleanupWorker: UploadGrantCleanupWorker | null = null;

  const server = createMicroserviceServer(
    {
      serviceName: 'evidence-service',
      domain: 'core',
      port,
      version,
      internalAuthSecret: options.internalAuthSecret,
      readinessCheck: async () => {
        if (options.db && !(await options.db.ping())) return false;
        if (storage.ping && !(await storage.ping())) return false;
        return true;
      },
      onShutdown: async () => {
        cleanupWorker?.stop();
        if (options.db) await options.db.close();
      },
      customMetrics: () => {
        const stats = cleanupWorker?.getStats();
        return [
          '# HELP saferoam_evidence_expired_grants_cleaned_total Total expired upload grants cleaned up',
          '# TYPE saferoam_evidence_expired_grants_cleaned_total counter',
          `saferoam_evidence_expired_grants_cleaned_total ${stats?.cleanedGrantsTotal ?? 0}`,
          '# HELP saferoam_evidence_orphaned_objects_deleted_total Total orphaned S3 objects deleted during cleanup',
          '# TYPE saferoam_evidence_orphaned_objects_deleted_total counter',
          `saferoam_evidence_orphaned_objects_deleted_total ${stats?.deletedObjectsTotal ?? 0}`,
        ];
      },
    },
    async (ctx) => {
      if (ctx.method === 'GET' && ctx.pathname === '/internal/v1/outbox/pending') {
        ctx.sendJson(200, { success: true, data: await outbox.listPending(50) });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/internal/v1/grants/cleanup') {
        const result = cleanupWorker
          ? await cleanupWorker.runOnce()
          : await useCases.cleanupExpiredUploadGrants();
        ctx.sendJson(200, { success: true, data: result });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/internal/v1/crypto/pqc-keys/rotate') {
        const body = parseWithSchema(pqcRotateBodySchema, await ctx.readJson(), 'PQC key rotation');
        const rotated = await pqcService.rotateKeys({
          rotatedBy: ctx.userId ?? 'internal-system',
          reason: body.reason,
          revokeActiveSessions: body.revokeActiveSessions,
        });
        ctx.sendJson(200, { success: true, data: rotated });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/internal/v1/crypto/pqc-keys/cleanup') {
        const cleaned = await pqcService.cleanupExpired();
        ctx.sendJson(200, { success: true, data: cleaned });
        return true;
      }

      const internalAdminEvidenceMatch = ctx.pathname.match(/^\/internal\/v1\/admin\/users\/([^/]+)\/evidence$/);
      if (ctx.method === 'GET' && internalAdminEvidenceMatch) {
        const query = parseQueryWithSchema(evidenceListQuerySchema, ctx.query, 'admin evidence list query');
        const page = await useCases.listUserEvidenceMetadataForAdmin(
          decodeURIComponent(internalAdminEvidenceMatch[1]!),
          query
        );
        ctx.sendJson(200, { success: true, data: page.items, meta: page.meta });
        return true;
      }

      // ── Post-Quantum Key Encapsulation (NIST FIPS 203 ML-KEM) ──
      // Bound strictly to ctx.userId when signed in; unauthenticated pre-login
      // keys cannot be used for authenticated evidence submission.
      if (ctx.method === 'GET' && ctx.pathname === '/crypto/pqc-status') {
        ctx.sendJson(200, { success: true, data: await pqcService.getStatus() });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/crypto/pqc-key') {
        const query = parseQueryWithSchema(pqcKeyQuerySchema, ctx.query, 'PQC key request');
        const issued = await pqcService.issuePublicKey(query.mode, ctx.userId ?? null);
        ctx.res.setHeader('X-SafeRoam-Cipher', issued.mode);
        ctx.res.setHeader('X-SafeRoam-PQC-Key-Id', issued.keyId);
        ctx.sendJson(200, { success: true, data: issued });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/crypto/pqc-handshake') {
        const body = parseWithSchema(pqcHandshakeBodySchema, await ctx.readJson(), 'PQC handshake');
        const result = await pqcService.completeHandshake(body, ctx.userId ?? null);
        ctx.res.setHeader('X-SafeRoam-Cipher', result.mode);
        ctx.res.setHeader('X-SafeRoam-PQC-Key-Id', result.keyId);
        ctx.sendJson(200, { success: true, data: result });
        return true;
      }

      // Authorized download supports either short-lived signed `?token=...` OR authenticated owner session
      const downloadMatch = ctx.pathname.match(/^\/evidence\/([^/]+)\/download$/);
      if (ctx.method === 'GET' && downloadMatch) {
        const evidenceId = decodeURIComponent(downloadMatch[1]!);
        const query = parseQueryWithSchema(evidenceDownloadQuerySchema, ctx.query, 'download query');
        const downloadToken = query.token ?? null;
        const opened = await useCases.openAuthorizedDownload(evidenceId, {
          userId: ctx.userId,
          downloadToken,
        });

        applyApiSecurityHeaders(ctx.res);
        ctx.res.setHeader('Content-Type', opened.mimeType);
        ctx.res.setHeader('Content-Disposition', `attachment; filename="${opened.filename}"`);
        ctx.res.setHeader('Cache-Control', 'private, no-store, max-age=0');
        ctx.res.setHeader('X-Content-Type-Options', 'nosniff');
        if (opened.fileSizeBytes !== null && Number.isFinite(opened.fileSizeBytes)) {
          ctx.res.setHeader('Content-Length', String(opened.fileSizeBytes));
        }
        if (opened.sha256Checksum) {
          ctx.res.setHeader('X-Evidence-SHA256', opened.sha256Checksum);
        }
        ctx.res.statusCode = 200;

        try {
          await pipeline(opened.stream, ctx.res);
        } catch (err) {
          if (!ctx.res.headersSent) {
            throw err;
          }
          ctx.res.destroy(err instanceof Error ? err : new Error(String(err)));
        }
        return true;
      }

      if (!ctx.userId) {
        throw new UnauthorizedError('Authentication required.');
      }

      if (ctx.method === 'POST' && ctx.pathname === '/crypto/pqc-keys/rotate') {
        const body = parseWithSchema(pqcRotateBodySchema, await ctx.readJson(), 'PQC key rotation');
        const rotated = await pqcService.revokeUserKeys(ctx.userId, body.reason ?? 'user_rotation');
        ctx.sendJson(200, { success: true, data: rotated });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/evidence') {
        const query = parseQueryWithSchema(evidenceListQuerySchema, ctx.query, 'evidence list query');
        const page = await useCases.listUserEvidence(ctx.userId, query);
        ctx.sendJson(200, { success: true, data: page.items, meta: page.meta });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/evidence/upload') {
        const contentType = String(ctx.req.headers['content-type'] ?? '');
        const isMultipart = contentType.toLowerCase().startsWith('multipart/form-data');

        const data = isMultipart
          ? await handleMultipartEvidenceUpload(ctx.req, ctx.userId, useCases, maxUploadBytes)
          : await useCases.uploadEvidenceStream(ctx.userId, {
              stream: ctx.req,
              mimeType: contentType || 'application/octet-stream',
              declaredSizeBytes: ctx.req.headers['content-length']
                ? Number(ctx.req.headers['content-length'])
                : null,
              originalFilename:
                typeof ctx.req.headers['x-file-name'] === 'string'
                  ? ctx.req.headers['x-file-name']
                  : null,
            });

        ctx.sendJson(201, { success: true, data });
        return true;
      }

      const grantMatch = ctx.pathname.match(/^\/evidence\/([^/]+)\/download-grant$/);
      if (ctx.method === 'POST' && grantMatch) {
        const evidenceId = decodeURIComponent(grantMatch[1]!);
        const data = await useCases.issueDownloadGrant(ctx.userId, evidenceId);
        ctx.sendJson(200, { success: true, data });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/evidence') {
        const body = parseWithSchema(storeEvidenceBodySchema, await ctx.readJson(), 'evidence record');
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

  cleanupWorker = new UploadGrantCleanupWorker(useCases, cleanupIntervalMs, 100, server.logger);
  if (options.autoStartCleanupWorker !== false) {
    cleanupWorker.start();
  }

  return { ...server, useCases, pqcService, storage, outbox, cleanupWorker };
}
