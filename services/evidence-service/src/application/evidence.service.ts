import crypto from 'node:crypto';
import { PassThrough, Transform, type Readable, type TransformCallback } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  buildCursorPage,
  ForbiddenError,
  GoneError,
  KAFKA_TOPICS,
  MAX_EVIDENCE_UPLOAD_BYTES,
  NotFoundError,
  PayloadTooLargeError,
  PqcRequiredError,
  UnauthorizedError,
  validateUploadMetadata,
  ValidationError,
  type OutboxStore,
} from '@saferoam/contracts';
import {
  assertEvidenceTypeMatchesMime,
  sanitizeFilename,
  validateFileSignature,
} from '../domain/file-signature.js';
import {
  VaultCipher,
  type EvidenceRecord,
  type EvidenceRepository,
  type ListEvidenceOptions,
} from '../domain/models.js';
import type { PqcEnvelope } from '../domain/pqc.js';
import type { ObjectStorage } from '../infrastructure/object-storage.js';
import type { PqcApplicationService } from './pqc.service.js';

export const DEFAULT_UPLOAD_GRANT_TTL_SECONDS = 600; // 10 minutes
export const DEFAULT_DOWNLOAD_TOKEN_TTL_SECONDS = 60; // 60 seconds
const SIGNATURE_PROBE_BYTES = 64;

export interface EvidenceServiceHooks {
  readonly now?: () => number;
  readonly uploadGrantTtlSeconds?: number;
  readonly downloadTokenTtlSeconds?: number;
  readonly maxUploadBytes?: number;
  readonly pqcService?: PqcApplicationService;
}

export interface UploadEvidenceStreamInput {
  readonly stream: Readable;
  readonly mimeType: string;
  readonly declaredSizeBytes?: number | null;
  readonly originalFilename?: string | null;
}

export interface UploadEvidenceResult {
  readonly uploadToken: string;
  readonly expiresAt: string;
  readonly fileSizeBytes: number;
  readonly mimeType: string;
  readonly sha256Checksum: string;
  readonly originalFilename: string;
}

export interface DownloadGrantResult {
  readonly evidenceId: string;
  readonly downloadToken: string;
  readonly downloadUrl: string;
  readonly expiresAt: string;
  readonly mimeType: string;
  readonly fileSizeBytes: number;
  readonly sha256Checksum: string | null;
  readonly originalFilename: string;
}

export interface OpenedEvidenceDownload {
  readonly evidenceId: string;
  readonly stream: Readable;
  readonly mimeType: string;
  readonly fileSizeBytes: number | null;
  readonly sha256Checksum: string | null;
  readonly filename: string;
}

export interface ExpiredGrantCleanupResult {
  readonly cleanedGrants: number;
  readonly deletedObjects: number;
  readonly failedObjectDeletions: number;
}

export class EvidenceApplicationService {
  private readonly now: () => number;
  private readonly uploadGrantTtlMs: number;
  private readonly downloadTokenTtlMs: number;
  private readonly maxUploadBytes: number;
  private readonly pqcService: PqcApplicationService | null;

  constructor(
    private readonly repo: EvidenceRepository,
    private readonly outbox: OutboxStore,
    private readonly cipher: VaultCipher,
    private readonly storage: ObjectStorage,
    hooks: EvidenceServiceHooks = {}
  ) {
    this.now = hooks.now ?? (() => Date.now());
    const uploadTtlS =
      hooks.uploadGrantTtlSeconds ??
      parseInt(process.env.EVIDENCE_UPLOAD_GRANT_TTL_SECONDS ?? String(DEFAULT_UPLOAD_GRANT_TTL_SECONDS), 10);
    const downloadTtlS =
      hooks.downloadTokenTtlSeconds ??
      parseInt(process.env.EVIDENCE_DOWNLOAD_TOKEN_TTL_SECONDS ?? String(DEFAULT_DOWNLOAD_TOKEN_TTL_SECONDS), 10);

    this.uploadGrantTtlMs = Math.max(1, Number.isFinite(uploadTtlS) ? uploadTtlS : DEFAULT_UPLOAD_GRANT_TTL_SECONDS) * 1000;
    this.downloadTokenTtlMs =
      Math.max(1, Number.isFinite(downloadTtlS) ? downloadTtlS : DEFAULT_DOWNLOAD_TOKEN_TTL_SECONDS) * 1000;
    this.maxUploadBytes = hooks.maxUploadBytes ?? MAX_EVIDENCE_UPLOAD_BYTES;
    this.pqcService = hooks.pqcService ?? null;
  }

