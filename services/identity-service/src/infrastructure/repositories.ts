import { decodeCursor, isAdminRole, type SqlExecutor } from '@saferoam/contracts';
import {
  MfaSecretCipher,
  type IdentityRepository,
  type IdentityUser,
  type ListUsersOptions,
  type PasswordResetRecord,
  type TrustedContact,
  type UserRole,
} from '../domain/models.js';

interface UserRow {
  id: string;
  name: string;
  email: string;
  phone: string;
  role?: string;
  is_suspended?: boolean;
  suspension_reason?: string | null;
  deleted_at?: string | null;
  salt: string;
  password_hash: string;
  duress_salt?: string | null;
  duress_hash: string | null;
  mfa_enabled?: boolean;
  mfa_secret?: string | null;
  mfa_recovery_hashes?: string[] | string | null;
  session_revoked_before?: string | null;
  last_totp_step?: string | number | null;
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
  const role: UserRole = r.role && isAdminRole(r.role) ? (r.role as UserRole) : 'user';
  return {
    id: r.id,
    name: r.name,
    email: r.email,
    phone: r.phone,
    role,
    isSuspended: Boolean(r.is_suspended),
    suspensionReason: r.suspension_reason ?? null,
    deletedAt: r.deleted_at ?? null,
    salt: r.salt,
    passwordHash: r.password_hash,
    duressSalt: r.duress_salt ?? (r.duress_hash ? r.salt : null),
    duressHash: r.duress_hash,
    mfaEnabled: Boolean(r.mfa_enabled),
    mfaSecret: r.mfa_secret ?? null,
    mfaRecoveryCodeHashes: parseRecoveryHashes(r.mfa_recovery_hashes),
    sessionRevokedBefore: r.session_revoked_before ?? null,
    lastTotpStep:
      r.last_totp_step !== null && r.last_totp_step !== undefined ? Number(r.last_totp_step) : null,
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
    const res = await this.db.query<UserRow>(
      `SELECT * FROM users WHERE email = $1 AND deleted_at IS NULL LIMIT 1`,
      [email]
    );
    return res.rows[0] ? mapUserRow(res.rows[0]) : null;
  }

