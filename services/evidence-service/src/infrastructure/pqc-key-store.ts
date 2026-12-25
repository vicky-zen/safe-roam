import type { SqlExecutor } from '@saferoam/contracts';
import {
  generatePqcGenerationId,
  type PqcCipherMode,
  type PqcKemAlgorithm,
  type PqcKeyStatus,
  type PqcKeyStore,
  type PqcPendingKeyRecord,
  type PqcRotationState,
  type PqcSessionKeyRecord,
  type PqcWrappedSecret,
} from '../domain/pqc.js';

interface GenerationRow {
  generation_id: string;
  rotated_at: string;
  rotated_by: string;
  reason: string | null;
}

interface PendingKeyRow {
  key_id: string;
  generation_id: string;
  mode: PqcCipherMode;
  algorithm: PqcKemAlgorithm;
  owner_user_id: string | null;
  public_key_base64: string;
  encrypted_secret_key: PqcWrappedSecret | string;
  fingerprint: string;
  status: PqcKeyStatus;
  created_at: string;
  expires_at: string;
  consumed_at: string | null;
}

interface SessionKeyRow {
  key_id: string;
  generation_id: string;
  mode: PqcCipherMode;
  algorithm: PqcKemAlgorithm;
  owner_user_id: string | null;
  encrypted_session_key: PqcWrappedSecret | string;
  fingerprint: string;
  established_at: string;
  expires_at: string;
  revoked_at: string | null;
  revocation_reason: string | null;
}

function parseWrapped(raw: PqcWrappedSecret | string): PqcWrappedSecret {
  return typeof raw === 'string' ? (JSON.parse(raw) as PqcWrappedSecret) : raw;
}

function mapPendingRow(row: PendingKeyRow): PqcPendingKeyRecord {
  return {
    keyId: row.key_id,
    generationId: row.generation_id,
    mode: row.mode,
    algorithm: row.algorithm,
    ownerUserId: row.owner_user_id,
    publicKeyBase64: row.public_key_base64,
    encryptedSecretKey: parseWrapped(row.encrypted_secret_key),
    fingerprint: row.fingerprint,
    status: row.status,
    createdAt: row.created_at,
    expiresAt: Date.parse(row.expires_at),
    consumedAt: row.consumed_at,
  };
}

function mapSessionRow(row: SessionKeyRow): PqcSessionKeyRecord {
  return {
    keyId: row.key_id,
    generationId: row.generation_id,
    mode: row.mode,
    algorithm: row.algorithm,
    ownerUserId: row.owner_user_id,
    encryptedSessionKey: parseWrapped(row.encrypted_session_key),
    fingerprint: row.fingerprint,
    establishedAt: row.established_at,
    expiresAt: Date.parse(row.expires_at),
    revokedAt: row.revoked_at,
    revocationReason: row.revocation_reason,
  };
}

export class PostgresPqcKeyStore implements PqcKeyStore {
  constructor(private readonly db: SqlExecutor) {}

  public async getActiveGeneration(): Promise<PqcRotationState> {
    const res = await this.db.query<GenerationRow>(
      `SELECT generation_id, rotated_at, rotated_by, reason
       FROM pqc_key_generations
       WHERE is_active = TRUE
       ORDER BY rotated_at DESC
       LIMIT 1`
    );
    const row = res.rows[0];
    if (row) {
      return {
        generationId: row.generation_id,
        rotatedAt: row.rotated_at,
        rotatedBy: row.rotated_by,
        reason: row.reason,
      };
    }

    const generationId = generatePqcGenerationId();
    const rotatedAt = new Date().toISOString();
    await this.db.query(
      `INSERT INTO pqc_key_generations (generation_id, is_active, rotated_at, rotated_by, reason)
       VALUES ($1, TRUE, $2::timestamptz, 'system', 'initial')
       ON CONFLICT (generation_id) DO NOTHING`,
      [generationId, rotatedAt]
    );
    return { generationId, rotatedAt, rotatedBy: 'system', reason: 'initial' };
  }