  public async listUserEvidence(userId: string, options?: ListEvidenceOptions) {
    const limit = Math.min(Math.max(Math.trunc(options?.limit ?? 25) || 25, 1), 100);
    const owned = await this.repo.listByUser(userId, { ...options, limit });
    const projected = owned.map((r) => ({
      id: r.id,
      type: r.type,
      title: r.title,
      content: r.encryptedContent ? this.cipher.decrypt(r.encryptedContent) : null,
      mimeType: r.mimeType,
      fileSizeBytes: r.fileSizeBytes,
      sha256Checksum: r.sha256Checksum,
      originalFilename: r.originalFilename,
      hasFile: Boolean(r.objectKey),
      pqcKeyId: r.pqcKeyId ?? null,
      cipherMode: r.pqcCipherMode ?? null,
      pqcVerified: Boolean(r.pqcVerified),
      createdAt: r.createdAt,
    }));
    return buildCursorPage(projected, limit, (r) => ({ ts: r.createdAt, id: r.id }));
  }

  /**
   * Returns metadata-only evidence summaries for authorized admins.
   * Encrypted note contents, object storage keys, and download grants are never exposed.
   */
  public async listUserEvidenceMetadataForAdmin(userId: string, options?: ListEvidenceOptions) {
    const limit = Math.min(Math.max(Math.trunc(options?.limit ?? 25) || 25, 1), 100);
    const [owned, total] = await Promise.all([
      this.repo.listByUser(userId, { ...options, limit }),
      this.repo.countByUser(userId),
    ]);
    const page = buildCursorPage(owned, limit, (r) => ({ ts: r.createdAt, id: r.id }));
    return {
      items: page.items.map((r) => ({
        id: r.id,
        sessionId: r.sessionId,
        type: r.type,
        title: r.title,
        mimeType: r.mimeType,
        fileSizeBytes: r.fileSizeBytes,
        hasFile: Boolean(r.objectKey),
        cipherMode: r.pqcCipherMode ?? null,
        pqcVerified: Boolean(r.pqcVerified),
        createdAt: r.createdAt,
      })),
      meta: {
        ...page.meta,
        total,
      },
    };
  }

