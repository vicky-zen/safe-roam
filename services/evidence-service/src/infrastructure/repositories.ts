import { decodeCursor, type SqlExecutor } from '@saferoam/contracts';
import type {
  EncryptedBlob,
  EvidenceRecord,
  EvidenceRepository,
  ListEvidenceOptions,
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
  mime_type: string | null;
  file_size_bytes: string | number | null;
  sha256_checksum: string | null;
  original_filename: string | null;
  encryption_key_id: string | null;
  pqc_key_id?: string | null;
  pqc_cipher_mode?: string | null;
  pqc_verified?: boolean | null;
  created_at: string;
}

interface UploadGrantRow {
  upload_token: string;
  user_id: string;
  object_key: string;
  mime_type: string | null;
  file_size_bytes: string | number | null;
  sha256_checksum: string | null;
  original_filename: string | null;
  encryption_key_id: string | null;
  expires_at: string;
}

function mapEvidenceRow(r: EvidenceRow): EvidenceRecord {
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
    mimeType: r.mime_type ?? null,
    fileSizeBytes:
      r.file_size_bytes !== null && r.file_size_bytes !== undefined ? Number(r.file_size_bytes) : null,
    sha256Checksum: r.sha256_checksum ?? null,
    originalFilename: r.original_filename ?? null,
    encryptionKeyId: r.encryption_key_id ?? null,
    pqcKeyId: r.pqc_key_id ?? null,
    pqcCipherMode: r.pqc_cipher_mode ?? null,
    pqcVerified: Boolean(r.pqc_verified),
    createdAt: r.created_at,
  };
}

function mapUploadGrantRow(row: UploadGrantRow): UploadGrant {
  return {
    uploadToken: row.upload_token,
    userId: row.user_id,
    objectKey: row.object_key,
    mimeType: row.mime_type ?? 'application/octet-stream',
    fileSizeBytes: Number(row.file_size_bytes ?? 0),
    sha256Checksum: row.sha256_checksum ?? '',
    originalFilename: row.original_filename ?? null,
    encryptionKeyId: row.encryption_key_id ?? 'v1',
    expiresAt: Date.parse(row.expires_at),
  };
}

export class PostgresEvidenceRepository implements EvidenceRepository {
  constructor(private readonly db: SqlExecutor) {}

  public async listByUser(userId: string, options?: ListEvidenceOptions): Promise<EvidenceRecord[]> {
    const limit = Math.min(Math.max(Math.trunc(options?.limit ?? 25) || 25, 1), 100);
    const params: unknown[] = [userId];
    let cursorSql = '';
    if (options?.cursor) {
      const cur = decodeCursor(options.cursor);
      params.push(cur.ts, cur.id);
      cursorSql = `AND (created_at, id) < ($2::timestamptz, $3::uuid)`;
    }
    params.push(limit + 1);
    const res = await this.db.query<EvidenceRow>(
      `SELECT * FROM evidence_records WHERE user_id = $1 ${cursorSql} ORDER BY created_at DESC, id DESC LIMIT $${params.length}`,
      params
    );
    return res.rows.map(mapEvidenceRow);
  }

  public async countByUser(userId: string): Promise<number> {
    const res = await this.db.query<{ total: string | number }>(
      `SELECT COUNT(*)::int AS total FROM evidence_records WHERE user_id = $1`,
      [userId]
    );
    return Number(res.rows[0]?.total ?? 0);
  }

  public async findById(evidenceId: string): Promise<EvidenceRecord | null> {
    const res = await this.db.query<EvidenceRow>(
      `SELECT * FROM evidence_records WHERE id = $1`,
      [evidenceId]
    );
    return res.rows[0] ? mapEvidenceRow(res.rows[0]) : null;
  }

  public async findByIdForUser(userId: string, evidenceId: string): Promise<EvidenceRecord | null> {
    const res = await this.db.query<EvidenceRow>(
      `SELECT * FROM evidence_records WHERE id = $1 AND user_id = $2`,
      [evidenceId, userId]
    );
    return res.rows[0] ? mapEvidenceRow(res.rows[0]) : null;
  }

  public async create(rec: EvidenceRecord): Promise<EvidenceRecord> {
    await this.db.query(
      `INSERT INTO evidence_records (
         id, user_id, session_id, type, title, encrypted_content, object_key,
         mime_type, file_size_bytes, sha256_checksum, original_filename, encryption_key_id,
         pqc_key_id, pqc_cipher_mode, pqc_verified, created_at
       )
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
      [
        rec.id,
        rec.userId,
        rec.sessionId,
        rec.type,
        rec.title,
        rec.encryptedContent ? JSON.stringify(rec.encryptedContent) : null,
        rec.objectKey,
        rec.mimeType,
        rec.fileSizeBytes,
        rec.sha256Checksum,
        rec.originalFilename,
        rec.encryptionKeyId,
        rec.pqcKeyId ?? null,
        rec.pqcCipherMode ?? null,
        Boolean(rec.pqcVerified),
        rec.createdAt,
      ]
    );
    return rec;
  }

  public async deleteForUser(userId: string, evidenceId: string): Promise<EvidenceRecord | null> {
    const res = await this.db.query<EvidenceRow>(
      `DELETE FROM evidence_records WHERE id = $1 AND user_id = $2 RETURNING *`,
      [evidenceId, userId]
    );
    return res.rows[0] ? mapEvidenceRow(res.rows[0]) : null;
  }

  public async createUploadGrant(grant: UploadGrant): Promise<void> {
    await this.db.query(
      `INSERT INTO evidence_upload_grants (
         upload_token, user_id, object_key, mime_type, file_size_bytes,
         sha256_checksum, original_filename, encryption_key_id, expires_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        grant.uploadToken,
        grant.userId,
        grant.objectKey,
        grant.mimeType,
        grant.fileSizeBytes,
        grant.sha256Checksum,
        grant.originalFilename,
        grant.encryptionKeyId,
        new Date(grant.expiresAt).toISOString(),
      ]
    );
  }