  public async rotateGeneration(input: {
    readonly rotatedBy: string;
    readonly reason?: string | null;
    readonly revokeActiveSessions: boolean;
    readonly nowMs: number;
  }) {
    const rotatedAt = new Date(input.nowMs).toISOString();
    const generationId = generatePqcGenerationId();
    const reason = input.reason ?? 'scheduled_rotation';

    return this.db.withTransaction(async (tx) => {
      await tx.query(`UPDATE pqc_key_generations SET is_active = FALSE WHERE is_active = TRUE`);
      await tx.query(
        `INSERT INTO pqc_key_generations (generation_id, is_active, rotated_at, rotated_by, reason)
         VALUES ($1, TRUE, $2::timestamptz, $3, $4)`,
        [generationId, rotatedAt, input.rotatedBy, reason]
      );

      // Clear pending private keys from previous generations immediately (forward secrecy)
      const pendingRes = await tx.query(
        `UPDATE pqc_kem_keys
         SET status = 'rotated', encrypted_secret_key = NULL
         WHERE status = 'pending' AND generation_id <> $1`,
        [generationId]
      );

      let revokedSessionKeys = 0;
      if (input.revokeActiveSessions) {
        const sessionRes = await tx.query(
          `UPDATE pqc_session_keys
           SET revoked_at = $1::timestamptz, revocation_reason = $2
           WHERE revoked_at IS NULL AND expires_at > $1::timestamptz AND generation_id <> $3`,
          [rotatedAt, reason, generationId]
        );
        revokedSessionKeys = sessionRes.rowCount;
      }

      return {
        generation: { generationId, rotatedAt, rotatedBy: input.rotatedBy, reason },
        revokedPendingKeys: pendingRes.rowCount,
        revokedSessionKeys,
      };
    });
  }

  public async savePendingKey(record: PqcPendingKeyRecord): Promise<void> {
    await this.db.query(
      `INSERT INTO pqc_kem_keys (
         key_id, generation_id, mode, algorithm, owner_user_id,
         public_key_base64, encrypted_secret_key, fingerprint, status,
         created_at, expires_at, consumed_at
       )
       VALUES ($1, $2, $3, $4, $5::uuid, $6, $7::jsonb, $8, $9, $10::timestamptz, $11::timestamptz, $12::timestamptz)`,
      [
        record.keyId,
        record.generationId,
        record.mode,
        record.algorithm,
        record.ownerUserId,
        record.publicKeyBase64,
        JSON.stringify(record.encryptedSecretKey),
        record.fingerprint,
        record.status,
        record.createdAt,
        new Date(record.expiresAt).toISOString(),
        record.consumedAt,
      ]
    );
  }

  public async findPendingKey(keyId: string): Promise<PqcPendingKeyRecord | null> {
    const res = await this.db.query<PendingKeyRow>(
      `SELECT key_id, generation_id, mode, algorithm, owner_user_id, public_key_base64,
              encrypted_secret_key, fingerprint, status, created_at, expires_at, consumed_at
       FROM pqc_kem_keys
       WHERE key_id = $1 AND encrypted_secret_key IS NOT NULL
       LIMIT 1`,
      [keyId]
    );
    return res.rows[0] ? mapPendingRow(res.rows[0]) : null;
  }

  public async consumePendingKey(
    keyId: string,
    ownerUserId: string | null,
    nowMs: number
  ): Promise<PqcPendingKeyRecord | null> {
    const nowIso = new Date(nowMs).toISOString();
    // Atomic single-use consumption: binds owner strictly and wipes encrypted_secret_key in DB
    const res = await this.db.query<PendingKeyRow>(
      `WITH target AS (
         SELECT key_id, generation_id, mode, algorithm, owner_user_id, public_key_base64,
                encrypted_secret_key, fingerprint, status, created_at, expires_at
         FROM pqc_kem_keys
         WHERE key_id = $1
           AND status = 'pending'
           AND encrypted_secret_key IS NOT NULL
           AND expires_at > $2::timestamptz
           AND owner_user_id IS NOT DISTINCT FROM $3::uuid
         FOR UPDATE
       ),
       wiped AS (
         UPDATE pqc_kem_keys k
         SET status = 'consumed', encrypted_secret_key = NULL, consumed_at = $2::timestamptz
         FROM target t
         WHERE k.key_id = t.key_id
       )
       SELECT key_id, generation_id, mode, algorithm, owner_user_id, public_key_base64,
              encrypted_secret_key, fingerprint, 'consumed' AS status, created_at, expires_at,
              $2::timestamptz AS consumed_at
       FROM target`,
      [keyId, nowIso, ownerUserId]
    );
    return res.rows[0] ? mapPendingRow(res.rows[0]) : null;
  }