  /**
   * Streams an incoming evidence file directly through size verification, magic-byte file
   * signature validation, SHA-256 hashing, and per-object AES-256-GCM encryption into
   * S3-compatible object storage without buffering the full file in memory.
   */
  public async uploadEvidenceStream(
    userId: string,
    input: UploadEvidenceStreamInput
  ): Promise<UploadEvidenceResult> {
    const declaredBytes =
      typeof input.declaredSizeBytes === 'number' && Number.isFinite(input.declaredSizeBytes)
        ? input.declaredSizeBytes
        : 0;
    const validatedMeta = validateUploadMetadata(input.mimeType, declaredBytes);
    if (declaredBytes > this.maxUploadBytes) {
      throw new PayloadTooLargeError(
        `Evidence upload exceeds maximum allowed size of ${Math.floor(this.maxUploadBytes / (1024 * 1024))} MiB.`
      );
    }

    const originalFilename = sanitizeFilename(input.originalFilename, validatedMeta.mimeType);
    const objectKey = `vault/${userId}/${crypto.randomUUID()}.enc`;
    const aadContext = `${userId}:${objectKey}`;
    const maxBytes = this.maxUploadBytes;

    const sha256 = crypto.createHash('sha256');
    const abortController = new AbortController();
    const encryptedPassThrough = new PassThrough();
    const encryptStream = this.cipher.createEncryptStream(aadContext);

    let totalBytes = 0;
    let signatureVerified = false;
    let probeBuf: Buffer = Buffer.alloc(0);
    let putPromise: Promise<unknown> | null = null;
    let uploadStarted = false;

    const startStorageUpload = () => {
      if (uploadStarted) return;
      uploadStarted = true;
      putPromise = this.storage.putObjectStream(objectKey, encryptedPassThrough, {
        contentType: 'application/octet-stream',
        metadata: {
          'saferoam-key-id': this.cipher.getKeyId(),
          'saferoam-mime-type': validatedMeta.mimeType,
        },
        signal: abortController.signal,
      });
      // Prevent unhandled rejection before we await putPromise after pipeline finishes
      putPromise.catch(() => undefined);
    };

    const inspectAndHash = new Transform({
      transform(chunk: Buffer, _encoding: BufferEncoding, callback: TransformCallback) {
        try {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          if (buf.length === 0) {
            callback();
            return;
          }

          totalBytes += buf.length;
          if (totalBytes > maxBytes) {
            callback(
              new PayloadTooLargeError(
                `Evidence upload exceeds maximum allowed size of ${Math.floor(maxBytes / (1024 * 1024))} MiB.`
              )
            );
            return;
          }

          if (!signatureVerified) {
            probeBuf = probeBuf.length > 0 ? Buffer.concat([probeBuf, buf]) : buf;
            if (probeBuf.length >= SIGNATURE_PROBE_BYTES) {
              validateFileSignature(validatedMeta.mimeType, probeBuf);
              signatureVerified = true;
              startStorageUpload();
              sha256.update(probeBuf);
              const release = probeBuf;
              probeBuf = Buffer.alloc(0);
              callback(null, release);
              return;
            }
            callback();
            return;
          }

          sha256.update(buf);
          callback(null, buf);
        } catch (err) {
          callback(err instanceof Error ? err : new Error(String(err)));
        }
      },
      flush(callback: TransformCallback) {
        try {
          if (totalBytes === 0) {
            callback(new ValidationError('Evidence upload payload cannot be empty.'));
            return;
          }
          if (!signatureVerified) {
            validateFileSignature(validatedMeta.mimeType, probeBuf);
            signatureVerified = true;
            startStorageUpload();
            sha256.update(probeBuf);
            const release = probeBuf;
            probeBuf = Buffer.alloc(0);
            this.push(release);
          }
          callback();
        } catch (err) {
          callback(err instanceof Error ? err : new Error(String(err)));
        }
      },
    });

    try {
      await pipeline(input.stream, inspectAndHash, encryptStream, encryptedPassThrough);
      if (putPromise) {
        await putPromise;
      }
    } catch (err) {
      abortController.abort();
      encryptedPassThrough.destroy();
      if (uploadStarted) {
        await this.storage.deleteObject(objectKey).catch(() => undefined);
      }
      throw err;
    }

    const sha256Checksum = sha256.digest('hex');
    const uploadToken = crypto.randomBytes(24).toString('hex');
    const expiresAt = this.now() + this.uploadGrantTtlMs;

    try {
      await this.repo.createUploadGrant({
        uploadToken,
        userId,
        objectKey,
        mimeType: validatedMeta.mimeType,
        fileSizeBytes: totalBytes,
        sha256Checksum,
        originalFilename,
        encryptionKeyId: this.cipher.getKeyId(),
        expiresAt,
      });
    } catch (err) {
      await this.storage.deleteObject(objectKey).catch(() => undefined);
      throw err;
    }

    return {
      uploadToken,
      expiresAt: new Date(expiresAt).toISOString(),
      fileSizeBytes: totalBytes,
      mimeType: validatedMeta.mimeType,
      sha256Checksum,
      originalFilename,
    };
  }