  public async consumeUploadGrant(
    uploadToken: string,
    userId: string,
    nowMs: number = Date.now()
  ): Promise<UploadGrant | null> {
    const res = await this.db.query<UploadGrantRow>(
      `DELETE FROM evidence_upload_grants
       WHERE upload_token = $1 AND user_id = $2 AND expires_at > $3::timestamptz
       RETURNING upload_token, user_id, object_key, mime_type, file_size_bytes,
                 sha256_checksum, original_filename, encryption_key_id, expires_at`,
      [uploadToken, userId, new Date(nowMs).toISOString()]
    );
    const row = res.rows[0];
    return row ? mapUploadGrantRow(row) : null;
  }

  public async deleteExpiredUploadGrants(nowMs: number, limit = 100): Promise<UploadGrant[]> {
    const res = await this.db.query<UploadGrantRow>(
      `DELETE FROM evidence_upload_grants
       WHERE upload_token IN (
         SELECT upload_token
         FROM evidence_upload_grants
         WHERE expires_at <= $1::timestamptz
         ORDER BY expires_at ASC
         LIMIT $2
       )
       RETURNING upload_token, user_id, object_key, mime_type, file_size_bytes,
                 sha256_checksum, original_filename, encryption_key_id, expires_at`,
      [new Date(nowMs).toISOString(), Math.max(1, Math.min(limit, 500))]
    );
    return res.rows.map(mapUploadGrantRow);
  }
}

export class InMemoryEvidenceRepository implements EvidenceRepository {
  private readonly records: EvidenceRecord[] = [];
  private readonly grants = new Map<string, UploadGrant>();

  public async listByUser(userId: string, options?: ListEvidenceOptions): Promise<EvidenceRecord[]> {
    const sorted = this.records
      .filter((r) => r.userId === userId)
      .sort((a, b) => {
        const diff = Date.parse(b.createdAt) - Date.parse(a.createdAt);
        return diff !== 0 ? diff : b.id.localeCompare(a.id);
      });
    const limit = Math.min(Math.max(Math.trunc(options?.limit ?? 25) || 25, 1), 100);
    const cur = options?.cursor ? decodeCursor(options.cursor) : null;
    const curEpoch = cur ? Date.parse(cur.ts) : null;
    const filtered = cur
      ? sorted.filter((r) => {
          const ts = Date.parse(r.createdAt);
          if (ts < curEpoch!) return true;
          if (ts > curEpoch!) return false;
          return r.id.localeCompare(cur.id) < 0;
        })
      : sorted;
    return filtered.slice(0, limit + 1).map((r) => ({ ...r }));
  }

  public async countByUser(userId: string): Promise<number> {
    let total = 0;
    for (const r of this.records) {
      if (r.userId === userId) total += 1;
    }
    return total;
  }

  public async findById(evidenceId: string): Promise<EvidenceRecord | null> {
    const found = this.records.find((r) => r.id === evidenceId);
    return found ? { ...found } : null;
  }

  public async findByIdForUser(userId: string, evidenceId: string): Promise<EvidenceRecord | null> {
    const found = this.records.find((r) => r.id === evidenceId && r.userId === userId);
    return found ? { ...found } : null;
  }

  public async create(record: EvidenceRecord): Promise<EvidenceRecord> {
    this.records.unshift({ ...record });
    return record;
  }

  public async deleteForUser(userId: string, evidenceId: string): Promise<EvidenceRecord | null> {
    const idx = this.records.findIndex((r) => r.id === evidenceId && r.userId === userId);
    if (idx === -1) return null;
    const [removed] = this.records.splice(idx, 1);
    return removed ?? null;
  }

  public async createUploadGrant(grant: UploadGrant): Promise<void> {
    this.grants.set(grant.uploadToken, { ...grant });
  }

  public async consumeUploadGrant(
    uploadToken: string,
    userId: string,
    nowMs: number = Date.now()
  ): Promise<UploadGrant | null> {
    const grant = this.grants.get(uploadToken);
    if (!grant || grant.userId !== userId || grant.expiresAt <= nowMs) {
      return null;
    }
    this.grants.delete(uploadToken);
    return { ...grant };
  }

  public async deleteExpiredUploadGrants(nowMs: number, limit = 100): Promise<UploadGrant[]> {
    const expired: UploadGrant[] = [];
    for (const [token, grant] of this.grants.entries()) {
      if (grant.expiresAt <= nowMs) {
        this.grants.delete(token);
        expired.push({ ...grant });
        if (expired.length >= limit) break;
      }
    }
    return expired;
  }
}
