import crypto from 'node:crypto';
import {
  KAFKA_TOPICS,
  NotFoundError,
  validateUploadMetadata,
  ValidationError,
  type OutboxStore,
} from '@saferoam/contracts';
import { VaultCipher, type EvidenceRecord, type EvidenceRepository } from '../domain/models.js';

export class EvidenceApplicationService {
  constructor(
    private readonly repo: EvidenceRepository,
    private readonly outbox: OutboxStore,
    private readonly cipher: VaultCipher
  ) {}

  public async listUserEvidence(userId: string) {
    const owned = await this.repo.listByUser(userId);
    return owned.map((r) => ({
      id: r.id,
      type: r.type,
      title: r.title,
      content: r.encryptedContent ? this.cipher.decrypt(r.encryptedContent) : null,
      createdAt: r.createdAt,
    }));
  }

  public async issueUploadGrant(userId: string, fileSizeBytes: number, mimeType: string) {
    const validated = validateUploadMetadata(mimeType, fileSizeBytes);
    const uploadToken = crypto.randomBytes(24).toString('hex');
    const expiresAt = Date.now() + 10 * 60_000;
    const objectKey = `vault/${userId}/${crypto.randomUUID()}.enc`;
    await this.repo.createUploadGrant({ uploadToken, userId, objectKey, expiresAt });
    return {
      uploadToken,
      expiresAt: new Date(expiresAt).toISOString(),
      fileSizeBytes: validated.fileSizeBytes,
      mimeType: validated.mimeType,
    };
  }

  public async storeEvidence(
    userId: string,
    input: {
      type?: 'text' | 'photo' | 'audio';
      title?: string | null;
      content?: string | null;
      sessionId?: string | null;
      uploadToken?: string;
    },
    traceparent?: string
  ) {
    const type = input.type === 'photo' || input.type === 'audio' ? input.type : 'text';
    let objectKey: string | null = null;

    if (type !== 'text') {
      const grant = input.uploadToken
        ? await this.repo.consumeUploadGrant(input.uploadToken, userId)
        : null;
      if (!grant) {
        throw new ValidationError('Valid, unexpired upload token is required for media evidence.');
      }
      objectKey = grant.objectKey;
    }

    const id = crypto.randomUUID();
    const rec: EvidenceRecord = {
      id,
      userId,
      sessionId: input.sessionId ?? null,
      type,
      title: input.title ? String(input.title).slice(0, 120) : null,
      encryptedContent: input.content ? this.cipher.encrypt(String(input.content)) : null,
      objectKey,
      createdAt: new Date().toISOString(),
    };
    await this.repo.create(rec);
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
      },
      `evidence:${id}`,
      traceparent
    );
    return { id, type, title: rec.title, createdAt: rec.createdAt };
  }

  public async deleteEvidence(userId: string, evidenceId: string) {
    const deleted = await this.repo.deleteForUser(userId, evidenceId);
    if (!deleted) throw new NotFoundError('Evidence record not found.');
  }
}
