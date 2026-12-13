import crypto from 'node:crypto';
import {
  signSessionToken,
  ValidationError,
  verifySignedSessionToken,
  type SessionClaims,
} from '@saferoam/contracts';

export { signSessionToken, verifySignedSessionToken, type SessionClaims };

export interface IdentityUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  role?: 'user' | 'admin';
  salt: string;
  passwordHash: string;
  duressSalt?: string | null;
  duressHash: string | null;
  mfaEnabled?: boolean;
  mfaSecret?: string | null;
  mfaRecoveryCodeHashes?: string[];
  fcmToken: string | null;
  createdAt: string;
  updatedAt: string;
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
  findUserById(userId: string): Promise<IdentityUser | null>;
  createUser(user: IdentityUser): Promise<IdentityUser>;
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
  isSessionRevoked(jti: string): Promise<boolean>;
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
