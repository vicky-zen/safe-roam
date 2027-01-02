import crypto from 'node:crypto';
import {
  resolveAes256KeyBase64,
  signSessionToken,
  ValidationError,
  verifySignedSessionToken,
  type SessionClaims,
  type UserPreferences,
  type UserRole,
  type VerificationChannel,
} from '@saferoam/contracts';

export { signSessionToken, verifySignedSessionToken, type SessionClaims, type UserRole };

export interface IdentityUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  role?: UserRole;
  isSuspended?: boolean;
  suspensionReason?: string | null;
  deletedAt?: string | null;
  deletionRequestedAt?: string | null;
  deletionScheduledFor?: string | null;
  deletionFinalizedAt?: string | null;
  emailVerified?: boolean;
  emailVerifiedAt?: string | null;
  phoneVerified?: boolean;
  phoneVerifiedAt?: string | null;
  notificationPreferences?: UserPreferences['notifications'];
  privacyPreferences?: UserPreferences['privacy'];
  salt: string;
  passwordHash: string;
  duressSalt?: string | null;
  duressHash: string | null;
  mfaEnabled?: boolean;
  mfaSecret?: string | null;
  mfaRecoveryCodeHashes?: string[];
  sessionRevokedBefore?: string | null;
  lastTotpStep?: number | null;
  fcmToken: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VerificationCodeRecord {
  id: string;
  userId: string;
  channel: VerificationChannel;
  target: string;
  codeHash: string;
  attempts: number;
  maxAttempts: number;
  expiresAt: string;
  consumedAt: string | null;
  createdAt: string;
}

export interface UserSessionRecord {
  jti: string;
  userId: string;
  deviceLabel: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  revokedAt: string | null;
}

export interface RefreshRotationRecord {
  readonly prevRtid: string;
  readonly sid: string;
  readonly userId: string;
  readonly nextRtid: string;
  readonly nextAccessJti: string;
  readonly encryptedTokens: string;
  readonly rotatedAtIso: string;
  readonly graceExpiresAtIso: string;
}

export interface AtomicRefreshRotationInput {
  readonly prevRtid: string;
  readonly prevJti: string;
  readonly sid: string;
  readonly userId: string;
  readonly revocationExpiresAtIso: string;
  readonly nowIso: string;
  readonly nextRtid: string;
  readonly nextAccessJti: string;
  readonly encryptedTokens: string;
  readonly graceExpiresAtIso: string;
  readonly session: UserSessionRecord;
}

export type AtomicRefreshRotationResult =
  | { readonly outcome: 'rotated' }
  | { readonly outcome: 'already_consumed'; readonly grace: RefreshRotationRecord | null };