  public async saveSessionKey(record: PqcSessionKeyRecord): Promise<void> {
    await this.db.query(
      `INSERT INTO pqc_session_keys (
         key_id, generation_id, mode, algorithm, owner_user_id,
         encrypted_session_key, fingerprint, established_at, expires_at,
         revoked_at, revocation_reason
       )
       VALUES ($1, $2, $3, $4, $5::uuid, $6::jsonb, $7, $8::timestamptz, $9::timestamptz, $10::timestamptz, $11)`,
      [
        record.keyId,
        record.generationId,
        record.mode,
        record.algorithm,
        record.ownerUserId,
        JSON.stringify(record.encryptedSessionKey),
        record.fingerprint,
        record.establishedAt,
        new Date(record.expiresAt).toISOString(),
        record.revokedAt,
        record.revocationReason,
      ]
    );
  }

  public async findSessionKey(keyId: string): Promise<PqcSessionKeyRecord | null> {
    const res = await this.db.query<SessionKeyRow>(
      `SELECT key_id, generation_id, mode, algorithm, owner_user_id, encrypted_session_key,
              fingerprint, established_at, expires_at, revoked_at, revocation_reason
       FROM pqc_session_keys
       WHERE key_id = $1
       LIMIT 1`,
      [keyId]
    );
    return res.rows[0] ? mapSessionRow(res.rows[0]) : null;
  }

  public async revokeUserSessionKeys(userId: string, reason: string, nowMs: number): Promise<number> {
    const res = await this.db.query(
      `UPDATE pqc_session_keys
       SET revoked_at = $2::timestamptz, revocation_reason = $3
       WHERE owner_user_id = $1::uuid AND revoked_at IS NULL AND expires_at > $2::timestamptz`,
      [userId, new Date(nowMs).toISOString(), reason]
    );
    return res.rowCount;
  }

  public async cleanupExpired(nowMs: number, limit = 500) {
    const capped = Math.max(1, Math.min(limit, 5000));
    const nowIso = new Date(nowMs).toISOString();
    const pendingDel = await this.db.query(
      `DELETE FROM pqc_kem_keys
       WHERE key_id IN (
         SELECT key_id FROM pqc_kem_keys
         WHERE expires_at <= $1::timestamptz OR status IN ('consumed', 'rotated', 'revoked', 'expired')
         LIMIT $2
       )`,
      [nowIso, capped]
    );
    const sessionDel = await this.db.query(
      `DELETE FROM pqc_session_keys
       WHERE key_id IN (
         SELECT key_id FROM pqc_session_keys
         WHERE expires_at <= $1::timestamptz OR revoked_at IS NOT NULL
         LIMIT $2
       )`,
      [nowIso, capped]
    );
    return {
      expiredPendingDeleted: pendingDel.rowCount,
      expiredSessionsDeleted: sessionDel.rowCount,
    };
  }

  public async countActive() {
    const pendingRes = await this.db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM pqc_kem_keys WHERE status = 'pending' AND expires_at > NOW()`
    );
    const sessionRes = await this.db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM pqc_session_keys WHERE revoked_at IS NULL AND expires_at > NOW()`
    );
    return {
      pendingKeys: Number(pendingRes.rows[0]?.cnt ?? 0),
      activeSessions: Number(sessionRes.rows[0]?.cnt ?? 0),
    };
  }
}

export class InMemoryPqcKeyStore implements PqcKeyStore {
  private generation: PqcRotationState = {
    generationId: generatePqcGenerationId(),
    rotatedAt: new Date().toISOString(),
    rotatedBy: 'system',
    reason: 'initial',
  };
  private readonly pendingKeys = new Map<string, PqcPendingKeyRecord>();
  private readonly sessionKeys = new Map<string, PqcSessionKeyRecord>();

  public async getActiveGeneration(): Promise<PqcRotationState> {
    return { ...this.generation };
  }