  public async findUserById(userId: string): Promise<IdentityUser | null> {
    const res = await this.db.query<UserRow>(
      `SELECT * FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [userId]
    );
    return res.rows[0] ? mapUserRow(res.rows[0]) : null;
  }

  public async findUsersByIds(userIds: readonly string[]): Promise<IdentityUser[]> {
    const unique = [...new Set(userIds.filter(Boolean))];
    if (unique.length === 0) return [];
    const res = await this.db.query<UserRow>(
      `SELECT * FROM users WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`,
      [unique]
    );
    return res.rows.map(mapUserRow);
  }

  public async listUsers(options?: ListUsersOptions): Promise<IdentityUser[]> {
    const limit = Math.min(Math.max(Math.trunc(options?.limit ?? 20) || 20, 1), 100);
    const clauses: string[] = ['deleted_at IS NULL'];
    const params: unknown[] = [];

    if (options?.search && options.search.trim()) {
      params.push(`%${options.search.trim().toLowerCase()}%`);
      clauses.push(`(LOWER(name) LIKE $${params.length} OR LOWER(email) LIKE $${params.length} OR LOWER(phone) LIKE $${params.length})`);
    }
    if (options?.suspended !== undefined) {
      params.push(options.suspended);
      clauses.push(`is_suspended = $${params.length}`);
    }
    if (options?.cursor) {
      const cur = decodeCursor(options.cursor);
      params.push(cur.ts, cur.id);
      clauses.push(`(created_at, id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
    }
    params.push(limit + 1);
    const res = await this.db.query<UserRow>(
      `SELECT * FROM users WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC, id DESC LIMIT $${params.length}`,
      params
    );
    return res.rows.map(mapUserRow);
  }

  public async countUsers(options?: Pick<ListUsersOptions, 'search' | 'suspended'>): Promise<number> {
    const clauses: string[] = ['deleted_at IS NULL'];
    const params: unknown[] = [];
    if (options?.search && options.search.trim()) {
      params.push(`%${options.search.trim().toLowerCase()}%`);
      clauses.push(`(LOWER(name) LIKE $${params.length} OR LOWER(email) LIKE $${params.length} OR LOWER(phone) LIKE $${params.length})`);
    }
    if (options?.suspended !== undefined) {
      params.push(options.suspended);
      clauses.push(`is_suspended = $${params.length}`);
    }
    const res = await this.db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM users WHERE ${clauses.join(' AND ')}`,
      params
    );
    return Number(res.rows[0]?.count ?? 0);
  }

  public async updateUserProfile(
    userId: string,
    patch: { name?: string; email?: string; phone?: string }
  ): Promise<IdentityUser | null> {
    const existing = await this.findUserById(userId);
    if (!existing) return null;
    const res = await this.db.query<UserRow>(
      `UPDATE users SET name = $2, email = $3, phone = $4, updated_at = NOW()
       WHERE id = $1 AND deleted_at IS NULL RETURNING *`,
      [userId, patch.name ?? existing.name, patch.email ?? existing.email, patch.phone ?? existing.phone]
    );
    return res.rows[0] ? mapUserRow(res.rows[0]) : null;
  }

  public async setUserSuspended(
    userId: string,
    suspended: boolean,
    reason: string | null
  ): Promise<IdentityUser | null> {
    const res = await this.db.query<UserRow>(
      `UPDATE users
       SET is_suspended = $2, suspension_reason = $3, updated_at = NOW()
       WHERE id = $1 AND deleted_at IS NULL
       RETURNING *`,
      [userId, suspended, suspended ? reason : null]
    );
    return res.rows[0] ? mapUserRow(res.rows[0]) : null;
  }

  public async softDeleteUser(userId: string): Promise<boolean> {
    const res = await this.db.query(
      `UPDATE users SET deleted_at = NOW(), is_suspended = TRUE, updated_at = NOW()
       WHERE id = $1 AND deleted_at IS NULL`,
      [userId]
    );
    return res.rowCount > 0;
  }

  public async createUser(user: IdentityUser): Promise<IdentityUser> {
    assertEncryptedMfaSecret(user.mfaSecret);
    const duressSalt = user.duressHash ? (user.duressSalt ?? user.salt) : null;
    const role: UserRole = user.role && isAdminRole(user.role) ? user.role : 'user';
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

  public async setSessionRevokedBefore(
    userId: string,
    revokedBeforeIso: string
  ): Promise<string | null> {
    const res = await this.db.query<{ session_revoked_before: string }>(
      `UPDATE users
       SET session_revoked_before = GREATEST(COALESCE(session_revoked_before, $2::timestamptz), $2::timestamptz),
           updated_at = NOW()
       WHERE id = $1
       RETURNING session_revoked_before`,
      [userId, revokedBeforeIso]
    );
    return res.rows[0]?.session_revoked_before ?? null;
  }

  public async consumeTotpStep(userId: string, step: number): Promise<boolean> {
    // Atomic replay protection in shared PostgreSQL storage across all replicas.
    const res = await this.db.query<{ last_totp_step: string }>(
      `UPDATE users
       SET last_totp_step = $2, updated_at = NOW()
       WHERE id = $1 AND deleted_at IS NULL AND (last_totp_step IS NULL OR last_totp_step < $2)
       RETURNING last_totp_step`,
      [userId, step]
    );
    return res.rowCount > 0;
  }

  public async listActiveAdminsByRoles(roles: readonly string[]): Promise<IdentityUser[]> {
    if (roles.length === 0) return [];
    const res = await this.db.query<UserRow>(
      `SELECT * FROM users
       WHERE deleted_at IS NULL AND is_suspended = FALSE AND role = ANY($1::text[])
       ORDER BY created_at ASC`,
      [[...roles]]
    );
    return res.rows.map(mapUserRow);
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
    const u = this.usersByEmail.get(email) ?? null;
    return u && !u.deletedAt ? u : null;
  }

  public async findUserById(userId: string): Promise<IdentityUser | null> {
    const u = this.usersById.get(userId) ?? null;
    return u && !u.deletedAt ? u : null;
  }

  public async findUsersByIds(userIds: readonly string[]): Promise<IdentityUser[]> {
    const out: IdentityUser[] = [];
    for (const id of new Set(userIds)) {
      const u = this.usersById.get(id);
      if (u && !u.deletedAt) out.push(u);
    }
    return out;
  }

  private filterUsers(options?: Pick<ListUsersOptions, 'search' | 'suspended'>): IdentityUser[] {
    const q = options?.search?.trim().toLowerCase() ?? '';
    return [...this.usersById.values()].filter((u) => {
      if (u.deletedAt) return false;
      if (options?.suspended !== undefined && Boolean(u.isSuspended) !== options.suspended) return false;
      if (q) {
        const hay = `${u.name} ${u.email} ${u.phone}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  public async listUsers(options?: ListUsersOptions): Promise<IdentityUser[]> {
    const limit = Math.min(Math.max(Math.trunc(options?.limit ?? 20) || 20, 1), 100);
    const sorted = this.filterUsers(options).sort((a, b) => {
      const diff = Date.parse(b.createdAt) - Date.parse(a.createdAt);
      return diff !== 0 ? diff : b.id.localeCompare(a.id);
    });
    const cur = options?.cursor ? decodeCursor(options.cursor) : null;
    const curEpoch = cur ? Date.parse(cur.ts) : null;
    const sliced = cur
      ? sorted.filter((u) => {
          const ts = Date.parse(u.createdAt);
          if (ts < curEpoch!) return true;
          if (ts > curEpoch!) return false;
          return u.id.localeCompare(cur.id) < 0;
        })
      : sorted;
    return sliced.slice(0, limit + 1);
  }

  public async countUsers(options?: Pick<ListUsersOptions, 'search' | 'suspended'>): Promise<number> {
    return this.filterUsers(options).length;
  }

  public async updateUserProfile(
    userId: string,
    patch: { name?: string; email?: string; phone?: string }
  ): Promise<IdentityUser | null> {
    const u = this.usersById.get(userId);
    if (!u || u.deletedAt) return null;
    if (patch.email && patch.email !== u.email) {
      this.usersByEmail.delete(u.email);
      u.email = patch.email;
      this.usersByEmail.set(u.email, u);
    }
    if (patch.name !== undefined) u.name = patch.name;
    if (patch.phone !== undefined) u.phone = patch.phone;
    u.updatedAt = new Date().toISOString();
    return u;
  }

  public async setUserSuspended(
    userId: string,
    suspended: boolean,
    reason: string | null
  ): Promise<IdentityUser | null> {
    const u = this.usersById.get(userId);
    if (!u || u.deletedAt) return null;
    u.isSuspended = suspended;
    u.suspensionReason = suspended ? reason : null;
    u.updatedAt = new Date().toISOString();
    return u;
  }

  public async softDeleteUser(userId: string): Promise<boolean> {
    const u = this.usersById.get(userId);
    if (!u || u.deletedAt) return false;
    u.deletedAt = new Date().toISOString();
    u.isSuspended = true;
    u.updatedAt = u.deletedAt;
    return true;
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

  public async setSessionRevokedBefore(
    userId: string,
    revokedBeforeIso: string
  ): Promise<string | null> {
    const user = this.usersById.get(userId);
    if (!user) return null;
    const prevMs = user.sessionRevokedBefore ? Date.parse(user.sessionRevokedBefore) : 0;
    const nextMs = Date.parse(revokedBeforeIso);
    user.sessionRevokedBefore = nextMs >= prevMs ? revokedBeforeIso : user.sessionRevokedBefore;
    user.updatedAt = new Date().toISOString();
    return user.sessionRevokedBefore ?? null;
  }

  public async consumeTotpStep(userId: string, step: number): Promise<boolean> {
    const user = this.usersById.get(userId);
    if (!user || user.deletedAt) return false;
    if (typeof user.lastTotpStep === 'number' && user.lastTotpStep >= step) {
      return false;
    }
    user.lastTotpStep = step;
    user.updatedAt = new Date().toISOString();
    return true;
  }

  public async listActiveAdminsByRoles(roles: readonly string[]): Promise<IdentityUser[]> {
    const allowed = new Set(roles);
    return [...this.usersById.values()].filter(
      (u) => !u.deletedAt && !u.isSuspended && u.role && allowed.has(u.role)
    );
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
