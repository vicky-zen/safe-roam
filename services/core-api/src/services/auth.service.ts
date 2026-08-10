/**
 * src/services/auth.service.ts
 *
 * Authentication business logic — orchestrates:
 *   - User registration
 *   - Login with timing-safe duress detection
 *   - JWT issuance
 *   - Refresh token flow
 *   - Logout
 *
 * All DB access is via Repository<User> and Repository<UserSettings>.
 * No raw SQL.
 */

import bcrypt from 'bcrypt';
import { AppDataSource } from '../config/data-source.js';
import { User } from '../entities/User.js';
import { UserSettings } from '../entities/UserSettings.js';
import { signAccessToken, ACCESS_TOKEN_TTL_SECONDS } from '../utils/jwt.js';
import {
  generateRawRefreshToken,
  storeRefreshToken,
  validateAndRotateToken,
  revokeToken,
  revokeAllUserTokens,
} from './token.service.js';
import type { RegisterBody, LoginBody } from '../types/auth.types.js';

// ── Constants ──────────────────────────────────────────────────

const BCRYPT_SALT_ROUNDS = 12;

/**
 * Valid bcrypt hash used as stand-in when duress_hash is NULL.
 * Ensures both Promise.all branches always run at full bcrypt
 * work-factor regardless of user or duress config state.
 */
const DUMMY_BCRYPT_HASH =
  '$2b$12$XkP8qy1.1bP5Uq9OOj9c9uFGzmEMmJzRX3x5dBbgmcKGEL6rnkHKO';

// ── Repository accessors ───────────────────────────────────────

const userRepo = () => AppDataSource.getRepository(User);

// ── Types ──────────────────────────────────────────────────────

export interface RegisterResult {
  id: string;
  email: string;
  name: string;
}

export interface LoginResult {
  accessToken:  string;
  expiresIn:    number;
  rawRefreshToken: string;
  user: { id: string; email: string; name: string };
  isDuress:     boolean;
}

export interface RefreshResult {
  accessToken:     string;
  expiresIn:       number;
  newRawRefreshToken: string;
  user: { id: string; email: string; name: string };
}

// ── Register ───────────────────────────────────────────────────

export async function registerUser(body: RegisterBody): Promise<RegisterResult> {
  const repo = userRepo();

  // Check email uniqueness
  const exists = await repo.existsBy({ email: body.email });
  if (exists) {
    const err = new Error('An account with this email already exists.') as Error & { status: number };
    err.status = 409;
    throw err;
  }

  // Hash passwords in parallel — same bcrypt cost for both
  const [passwordHash, duressHash] = await Promise.all([
    bcrypt.hash(body.password, BCRYPT_SALT_ROUNDS),
    body.duressPassword
      ? bcrypt.hash(body.duressPassword, BCRYPT_SALT_ROUNDS)
      : Promise.resolve(null),
  ]);

  // Transactional insert: User + UserSettings
  return AppDataSource.transaction(async (manager) => {
    const user = manager.create(User, {
      name:         body.name,
      email:        body.email,
      phone:        body.phone ?? null,
      passwordHash,
      duressHash,
    });
    const savedUser = await manager.save(User, user);

    const settings = manager.create(UserSettings, { userId: savedUser.id });
    await manager.save(UserSettings, settings);

    return { id: savedUser.id, email: savedUser.email, name: savedUser.name };
  });
}

// ── Login ──────────────────────────────────────────────────────

export async function loginUser(
  body: LoginBody,
  deviceInfo: string | undefined,
  ipAddress: string | undefined
): Promise<LoginResult> {
  const repo = userRepo();

  // Fetch user — always runs, even for unknown email
  const user = await repo.findOne({
    where: { email: body.email },
    select: {
      id:           true,
      email:        true,
      name:         true,
      passwordHash: true,
      duressHash:   true,
      isSuspended:  true,
      suspensionReason: true,
    },
  });

  // ══════════════════════════════════════════════════════════════
  // TIMING-SAFE PARALLEL BCRYPT COMPARISON (Mandate §4.3)
  // Both comparisons ALWAYS run — no early return before Promise.all.
  // DUMMY_BCRYPT_HASH ensures full bcrypt work-factor when:
  //   a) the email does not exist (user is null)
  //   b) duress_hash is null (feature not configured)
  // ══════════════════════════════════════════════════════════════
  const passwordHashToCheck = user?.passwordHash ?? DUMMY_BCRYPT_HASH;
  const duressHashToCheck   = user?.duressHash   ?? DUMMY_BCRYPT_HASH;

  const [isRealMatch, isDuressMatch] = await Promise.all([
    bcrypt.compare(body.password, passwordHashToCheck),
    bcrypt.compare(body.password, duressHashToCheck),
  ]);

  // Auth decision — evaluated AFTER both comparisons complete
  if (!user || (!isRealMatch && !isDuressMatch)) {
    const err = new Error('Invalid email or password.') as Error & { status: number };
    err.status = 401;
    throw err;
  }

  if (user.isSuspended) {
    const err = new Error(`Account suspended: ${user.suspensionReason ?? 'contact support'}`) as Error & { status: number };
    err.status = 403;
    throw err;
  }

  // Real password takes precedence when both match (shouldn't happen
  // with proper validation at registration, but defended here)
  const isDuress = !isRealMatch && isDuressMatch;

  // Issue RS256 access token with is_duress claim
  const accessToken = signAccessToken({
    sub:       user.id,
    email:     user.email,
    name:      user.name,
    is_duress: isDuress,
  });

  // Generate and persist refresh token
  const { raw: rawRefreshToken, hash: tokenHash } = generateRawRefreshToken();
  await storeRefreshToken({ userId: user.id, tokenHash, deviceInfo, ipAddress });

  return {
    accessToken,
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    rawRefreshToken,
    user: { id: user.id, email: user.email, name: user.name },
    isDuress,
  };
}

// ── Refresh ────────────────────────────────────────────────────

export async function refreshTokens(
  rawOldToken: string,
  deviceInfo: string | undefined,
  ipAddress: string | undefined
): Promise<RefreshResult> {
  // Validate + revoke old token, get user relation
  const { token, newRaw, newHash } = await validateAndRotateToken(rawOldToken);

  const user = await userRepo().findOneByOrFail({ id: token.userId });

  const accessToken = signAccessToken({
    sub:       user.id,
    email:     user.email,
    name:      user.name,
    is_duress: false, // Refresh never propagates duress — user must re-login
  });

  await storeRefreshToken({ userId: user.id, tokenHash: newHash, deviceInfo, ipAddress });

  return {
    accessToken,
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    newRawRefreshToken: newRaw,
    user: { id: user.id, email: user.email, name: user.name },
  };
}

// ── Logout ─────────────────────────────────────────────────────

export async function logoutUser(rawToken: string): Promise<void> {
  await revokeToken(rawToken, 'logout');
}

export async function logoutAllDevices(userId: string): Promise<void> {
  await revokeAllUserTokens(userId, 'logout_all');
}
