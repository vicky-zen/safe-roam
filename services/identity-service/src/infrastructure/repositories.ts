import type { SqlExecutor } from '@saferoam/contracts';
import {
  MfaSecretCipher,
  type IdentityRepository,
  type IdentityUser,
  type PasswordResetRecord,
  type TrustedContact,
} from '../domain/models.js';

interface UserRow {
  id: string;
  name: string;
  email: string;
  phone: string;
  role?: 'user' | 'admin';
  salt: string;
  password_hash: string;
  duress_salt?: string | null;
  duress_hash: string | null;
  mfa_enabled?: boolean;
  mfa_secret?: string | null;
  mfa_recovery_hashes?: string[] | string | null;
  fcm_token: string | null;
  created_at: string;
  updated_at: string;
}

interface ContactRow {
  id: string;
  user_id: string;
  contact_name: string;
  contact_phone: string | null;
  contact_email: string | null;
  priority_level: number;
  is_active: boolean;
  created_at: string;
}

function parseRecoveryHashes(raw: string[] | string | null | undefined): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === 'string' && raw.trim()) {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  }
  return [];
}

function assertEncryptedMfaSecret(mfaSecret: string | null | undefined): void {
  if (mfaSecret !== null && mfaSecret !== undefined && !MfaSecretCipher.isEncryptedEnvelope(mfaSecret)) {
    throw new Error('Refusing to persist unencrypted MFA secret.');
  }
}