  public async storeEvidence(
    userId: string,
    input: {
      type?: 'text' | 'photo' | 'audio';
      title?: string | null;
      content?: string | null;
      pqcEnvelope?: PqcEnvelope | null;
      sessionId?: string | null;
      uploadToken?: string;
    },
    traceparent?: string
  ) {
    const type = input.type === 'photo' || input.type === 'audio' ? input.type : 'text';
    let objectKey: string | null = null;
    let mimeType: string | null = null;
    let fileSizeBytes: number | null = null;
    let sha256Checksum: string | null = null;
    let originalFilename: string | null = null;
    let encryptionKeyId: string | null = null;
    let pqcKeyId: string | null = null;
    let pqcCipherMode: string | null = null;
    let pqcVerified = false;
    let resolvedContent: string | null = input.content ? String(input.content) : null;

    if (input.pqcEnvelope) {
      if (!this.pqcService) {
        throw new PqcRequiredError('Post-quantum verification service is unavailable.', 403, {
          pqcRequired: true,
        });
      }
      // Strict no-downgrade: never fall back to plaintext if pqcEnvelope verification fails
      const verified = await this.pqcService.decryptAndVerifyEnvelope(userId, input.pqcEnvelope);
      resolvedContent = verified.plaintext;
      pqcKeyId = verified.keyId;
      pqcCipherMode = verified.mode;
      pqcVerified = true;
    } else if (type === 'text' && this.pqcService?.isPqcRequired()) {
      throw new PqcRequiredError(
        'Post-quantum ML-KEM encryption is required for text evidence submissions. Complete the ML-KEM handshake and retry.',
        403,
        { pqcRequired: true }
      );
    }

    if (type !== 'text') {
      const grant = input.uploadToken
        ? await this.repo.consumeUploadGrant(input.uploadToken, userId, this.now())
        : null;
      if (!grant) {
        throw new ValidationError('Valid, unexpired upload token is required for media evidence.');
      }

      try {
        assertEvidenceTypeMatchesMime(type, grant.mimeType);
      } catch (err) {
        await this.storage.deleteObject(grant.objectKey).catch(() => undefined);
        throw err;
      }

      const head = await this.storage.headObject(grant.objectKey);
      if (!head.exists) {
        throw new ValidationError('Uploaded evidence file is no longer present in object storage.');
      }

      objectKey = grant.objectKey;
      mimeType = grant.mimeType;
      fileSizeBytes = grant.fileSizeBytes;
      sha256Checksum = grant.sha256Checksum;
      originalFilename = grant.originalFilename;
      encryptionKeyId = grant.encryptionKeyId;
    }

    const id = crypto.randomUUID();
    const rec: EvidenceRecord = {
      id,
      userId,
      sessionId: input.sessionId ?? null,
      type,
      title: input.title ? String(input.title).slice(0, 120) : null,
      encryptedContent: resolvedContent ? this.cipher.encrypt(resolvedContent) : null,
      objectKey,
      mimeType,
      fileSizeBytes,
      sha256Checksum,
      originalFilename,
      encryptionKeyId,
      pqcKeyId,
      pqcCipherMode,
      pqcVerified,
      createdAt: new Date(this.now()).toISOString(),
    };

    try {
      await this.repo.create(rec);
    } catch (err) {
      if (objectKey) {
        await this.storage.deleteObject(objectKey).catch(() => undefined);
      }
      throw err;
    }

    await this.outbox.enqueue(
      'evidence-service',
      KAFKA_TOPICS.AUDIT_EVENTS,
      'evidence.stored',
      'evidence',
      id,
      {
        actorId: userId,
        actorRole: 'user',
        action: `evidence.create.${type}`,
        resourceType: 'evidence',
        resourceId: id,
        outcome: 'success',
        pqcVerified,
        pqcCipherMode,
      },
      `evidence:${id}`,
      traceparent
    );

    return {
      id,
      type,
      title: rec.title,
      mimeType: rec.mimeType,
      fileSizeBytes: rec.fileSizeBytes,
      sha256Checksum: rec.sha256Checksum,
      originalFilename: rec.originalFilename,
      hasFile: Boolean(rec.objectKey),
      pqcKeyId: rec.pqcKeyId ?? null,
      cipherMode: rec.pqcCipherMode ?? null,
      pqcVerified: Boolean(rec.pqcVerified),
      createdAt: rec.createdAt,
    };
  }

