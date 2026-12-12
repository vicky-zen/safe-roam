import crypto from 'node:crypto';
import {
  ConflictError,
  KAFKA_TOPICS,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
  type DuressDetectedPayload,
  type OutboxStore,
} from '@saferoam/contracts';
import {
  assertStrongPassword,
  derivePasswordHash,
  hashOpaqueToken,
  signSessionToken,
  timingSafePasswordMatch,
  verifySignedSessionToken,
  type IdentityRepository,
  type IdentityUser,
  type SessionClaims,
  type TrustedContact,
} from '../domain/models.js';

export class IdentityApplicationService {
  constructor(
    private readonly repo: IdentityRepository,
    private readonly outbox: OutboxStore,
    private readonly signingSecret: string
  ) {}

  public async register(input: {
    name?: string;
    email?: string;
    phone?: string;
    password?: string;
    duressPassword?: string;
    termsAccepted?: boolean;
    privacyAccepted?: boolean;
  }): Promise<{ id: string; name: string; email: string; phone: string }> {
    const name = String(input.name ?? '').trim();
    const email = String(input.email ?? '').trim().toLowerCase();
    const phone = String(input.phone ?? '').trim();
    const password = String(input.password ?? '');

    if (!name || !email || !phone) {
      throw new ValidationError('Name, email, and phone number are required.');
    }
    assertStrongPassword(password, 'Password');
    if (!input.termsAccepted || !input.privacyAccepted) {
      throw new ValidationError('You must accept the Terms of Service and Privacy Policy.');
    }
    if (input.duressPassword) {
      assertStrongPassword(input.duressPassword, 'Duress password');
      if (input.duressPassword === password) {
        throw new ValidationError('Duress password must be different from your primary password.');
      }
    }

    const existing = await this.repo.findUserByEmail(email);
    if (existing) {
      throw new ConflictError('An account with this email already exists.');
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const now = new Date().toISOString();
    const user: IdentityUser = {
      id: crypto.randomUUID(),
      name,
      email,
      phone,
      salt,
      passwordHash: derivePasswordHash(password, salt).toString('hex'),
      duressHash: input.duressPassword ? derivePasswordHash(input.duressPassword, salt).toString('hex') : null,
      fcmToken: null,
      createdAt: now,
      updatedAt: now,
    };

    await this.repo.createUser(user);
    return { id: user.id, name: user.name, email: user.email, phone: user.phone };
  }

  public async login(input: {
    email?: string;
    password?: string;
    remoteAddress?: string;
    traceparent?: string;
  }): Promise<{
    token: string;
    expiresIn: number;
    user: { id: string; email: string; name: string; phone: string; hasDuressPassword: boolean };
  }> {
    const email = String(input.email ?? '').trim().toLowerCase();
    const password = String(input.password ?? '');
    const user = await this.repo.findUserByEmail(email);
    if (!user) {
      // Constant-work decoy scrypt to resist account enumeration via timing
      derivePasswordHash(password, '0000000000000000');
      throw new UnauthorizedError('Invalid email or password.');
    }

    const normalMatch = timingSafePasswordMatch(password, user.salt, user.passwordHash);
    const duressMatch = timingSafePasswordMatch(password, user.salt, user.duressHash);
    if (!normalMatch && !duressMatch) {
      throw new UnauthorizedError('Invalid email or password.');
    }

    const isDuress = !normalMatch && duressMatch;
    const token = signSessionToken(
      {
        sub: user.id,
        email: user.email,
        name: user.name,
        isDuress,
        jti: crypto.randomUUID(),
      },
      this.signingSecret,
      900
    );

    if (isDuress) {
      const minuteBucket = Math.floor(Date.now() / 60_000);
      const payload: DuressDetectedPayload = {
        userId: user.id,
        userName: user.name,
        detectedAt: new Date().toISOString(),
        ipHash: input.remoteAddress
          ? crypto.createHash('sha256').update(input.remoteAddress).digest('hex')
          : null,
        covert: true,
      };
      await this.outbox.enqueue(
        'identity-service',
        KAFKA_TOPICS.IDENTITY_DURESS_DETECTED,
        'identity.duress_detected',
        'user',
        user.id,
        payload,
        `duress:${user.id}:${minuteBucket}`,
        input.traceparent
      );
    }

    return {
      token,
      expiresIn: 900,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        phone: user.phone,
        hasDuressPassword: Boolean(user.duressHash),
      },
    };
  }

  public async verifyAccessToken(token: string): Promise<SessionClaims | null> {
    const claims = verifySignedSessionToken(token, this.signingSecret);
    if (!claims) return null;
    const revoked = await this.repo.isSessionRevoked(claims.jti);
    return revoked ? null : claims;
  }

  public async logout(token: string | null): Promise<void> {
    if (!token) return;
    const claims = verifySignedSessionToken(token, this.signingSecret);
    if (claims) {
      await this.repo.revokeSession(claims.jti, new Date(claims.exp * 1000).toISOString());
    }
  }