function mapUserRow(r: UserRow): IdentityUser {
  return {
    id: r.id,
    name: r.name,
    email: r.email,
    phone: r.phone,
    role: r.role === 'admin' ? 'admin' : 'user',
    salt: r.salt,
    passwordHash: r.password_hash,
    duressSalt: r.duress_salt ?? (r.duress_hash ? r.salt : null),
    duressHash: r.duress_hash,
    mfaEnabled: Boolean(r.mfa_enabled),
    mfaSecret: r.mfa_secret ?? null,
    mfaRecoveryCodeHashes: parseRecoveryHashes(r.mfa_recovery_hashes),
    fcmToken: r.fcm_token,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function mapContactRow(r: ContactRow): TrustedContact {
  return {
    id: r.id,
    userId: r.user_id,
    contactName: r.contact_name,
    contactPhone: r.contact_phone,
    contactEmail: r.contact_email,
    priorityLevel: r.priority_level,
    isActive: r.is_active,
    createdAt: r.created_at,
  };
}

export class PostgresIdentityRepository implements IdentityRepository {
  constructor(private readonly db: SqlExecutor) {}

  public async findUserByEmail(email: string): Promise<IdentityUser | null> {
    const res = await this.db.query<UserRow>(`SELECT * FROM users WHERE email = $1 LIMIT 1`, [email]);
    return res.rows[0] ? mapUserRow(res.rows[0]) : null;
  }

  public async findUserById(userId: string): Promise<IdentityUser | null> {
    const res = await this.db.query<UserRow>(`SELECT * FROM users WHERE id = $1 LIMIT 1`, [userId]);
    return res.rows[0] ? mapUserRow(res.rows[0]) : null;
  }

  public async createUser(user: IdentityUser): Promise<IdentityUser> {
    assertEncryptedMfaSecret(user.mfaSecret);
    const duressSalt = user.duressHash ? (user.duressSalt ?? user.salt) : null;
    const role: 'user' | 'admin' = user.role === 'admin' ? 'admin' : 'user';
    await this.db.query(
      `INSERT INTO users
        (id, name, email, phone, role, salt, password_hash, duress_salt, duress_hash,
         mfa_enabled, mfa_secret, mfa_recovery_hashes, fcm_token, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13, $14, $15)`,
      [
        user.id,
        user.name,
        user.email,
        user.phone,
        role,
        user.salt,
        user.passwordHash,
        duressSalt,
        user.duressHash,
        Boolean(user.mfaEnabled),
        user.mfaSecret ?? null,
        JSON.stringify(user.mfaRecoveryCodeHashes ?? []),
        user.fcmToken,
        user.createdAt,
        user.updatedAt,
      ]
    );
    return { ...user, role, duressSalt };
  }

  public async updateUserPasswords(
    userId: string,
    salt: string,
    passwordHash: string,
    duressHash?: string | null,
    duressSalt?: string | null
  ): Promise<void> {
    if (duressHash !== undefined) {
      const nextDuressSalt = duressHash ? (duressSalt ?? null) : null;
      if (duressHash && !nextDuressSalt) {
        throw new Error('duressSalt is required when updating duressHash.');
      }
      await this.db.query(
        `UPDATE users
         SET salt = $2, password_hash = $3, duress_hash = $4, duress_salt = $5, updated_at = NOW()
         WHERE id = $1`,
        [userId, salt, passwordHash, duressHash, nextDuressSalt]
      );
      return;
    }

    // Preserve existing duress_salt (or legacy primary salt if duress_salt was NULL)
    // before rotating the primary salt so duress credentials remain verifiable.
    await this.db.query(
      `UPDATE users
       SET duress_salt = CASE
             WHEN duress_hash IS NULL THEN NULL
             ELSE COALESCE($4, duress_salt, salt)
           END,
           salt = $2,
           password_hash = $3,
           updated_at = NOW()
       WHERE id = $1`,
      [userId, salt, passwordHash, duressSalt ?? null]
    );
  }

  public async updateDuressPassword(
    userId: string,
    duressHash: string | null,
    duressSalt?: string | null
  ): Promise<void> {
    if (duressHash === null) {
      await this.db.query(
        `UPDATE users SET duress_hash = NULL, duress_salt = NULL, updated_at = NOW() WHERE id = $1`,
        [userId]
      );
      return;
    }
    if (!duressSalt) {
      throw new Error('duressSalt is required when saving a duress password.');
    }
    await this.db.query(
      `UPDATE users SET duress_hash = $2, duress_salt = $3, updated_at = NOW() WHERE id = $1`,
      [userId, duressHash, duressSalt]
    );
  }

  public async updateMfaConfig(
    userId: string,
    config: { mfaEnabled: boolean; mfaSecret: string | null; mfaRecoveryCodeHashes: string[] }
  ): Promise<void> {
    assertEncryptedMfaSecret(config.mfaSecret);
    await this.db.query(
      `UPDATE users
       SET mfa_enabled = $2, mfa_secret = $3, mfa_recovery_hashes = $4::jsonb, updated_at = NOW()
       WHERE id = $1`,
      [userId, config.mfaEnabled, config.mfaSecret, JSON.stringify(config.mfaRecoveryCodeHashes)]
    );
  }

  public async updateFcmToken(userId: string, fcmToken: string | null): Promise<void> {
    await this.db.query(`UPDATE users SET fcm_token = $2, updated_at = NOW() WHERE id = $1`, [
      userId,
      fcmToken,
    ]);
  }

  public async revokeSession(jti: string, expiresAt: string): Promise<void> {
    await this.db.query(
      `INSERT INTO revoked_sessions (jti, expires_at) VALUES ($1, $2) ON CONFLICT (jti) DO NOTHING`,
      [jti, expiresAt]
    );
  }

  public async isSessionRevoked(jti: string): Promise<boolean> {
    const res = await this.db.query<{ jti: string }>(
      `SELECT jti FROM revoked_sessions WHERE jti = $1 LIMIT 1`,
      [jti]
    );
    return res.rows.length > 0;
  }

  public async createPasswordResetToken(record: PasswordResetRecord): Promise<void> {
    await this.db.query(
      `INSERT INTO password_reset_tokens (token_hash, user_id, expires_at, used_at)
       VALUES ($1, $2, $3, NULL)`,
      [record.tokenHash, record.userId, record.expiresAt]
    );
  }

  public async consumePasswordResetToken(tokenHash: string): Promise<PasswordResetRecord | null> {
    const res = await this.db.query<{
      token_hash: string;
      user_id: string;
      expires_at: string;
      used_at: string | null;
    }>(
      `UPDATE password_reset_tokens
       SET used_at = NOW()
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()
       RETURNING token_hash, user_id, expires_at, used_at`,
      [tokenHash]
    );
    const row = res.rows[0];
    if (!row) return null;
    return {
      tokenHash: row.token_hash,
      userId: row.user_id,
      expiresAt: row.expires_at,
      usedAt: row.used_at,
    };
  }

  public async listActiveContacts(userId: string): Promise<TrustedContact[]> {
    const res = await this.db.query<ContactRow>(
      `SELECT * FROM trusted_contacts WHERE user_id = $1 AND is_active = TRUE ORDER BY priority_level ASC, created_at ASC`,
      [userId]
    );
    return res.rows.map(mapContactRow);
  }

  public async createContact(contact: TrustedContact): Promise<TrustedContact> {
    await this.db.query(
      `INSERT INTO trusted_contacts (id, user_id, contact_name, contact_phone, contact_email, priority_level, is_active, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        contact.id,
        contact.userId,
        contact.contactName,
        contact.contactPhone,
        contact.contactEmail,
        contact.priorityLevel,
        contact.isActive,
        contact.createdAt,
      ]
    );
    return contact;
  }

  public async updateContact(
    userId: string,
    contactId: string,
    patch: { contactName?: string; contactPhone?: string | null; contactEmail?: string | null; priorityLevel?: number }
  ): Promise<TrustedContact | null> {
    const existing = await this.db.query<ContactRow>(
      `SELECT * FROM trusted_contacts WHERE id = $1 AND user_id = $2 AND is_active = TRUE LIMIT 1`,
      [contactId, userId]
    );
    const current = existing.rows[0];
    if (!current) return null;

    const updated = await this.db.query<ContactRow>(
      `UPDATE trusted_contacts
       SET contact_name = $3, contact_phone = $4, contact_email = $5, priority_level = $6
       WHERE id = $1 AND user_id = $2
       RETURNING *`,
      [
        contactId,
        userId,
        patch.contactName ?? current.contact_name,
        patch.contactPhone !== undefined ? patch.contactPhone : current.contact_phone,
        patch.contactEmail !== undefined ? patch.contactEmail : current.contact_email,
        patch.priorityLevel ?? current.priority_level,
      ]
    );
    return updated.rows[0] ? mapContactRow(updated.rows[0]) : null;
  }

  public async deleteContact(userId: string, contactId: string): Promise<boolean> {
    const res = await this.db.query(
      `UPDATE trusted_contacts SET is_active = FALSE WHERE id = $1 AND user_id = $2 AND is_active = TRUE`,
      [contactId, userId]
    );
    return res.rowCount > 0;
  }

  public async reorderContacts(userId: string, orderedContactIds: string[]): Promise<TrustedContact[]> {
    await this.db.withTransaction(async (tx) => {
      for (let i = 0; i < orderedContactIds.length; i += 1) {
        await tx.query(
          `UPDATE trusted_contacts SET priority_level = $3 WHERE id = $1 AND user_id = $2 AND is_active = TRUE`,
          [orderedContactIds[i], userId, i + 1]
        );
      }
    });
    return this.listActiveContacts(userId);
  }
}

export class InMemoryIdentityRepository implements IdentityRepository {
  private readonly usersByEmail = new Map<string, IdentityUser>();
  private readonly usersById = new Map<string, IdentityUser>();
  private readonly contacts: TrustedContact[] = [];
  private readonly revoked = new Set<string>();
  private readonly resetTokens = new Map<string, PasswordResetRecord>();

  public async findUserByEmail(email: string): Promise<IdentityUser | null> {
    return this.usersByEmail.get(email) ?? null;
  }

  public async findUserById(userId: string): Promise<IdentityUser | null> {
    return this.usersById.get(userId) ?? null;
  }

  public async createUser(user: IdentityUser): Promise<IdentityUser> {
    this.usersByEmail.set(user.email, user);
    this.usersById.set(user.id, user);
    return user;
  }

  public async updateUserPasswords(
    userId: string,
    salt: string,
    passwordHash: string,
    duressHash?: string | null,
    duressSalt?: string | null
  ): Promise<void> {
    const user = this.usersById.get(userId);
    if (!user) return;
    // Preserve existing duress salt before rotating primary salt so duress credentials remain verifiable
    if (duressSalt !== undefined) {
      user.duressSalt = duressSalt;
    } else if (!user.duressSalt && user.duressHash) {
      user.duressSalt = user.salt;
    }
    user.salt = salt;
    user.passwordHash = passwordHash;
    if (duressHash !== undefined) user.duressHash = duressHash;
    user.updatedAt = new Date().toISOString();
  }

  public async updateDuressPassword(
    userId: string,
    duressHash: string | null,
    duressSalt?: string | null
  ): Promise<void> {
    const user = this.usersById.get(userId);
    if (!user) return;
    user.duressHash = duressHash;
    user.duressSalt = duressHash ? (duressSalt ?? user.salt) : null;
    user.updatedAt = new Date().toISOString();
  }

  public async updateMfaConfig(
    userId: string,
    config: { mfaEnabled: boolean; mfaSecret: string | null; mfaRecoveryCodeHashes: string[] }
  ): Promise<void> {
    const user = this.usersById.get(userId);
    if (!user) return;
    user.mfaEnabled = config.mfaEnabled;
    user.mfaSecret = config.mfaSecret;
    user.mfaRecoveryCodeHashes = [...config.mfaRecoveryCodeHashes];
    user.updatedAt = new Date().toISOString();
  }

  public async updateFcmToken(userId: string, fcmToken: string | null): Promise<void> {
    const user = this.usersById.get(userId);
    if (!user) return;
    user.fcmToken = fcmToken;
    user.updatedAt = new Date().toISOString();
  }

  public async revokeSession(jti: string): Promise<void> {
    this.revoked.add(jti);
  }

  public async isSessionRevoked(jti: string): Promise<boolean> {
    return this.revoked.has(jti);
  }

  public async createPasswordResetToken(record: PasswordResetRecord): Promise<void> {
    this.resetTokens.set(record.tokenHash, record);
  }

  public async consumePasswordResetToken(tokenHash: string): Promise<PasswordResetRecord | null> {
    const rec = this.resetTokens.get(tokenHash);
    if (!rec || rec.usedAt !== null || Date.parse(rec.expiresAt) <= Date.now()) {
      return null;
    }
    rec.usedAt = new Date().toISOString();
    return rec;
  }

  public async listActiveContacts(userId: string): Promise<TrustedContact[]> {
    return this.contacts
      .filter((c) => c.userId === userId && c.isActive)
      .sort((a, b) => a.priorityLevel - b.priorityLevel || a.createdAt.localeCompare(b.createdAt));
  }

  public async createContact(contact: TrustedContact): Promise<TrustedContact> {
    this.contacts.push(contact);
    return contact;
  }

  public async updateContact(
    userId: string,
    contactId: string,
    patch: { contactName?: string; contactPhone?: string | null; contactEmail?: string | null; priorityLevel?: number }
  ): Promise<TrustedContact | null> {
    const contact = this.contacts.find((c) => c.id === contactId && c.userId === userId && c.isActive);
    if (!contact) return null;
    if (patch.contactName !== undefined) contact.contactName = patch.contactName;
    if (patch.contactPhone !== undefined) contact.contactPhone = patch.contactPhone;
    if (patch.contactEmail !== undefined) contact.contactEmail = patch.contactEmail;
    if (patch.priorityLevel !== undefined) contact.priorityLevel = patch.priorityLevel;
    return contact;
  }

  public async deleteContact(userId: string, contactId: string): Promise<boolean> {
    const contact = this.contacts.find((c) => c.id === contactId && c.userId === userId && c.isActive);
    if (!contact) return false;
    contact.isActive = false;
    return true;
  }

  public async reorderContacts(userId: string, orderedContactIds: string[]): Promise<TrustedContact[]> {
    orderedContactIds.forEach((id, idx) => {
      const contact = this.contacts.find((c) => c.id === id && c.userId === userId && c.isActive);
      if (contact) contact.priorityLevel = idx + 1;
    });
    return this.listActiveContacts(userId);
  }
}
