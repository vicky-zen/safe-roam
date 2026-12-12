import type { SqlExecutor } from '@saferoam/contracts';
import type {
  EncryptedBlob,
  EvidenceRecord,
  EvidenceRepository,
  UploadGrant,
} from '../domain/models.js';

interface EvidenceRow {
  id: string;
  user_id: string;
  session_id: string | null;
  type: 'text' | 'photo' | 'audio';
  title: string | null;
  encrypted_content: EncryptedBlob | string | null;
  object_key: string | null;
  created_at: string;
}

function mapRow(r: EvidenceRow): EvidenceRecord {
  return {
    id: r.id,
    userId: r.user_id,
    sessionId: r.session_id,
    type: r.type,
    title: r.title,
    encryptedContent:
      typeof r.encrypted_content === 'string'
        ? (JSON.parse(r.encrypted_content) as EncryptedBlob)
        : r.encrypted_content,
    objectKey: r.object_key,
    createdAt: r.created_at,
  };
}

export class PostgresEvidenceRepository implements EvidenceRepository {
  constructor(private readonly db: SqlExecutor) {}

  public async listByUser(userId: string): Promise<EvidenceRecord[]> {
    const res = await this.db.query<EvidenceRow>(
      `SELECT * FROM evidence_records WHERE user_id = $1 ORDER BY created_at DESC`,
      [userId]
    );
    return res.rows.map(mapRow);
  }

  public async create(rec: EvidenceRecord): Promise<EvidenceRecord> {
    await this.db.query(
      `INSERT INTO evidence_records (id, user_id, session_id, type, title, encrypted_content, object_key, created_at)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)`,
      [
        rec.id,
        rec.userId,
        rec.sessionId,
        rec.type,
        rec.title,
        rec.encryptedContent ? JSON.stringify(rec.encryptedContent) : null,
        rec.objectKey,
        rec.createdAt,
      ]
    );
    return rec;
  }

  public async deleteForUser(userId: string, evidenceId: string): Promise<boolean> {
    const res = await this.db.query(
      `DELETE FROM evidence_records WHERE id = $1 AND user_id = $2`,
      [evidenceId, userId]
    );
    return res.rowCount > 0;
  }

  public async createUploadGrant(grant: UploadGrant): Promise<void> {
    await this.db.query(
      `INSERT INTO evidence_upload_grants (upload_token, user_id, object_key, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [grant.uploadToken, grant.userId, grant.objectKey, new Date(grant.expiresAt).toISOString()]
    );
  }

  public async consumeUploadGrant(uploadToken: string, userId: string): Promise<UploadGrant | null> {
    const res = await this.db.query<{
      upload_token: string;
      user_id: string;
      object_key: string;
      expires_at: string;
    }>(
      `DELETE FROM evidence_upload_grants
       WHERE upload_token = $1 AND user_id = $2 AND expires_at > NOW()
       RETURNING upload_token, user_id, object_key, expires_at`,
      [uploadToken, userId]
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      uploadToken: row.upload_token,
      userId: row.user_id,
      objectKey: row.object_key,
      expiresAt: Date.parse(row.expires_at),
    };
  }
}

export class InMemoryEvidenceRepository implements EvidenceRepository {
  private readonly records: EvidenceRecord[] = [];
  private readonly grants = new Map<string, UploadGrant>();

  public async listByUser(userId: string): Promise<EvidenceRecord[]> {
    return this.records.filter((r) => r.userId === userId);
  }

  public async create(record: EvidenceRecord): Promise<EvidenceRecord> {
    this.records.unshift(record);
    return record;
  }

  public async deleteForUser(userId: string, evidenceId: string): Promise<boolean> {
    const idx = this.records.findIndex((r) => r.id === evidenceId && r.userId === userId);
    if (idx === -1) return false;
    this.records.splice(idx, 1);
    return true;
  }

  public async createUploadGrant(grant: UploadGrant): Promise<void> {
    this.grants.set(grant.uploadToken, grant);
  }

  public async consumeUploadGrant(uploadToken: string, userId: string): Promise<UploadGrant | null> {
    const grant = this.grants.get(uploadToken);
    if (!grant || grant.userId !== userId || grant.expiresAt < Date.now()) {
      return null;
    }
    this.grants.delete(uploadToken);
    return grant;
  }
}