  public async issueDownloadGrant(userId: string, evidenceId: string): Promise<DownloadGrantResult> {
    const record = await this.repo.findByIdForUser(userId, evidenceId);
    if (!record) {
      throw new NotFoundError('Evidence record not found.');
    }
    if (!record.objectKey) {
      throw new ValidationError('This evidence entry does not have a stored file attachment.');
    }

    const expiresAtMs = this.now() + this.downloadTokenTtlMs;
    const downloadToken = this.cipher.signDownloadToken({
      evidenceId: record.id,
      userId,
      objectKey: record.objectKey,
      exp: expiresAtMs,
      jti: crypto.randomUUID(),
    });
    const mimeType = record.mimeType ?? 'application/octet-stream';
    const originalFilename = sanitizeFilename(record.originalFilename, mimeType);

    return {
      evidenceId: record.id,
      downloadToken,
      downloadUrl: `/api/v1/evidence/${encodeURIComponent(record.id)}/download?token=${encodeURIComponent(downloadToken)}`,
      expiresAt: new Date(expiresAtMs).toISOString(),
      mimeType,
      fileSizeBytes: record.fileSizeBytes ?? 0,
      sha256Checksum: record.sha256Checksum,
      originalFilename,
    };
  }

  public async openAuthorizedDownload(
    evidenceId: string,
    auth: { readonly userId?: string | null; readonly downloadToken?: string | null }
  ): Promise<OpenedEvidenceDownload> {
    let record: EvidenceRecord | null = null;

    if (auth.downloadToken) {
      const verification = this.cipher.verifyDownloadToken(auth.downloadToken, this.now());
      if (verification.status === 'invalid') {
        throw new ForbiddenError('Invalid evidence download token.');
      }
      if (verification.status === 'expired') {
        throw new GoneError('Evidence download link has expired. Request a new download link.');
      }
      const { payload } = verification;
      if (payload.evidenceId !== evidenceId) {
        throw new ForbiddenError('Download token is not valid for this evidence item.');
      }
      if (auth.userId && auth.userId !== payload.userId) {
        throw new ForbiddenError('Download token does not belong to the authenticated user.');
      }
      record = await this.repo.findByIdForUser(payload.userId, evidenceId);
      if (!record || record.objectKey !== payload.objectKey) {
        throw new NotFoundError('Evidence file not found.');
      }
    } else if (auth.userId) {
      record = await this.repo.findByIdForUser(auth.userId, evidenceId);
      if (!record) {
        throw new NotFoundError('Evidence record not found.');
      }
    } else {
      throw new UnauthorizedError('Authentication or valid short-lived download token is required.');
    }

    if (!record.objectKey) {
      throw new ValidationError('This evidence entry does not have a stored file attachment.');
    }

    const stored = await this.storage.getObjectStream(record.objectKey);
    const aadContext = `${record.userId}:${record.objectKey}`;
    const decryptStream = this.cipher.createDecryptStream(aadContext);

    const expectedSha256 = record.sha256Checksum;
    const sha256 = crypto.createHash('sha256');
    const verifyChecksumStream = new Transform({
      transform(chunk: Buffer, _encoding: BufferEncoding, callback: TransformCallback) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        sha256.update(buf);
        callback(null, buf);
      },
      flush(callback: TransformCallback) {
        if (expectedSha256) {
          const actual = sha256.digest('hex');
          if (actual !== expectedSha256) {
            callback(new Error('Evidence integrity check failed: SHA-256 checksum mismatch.'));
            return;
          }
        }
        callback();
      },
    });