  public async rotateGeneration(input: {
    readonly rotatedBy: string;
    readonly reason?: string | null;
    readonly revokeActiveSessions: boolean;
    readonly nowMs: number;
  }) {
    const rotatedAt = new Date(input.nowMs).toISOString();
    const generationId = generatePqcGenerationId();
    const reason = input.reason ?? 'scheduled_rotation';
    this.generation = { generationId, rotatedAt, rotatedBy: input.rotatedBy, reason };

    let revokedPendingKeys = 0;
    for (const [keyId, rec] of this.pendingKeys.entries()) {
      if (rec.status === 'pending' && rec.generationId !== generationId) {
        this.pendingKeys.delete(keyId);
        revokedPendingKeys += 1;
      }
    }

    let revokedSessionKeys = 0;
    if (input.revokeActiveSessions) {
      for (const [keyId, rec] of this.sessionKeys.entries()) {
        if (!rec.revokedAt && rec.expiresAt > input.nowMs && rec.generationId !== generationId) {
          this.sessionKeys.set(keyId, {
            ...rec,
            revokedAt: rotatedAt,
            revocationReason: reason,
          });
          revokedSessionKeys += 1;
        }
      }
    }

    return {
      generation: { ...this.generation },
      revokedPendingKeys,
      revokedSessionKeys,
    };
  }

  public async savePendingKey(record: PqcPendingKeyRecord): Promise<void> {
    this.pendingKeys.set(record.keyId, {
      ...record,
      encryptedSecretKey: { ...record.encryptedSecretKey },
    });
  }

  public async findPendingKey(keyId: string): Promise<PqcPendingKeyRecord | null> {
    const rec = this.pendingKeys.get(keyId);
    if (!rec || rec.status !== 'pending') return null;
    return { ...rec, encryptedSecretKey: { ...rec.encryptedSecretKey } };
  }

  public async consumePendingKey(
    keyId: string,
    ownerUserId: string | null,
    nowMs: number
  ): Promise<PqcPendingKeyRecord | null> {
    const rec = this.pendingKeys.get(keyId);
    if (!rec || rec.status !== 'pending' || rec.expiresAt <= nowMs) {
      return null;
    }
    if (rec.ownerUserId !== ownerUserId) {
      return null;
    }
    this.pendingKeys.delete(keyId);
    return {
      ...rec,
      status: 'consumed',
      consumedAt: new Date(nowMs).toISOString(),
      encryptedSecretKey: { ...rec.encryptedSecretKey },
    };
  }

  public async saveSessionKey(record: PqcSessionKeyRecord): Promise<void> {
    this.sessionKeys.set(record.keyId, {
      ...record,
      encryptedSessionKey: { ...record.encryptedSessionKey },
    });
  }

  public async findSessionKey(keyId: string): Promise<PqcSessionKeyRecord | null> {
    const rec = this.sessionKeys.get(keyId);
    return rec ? { ...rec, encryptedSessionKey: { ...rec.encryptedSessionKey } } : null;
  }

  public async revokeUserSessionKeys(userId: string, reason: string, nowMs: number): Promise<number> {
    const revokedAt = new Date(nowMs).toISOString();
    let count = 0;
    for (const [keyId, rec] of this.sessionKeys.entries()) {
      if (rec.ownerUserId === userId && !rec.revokedAt && rec.expiresAt > nowMs) {
        this.sessionKeys.set(keyId, {
          ...rec,
          revokedAt,
          revocationReason: reason,
        });
        count += 1;
      }
    }
    return count;
  }

  public async cleanupExpired(nowMs: number, limit = 500) {
    let expiredPendingDeleted = 0;
    for (const [keyId, rec] of this.pendingKeys.entries()) {
      if (expiredPendingDeleted >= limit) break;
      if (rec.expiresAt <= nowMs || rec.status !== 'pending') {
        this.pendingKeys.delete(keyId);
        expiredPendingDeleted += 1;
      }
    }

    let expiredSessionsDeleted = 0;
    for (const [keyId, rec] of this.sessionKeys.entries()) {
      if (expiredSessionsDeleted >= limit) break;
      if (rec.expiresAt <= nowMs || rec.revokedAt !== null) {
        this.sessionKeys.delete(keyId);
        expiredSessionsDeleted += 1;
      }
    }

    return { expiredPendingDeleted, expiredSessionsDeleted };
  }

  public async countActive() {
    const now = Date.now();
    let pendingKeys = 0;
    for (const rec of this.pendingKeys.values()) {
      if (rec.status === 'pending' && rec.expiresAt > now) pendingKeys += 1;
    }
    let activeSessions = 0;
    for (const rec of this.sessionKeys.values()) {
      if (!rec.revokedAt && rec.expiresAt > now) activeSessions += 1;
    }
    return { pendingKeys, activeSessions };
  }
}