  public async getProfile(userId: string) {
    const user = await this.repo.findUserById(userId);
    if (!user) throw new NotFoundError('User not found.');
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      hasDuressPassword: Boolean(user.duressHash),
    };
  }

  public async setDuressPassword(
    userId: string,
    currentPassword: string,
    duressPassword: string | null
  ): Promise<{ hasDuressPassword: boolean }> {
    const user = await this.repo.findUserById(userId);
    if (!user) throw new NotFoundError('User not found.');

    if (!timingSafePasswordMatch(currentPassword, user.salt, user.passwordHash)) {
      throw new UnauthorizedError('Current password is incorrect.');
    }

    if (!duressPassword) {
      await this.repo.updateDuressPassword(userId, null);
      return { hasDuressPassword: false };
    }

    assertStrongPassword(duressPassword, 'Duress password');
    if (duressPassword === currentPassword) {
      throw new ValidationError('Duress password must be different from your primary password.');
    }

    const duressHash = derivePasswordHash(duressPassword, user.salt).toString('hex');
    await this.repo.updateDuressPassword(userId, duressHash);
    return { hasDuressPassword: true };
  }

  public async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string
  ): Promise<void> {
    const user = await this.repo.findUserById(userId);
    if (!user) throw new NotFoundError('User not found.');

    if (!timingSafePasswordMatch(currentPassword, user.salt, user.passwordHash)) {
      throw new UnauthorizedError('Current password is incorrect.');
    }
    assertStrongPassword(newPassword, 'New password');
    if (timingSafePasswordMatch(newPassword, user.salt, user.duressHash)) {
      throw new ValidationError('Primary password cannot match your duress password.');
    }

    const nextHash = derivePasswordHash(newPassword, user.salt).toString('hex');
    await this.repo.updateUserPasswords(userId, user.salt, nextHash);
  }

  public async requestPasswordReset(emailRaw: string): Promise<{ resetTokenPreview?: string }> {
    const email = emailRaw.trim().toLowerCase();
    const user = await this.repo.findUserByEmail(email);
    if (!user) {
      // Anti-enumeration: never reveal whether email exists
      return {};
    }
    const rawToken = crypto.randomBytes(24).toString('hex');
    await this.repo.createPasswordResetToken({
      tokenHash: hashOpaqueToken(rawToken),
      userId: user.id,
      expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
      usedAt: null,
    });
    return process.env.NODE_ENV === 'production' ? {} : { resetTokenPreview: rawToken };
  }

  public async resetPassword(rawToken: string, newPassword: string): Promise<void> {
    if (!rawToken.trim()) throw new ValidationError('Reset token is required.');
    assertStrongPassword(newPassword, 'New password');

    const record = await this.repo.consumePasswordResetToken(hashOpaqueToken(rawToken.trim()));
    if (!record) {
      throw new ValidationError('Password reset token is invalid or has expired.');
    }
    const user = await this.repo.findUserById(record.userId);
    if (!user) throw new NotFoundError('User not found.');

    const nextSalt = crypto.randomBytes(16).toString('hex');
    const nextHash = derivePasswordHash(newPassword, nextSalt).toString('hex');
    await this.repo.updateUserPasswords(user.id, nextSalt, nextHash, null);
  }

  public async updateFcmToken(userId: string, fcmToken: string | null): Promise<void> {
    await this.repo.updateFcmToken(userId, fcmToken);
  }

  public async listContacts(userId: string): Promise<TrustedContact[]> {
    return this.repo.listActiveContacts(userId);
  }

  public async createContact(
    userId: string,
    input: { contactName?: string; contactPhone?: string; contactEmail?: string; priorityLevel?: number }
  ): Promise<TrustedContact> {
    const contactName = String(input.contactName ?? '').trim();
    const contactPhone = input.contactPhone?.trim() || null;
    const contactEmail = input.contactEmail?.trim() || null;
    if (!contactName) {
      throw new ValidationError('Contact name is required.');
    }
    if (!contactPhone && !contactEmail) {
      throw new ValidationError('At least a phone number or email address is required.');
    }

    const current = await this.repo.listActiveContacts(userId);
    const contact: TrustedContact = {
      id: crypto.randomUUID(),
      userId,
      contactName,
      contactPhone,
      contactEmail,
      priorityLevel: typeof input.priorityLevel === 'number' ? input.priorityLevel : current.length + 1,
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    return this.repo.createContact(contact);
  }

  public async updateContact(
    userId: string,
    contactId: string,
    patch: { contactName?: string; contactPhone?: string | null; contactEmail?: string | null; priorityLevel?: number }
  ): Promise<TrustedContact> {
    if (patch.contactName !== undefined && !patch.contactName.trim()) {
      throw new ValidationError('Contact name cannot be empty.');
    }
    const updated = await this.repo.updateContact(userId, contactId, {
      contactName: patch.contactName?.trim(),
      contactPhone: patch.contactPhone !== undefined ? patch.contactPhone?.trim() || null : undefined,
      contactEmail: patch.contactEmail !== undefined ? patch.contactEmail?.trim() || null : undefined,
      priorityLevel: patch.priorityLevel,
    });
    if (!updated) throw new NotFoundError('Trusted contact not found.');
    return updated;
  }

  public async deleteContact(userId: string, contactId: string): Promise<void> {
    const deleted = await this.repo.deleteContact(userId, contactId);
    if (!deleted) throw new NotFoundError('Trusted contact not found.');
  }

  public async reorderContacts(userId: string, orderedContactIds: string[]): Promise<TrustedContact[]> {
    if (!Array.isArray(orderedContactIds) || orderedContactIds.length === 0) {
      throw new ValidationError('orderedContactIds must be a non-empty array.');
    }
    return this.repo.reorderContacts(userId, orderedContactIds.map(String));
  }
}