    stored.stream.on('error', (err) => decryptStream.destroy(err));
    decryptStream.on('error', (err) => verifyChecksumStream.destroy(err));
    stored.stream.pipe(decryptStream).pipe(verifyChecksumStream);

    const mimeType = record.mimeType ?? 'application/octet-stream';
    return {
      evidenceId: record.id,
      stream: verifyChecksumStream,
      mimeType,
      fileSizeBytes: record.fileSizeBytes,
      sha256Checksum: record.sha256Checksum,
      filename: sanitizeFilename(record.originalFilename, mimeType),
    };
  }

  public async deleteEvidence(userId: string, evidenceId: string) {
    const deleted = await this.repo.deleteForUser(userId, evidenceId);
    if (!deleted) {
      throw new NotFoundError('Evidence record not found.');
    }
    if (deleted.objectKey) {
      await this.storage.deleteObject(deleted.objectKey);
    }
  }

  public async cleanupExpiredUploadGrants(limit = 100): Promise<ExpiredGrantCleanupResult> {
    const expired = await this.repo.deleteExpiredUploadGrants(this.now(), limit);
    let deletedObjects = 0;
    let failedObjectDeletions = 0;

    for (const grant of expired) {
      try {
        await this.storage.deleteObject(grant.objectKey);
        deletedObjects += 1;
      } catch {
        failedObjectDeletions += 1;
      }
    }

    return {
      cleanedGrants: expired.length,
      deletedObjects,
      failedObjectDeletions,
    };
  }
}

export interface UploadGrantCleanupStats {
  readonly cleanedGrantsTotal: number;
  readonly deletedObjectsTotal: number;
  readonly failedObjectDeletionsTotal: number;
  readonly lastRunAt: string | null;
}

export class UploadGrantCleanupWorker {
  private timer: NodeJS.Timeout | null = null;
  private inflight: Promise<ExpiredGrantCleanupResult> | null = null;
  private cleanedGrantsTotal = 0;
  private deletedObjectsTotal = 0;
  private failedObjectDeletionsTotal = 0;
  private lastRunAt: string | null = null;

  constructor(
    private readonly service: EvidenceApplicationService,
    private readonly intervalMs: number = 60_000,
    private readonly batchLimit: number = 100,
    private readonly logger?: {
      info: (msg: string, fields?: Record<string, unknown>) => void;
      warn: (msg: string, fields?: Record<string, unknown>) => void;
    }
  ) {}

  public start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.runOnce().catch((err) => {
        this.logger?.warn('Expired upload grant cleanup failed', {
          error: err instanceof Error ? err.message : String(err),
        });
      });
    }, this.intervalMs);
    this.timer.unref?.();
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public async runOnce(): Promise<ExpiredGrantCleanupResult> {
    if (this.inflight) return this.inflight;
    const run = this.service.cleanupExpiredUploadGrants(this.batchLimit).then((res) => {
      this.cleanedGrantsTotal += res.cleanedGrants;
      this.deletedObjectsTotal += res.deletedObjects;
      this.failedObjectDeletionsTotal += res.failedObjectDeletions;
      this.lastRunAt = new Date().toISOString();
      return res;
    });
    this.inflight = run.finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  public getStats(): UploadGrantCleanupStats {
    return {
      cleanedGrantsTotal: this.cleanedGrantsTotal,
      deletedObjectsTotal: this.deletedObjectsTotal,
      failedObjectDeletionsTotal: this.failedObjectDeletionsTotal,
      lastRunAt: this.lastRunAt,
    };
  }
}