export interface AdminUserProjection {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  isSuspended: boolean;
  suspensionReason: string | null;
  mfaEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ListUsersOptions {
  readonly search?: string;
  readonly suspended?: boolean;
  readonly limit?: number;
  readonly cursor?: string | null;
}

export interface TrustedContact {
  id: string;
  userId: string;
  contactName: string;
  contactPhone: string | null;
  contactEmail: string | null;
  priorityLevel: number;
  isActive: boolean;
  createdAt: string;
}

export interface PasswordResetRecord {
  tokenHash: string;
  userId: string;
  expiresAt: string;
  usedAt: string | null;
}

export interface IdentityRepository {
  findUserByEmail(email: string): Promise<IdentityUser | null>;
  findUserByEmailIncludingPendingDeletion(email: string): Promise<IdentityUser | null>;
  findUserById(userId: string): Promise<IdentityUser | null>;
  findUsersByIds(userIds: readonly string[]): Promise<IdentityUser[]>;
  listUsers(options?: ListUsersOptions): Promise<IdentityUser[]>;
  countUsers(options?: Pick<ListUsersOptions, 'search' | 'suspended'>): Promise<number>;
  createUser(user: IdentityUser): Promise<IdentityUser>;
  updateUserProfile(
    userId: string,
    patch: { name?: string; email?: string; phone?: string }
  ): Promise<IdentityUser | null>;
  updateUserPreferences(userId: string, preferences: UserPreferences): Promise<IdentityUser | null>;
  setUserSuspended(userId: string, suspended: boolean, reason: string | null): Promise<IdentityUser | null>;
  softDeleteUser(userId: string): Promise<boolean>;
  scheduleAccountDeletion(userId: string, requestedAtIso: string, scheduledForIso: string): Promise<IdentityUser | null>;
  cancelAccountDeletion(userId: string): Promise<IdentityUser | null>;
  listPendingDeletionsDue(nowIso: string): Promise<IdentityUser[]>;
  finalizeAccountDeletion(userId: string, pseudonym: string, finalizedAtIso: string): Promise<boolean>;
  updateUserPasswords(
    userId: string,
    salt: string,
    passwordHash: string,
    duressHash?: string | null,
    duressSalt?: string | null
  ): Promise<void>;
  updateDuressPassword(userId: string, duressHash: string | null, duressSalt?: string | null): Promise<void>;
  updateMfaConfig(
    userId: string,
    config: { mfaEnabled: boolean; mfaSecret: string | null; mfaRecoveryCodeHashes: string[] }
  ): Promise<void>;
  updateFcmToken(userId: string, fcmToken: string | null): Promise<void>;
  revokeSession(jti: string, expiresAt: string): Promise<void>;
  tryRevokeSession(jti: string, expiresAt: string): Promise<boolean>;
  isSessionRevoked(jti: string): Promise<boolean>;
  rotateRefreshTokenAtomically(input: AtomicRefreshRotationInput): Promise<AtomicRefreshRotationResult>;
  deleteRefreshRotationsBySid(sid: string): Promise<void>;
  upsertUserSession(session: UserSessionRecord): Promise<void>;
  listUserSessions(userId: string, nowIso: string): Promise<UserSessionRecord[]>;
  revokeUserSession(userId: string, jti: string, revokedAtIso: string): Promise<UserSessionRecord | null>;
  revokeOtherUserSessions(userId: string, keepJti: string, revokedAtIso: string): Promise<number>;
  setSessionRevokedBefore(userId: string, revokedBeforeIso: string): Promise<string | null>;
  createVerificationCode(record: VerificationCodeRecord): Promise<void>;
  findLatestVerificationCode(userId: string, channel: VerificationChannel): Promise<VerificationCodeRecord | null>;
  incrementVerificationAttempts(codeId: string): Promise<number>;
  consumeVerificationCode(codeId: string, consumedAtIso: string): Promise<void>;
  markChannelVerified(userId: string, channel: VerificationChannel, verifiedAtIso: string): Promise<IdentityUser | null>;
  consumeTotpStep(userId: string, step: number): Promise<boolean>;
  listActiveAdminsByRoles(roles: readonly string[]): Promise<IdentityUser[]>;
  createPasswordResetToken(record: PasswordResetRecord): Promise<void>;
  consumePasswordResetToken(tokenHash: string): Promise<PasswordResetRecord | null>;
  listActiveContacts(userId: string): Promise<TrustedContact[]>;
  createContact(contact: TrustedContact): Promise<TrustedContact>;
  updateContact(
    userId: string,
    contactId: string,
    patch: { contactName?: string; contactPhone?: string | null; contactEmail?: string | null; priorityLevel?: number }
  ): Promise<TrustedContact | null>;
  deleteContact(userId: string, contactId: string): Promise<boolean>;
  reorderContacts(userId: string, orderedContactIds: string[]): Promise<TrustedContact[]>;
}

export function assertStrongPassword(password: string, fieldName = 'Password'): void {
  if (password.length < 8 || !/[A-Z]/.test(password) || !/[0-9]/.test(password)) {
    throw new ValidationError(
      `${fieldName} must be at least 8 characters and include an uppercase letter and a number.`
    );
  }
}

export function derivePasswordHash(password: string, salt: string): Buffer {
  return crypto.scryptSync(password, salt, 32);
}

export function timingSafePasswordMatch(
  password: string,
  salt: string,
  expectedHex: string | null
): boolean {
  const actual = derivePasswordHash(password, salt);
  const expected = expectedHex ? Buffer.from(expectedHex, 'hex') : crypto.randomBytes(32);
  if (actual.length !== expected.length) return false;
  return Boolean(expectedHex) && crypto.timingSafeEqual(actual, expected);
}

export function hashOpaqueToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export const MFA_SECRET_ENVELOPE_PREFIX = 'enc:v1:';

export function resolveMfaEncryptionKey(
  explicitKey?: Buffer,
  env: NodeJS.ProcessEnv = process.env
): Buffer {
  return resolveAes256KeyBase64('DATA_ENCRYPTION_KEY_BASE64', { explicitKey, env });
}

/**
 * Encrypts and decrypts TOTP MFA secrets at rest using AES-256-GCM with
 * a domain-separated subkey and per-user Additional Authenticated Data (AAD).
 */
export class MfaSecretCipher {
  private readonly subkey: Buffer;
  private readonly keyId: string;

  constructor(
    masterKey: Buffer,
    keyId = process.env.DATA_ENCRYPTION_KEY_ID?.trim() || 'v1'
  ) {
    if (masterKey.length !== 32) {
      throw new Error(`MfaSecretCipher masterKey must be 32 bytes (received ${masterKey.length}).`);
    }
    if (!keyId || keyId.includes(':')) {
      throw new Error('MfaSecretCipher keyId must be a non-empty string without ":" characters.');
    }
    this.subkey = crypto
      .createHmac('sha256', masterKey)
      .update('saferoam:identity:mfa-secret:v1')
      .digest();
    this.keyId = keyId;
  }

  public static isEncryptedEnvelope(value: string | null | undefined): boolean {
    if (!value || !value.startsWith(MFA_SECRET_ENVELOPE_PREFIX)) return false;
    const parts = value.split(':');
    return parts.length === 6 && parts.every((part) => part.length > 0);
  }

  public encrypt(plaintextSecret: string, userId: string): string {
    if (!plaintextSecret) {
      throw new Error('MFA secret plaintext cannot be empty.');
    }
    if (!userId) {
      throw new Error('userId is required as AAD when encrypting an MFA secret.');
    }
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.subkey, iv);
    cipher.setAAD(Buffer.from(userId, 'utf8'));
    const ciphertext = Buffer.concat([cipher.update(plaintextSecret, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${MFA_SECRET_ENVELOPE_PREFIX}${this.keyId}:${iv.toString('base64')}:${tag.toString('base64')}:${ciphertext.toString('base64')}`;
  }

  public decrypt(envelope: string, userId: string): string {
    if (!MfaSecretCipher.isEncryptedEnvelope(envelope)) {
      throw new Error('Stored MFA secret is not a valid encrypted envelope.');
    }
    if (!userId) {
      throw new Error('userId is required as AAD when decrypting an MFA secret.');
    }
    const [, , , ivB64, tagB64, ciphertextB64] = envelope.split(':');
    const iv = Buffer.from(ivB64!, 'base64');
    const tag = Buffer.from(tagB64!, 'base64');
    const ciphertext = Buffer.from(ciphertextB64!, 'base64');
    if (iv.length !== 12 || tag.length !== 16) {
      throw new Error('Stored MFA secret envelope has invalid IV or authentication tag length.');
    }
    const decipher = crypto.createDecipheriv('aes-256-gcm', this.subkey, iv);
    decipher.setAAD(Buffer.from(userId, 'utf8'));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  }
}

