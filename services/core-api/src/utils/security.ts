import argon2 from 'argon2';
import bcrypt from 'bcrypt';
import { authenticator } from 'otplib';
import QRCode from 'qrcode';
import { AppDataSource } from '../config/data-source.js';
import { PasswordHistory } from '../entities/PasswordHistory.js';
import { makeHttpError } from '../types/common/index.js';

// Configuration constants
const PASSWORD_EXPIRATION_DAYS = 90;
const PASSWORD_HISTORY_LIMIT = 3;

/**
 * Modern Argon2id password hashing
 */
export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 2 ** 16, // 64 MB
    timeCost: 3,         // 3 iterations
    parallelism: 4,      // 4 threads
  });
}

/**
 * Timing-safe password verification supporting dynamic BCrypt -> Argon2id auto-migration.
 */
export async function verifyAndMigratePassword(
  password: string,
  storedHash: string,
  onMigrate: (newHash: string) => Promise<void>
): Promise<boolean> {
  // 1. Check if it is an Argon2id hash
  if (storedHash.startsWith('$argon2')) {
    const isValid = await argon2.verify(storedHash, password);
    return isValid;
  }

  // 2. Fallback to BCrypt for legacy hashes
  if (storedHash.startsWith('$2b$') || storedHash.startsWith('$2a$')) {
    const isValid = await bcrypt.compare(password, storedHash);
    if (isValid) {
      // Automatic upgrade to Argon2id
      const newHash = await hashPassword(password);
      await onMigrate(newHash);
    }
    return isValid;
  }

  return false;
}

/**
 * Validates password strength according to enterprise standards
 */
export function validatePasswordStrength(password: string): void {
  if (password.length < 8 || password.length > 72) {
    throw makeHttpError(400, 'Password must be between 8 and 72 characters.');
  }

  const hasUppercase = /[A-Z]/.test(password);
  const hasLowercase = /[a-z]/.test(password);
  const hasDigit = /[0-9]/.test(password);
  const hasSpecial = /[!@#$%^&*(),.?":{}|<>]/.test(password);

  if (!hasUppercase || !hasLowercase || !hasDigit || !hasSpecial) {
    throw makeHttpError(
      400,
      'Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character.'
    );
  }
}

/**
 * Checks if the password has expired (older than 90 days)
 */
export function isPasswordExpired(passwordChangedAt: Date | null, userCreatedAt: Date): boolean {
  const referenceDate = passwordChangedAt || userCreatedAt;
  const expiryTime = referenceDate.getTime() + PASSWORD_EXPIRATION_DAYS * 24 * 60 * 60 * 1000;
  return Date.now() > expiryTime;
}

/**
 * Checks if a new password matches any of the user's past 3 passwords
 */
export async function verifyPasswordHistory(userId: string, password: string): Promise<void> {
  const historyRepo = AppDataSource.getRepository(PasswordHistory);
  const histories = await historyRepo.find({
    where: { userId },
    order: { createdAt: 'DESC' },
    take: PASSWORD_HISTORY_LIMIT,
  });

  for (const record of histories) {
    let matches = false;
    if (record.passwordHash.startsWith('$argon2')) {
      matches = await argon2.verify(record.passwordHash, password);
    } else {
      matches = await bcrypt.compare(password, record.passwordHash);
    }

    if (matches) {
      throw makeHttpError(400, `You cannot reuse any of your last ${PASSWORD_HISTORY_LIMIT} passwords.`);
    }
  }
}

/**
 * Record a password hash in the history log
 */
export async function recordPasswordHistory(userId: string, passwordHash: string): Promise<void> {
  const historyRepo = AppDataSource.getRepository(PasswordHistory);
  
  // Save new record
  await historyRepo.save(
    historyRepo.create({
      userId,
      passwordHash,
    })
  );

  // Maintain sliding window by soft-deleting older ones
  const [records, count] = await historyRepo.findAndCount({
    where: { userId },
    order: { createdAt: 'DESC' },
  });

  if (count > PASSWORD_HISTORY_LIMIT) {
    const toDelete = records.slice(PASSWORD_HISTORY_LIMIT);
    await historyRepo.softRemove(toDelete);
  }
}

// ── 2FA TOTP Helpers ───────────────────────────────────────────

export interface TotpSetupResult {
  secret: string;
  qrCodeUrl: string;
}

/**
 * Generates a TOTP secret and returns the key details plus QR Code Data URL
 */
export async function generateTotpSetup(email: string, issuer = 'SafeRoam'): Promise<TotpSetupResult> {
  const secret = authenticator.generateSecret();
  const otpauthUrl = authenticator.keyuri(email, issuer, secret);
  const qrCodeUrl = await QRCode.toDataURL(otpauthUrl);
  return { secret, qrCodeUrl };
}

/**
 * Verifies a 2FA TOTP token
 */
export function verifyTotpToken(token: string, secret: string): boolean {
  return authenticator.verify({ token, secret });
}
