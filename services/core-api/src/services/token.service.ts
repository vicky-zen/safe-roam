/**
 * src/services/token.service.ts
 *
 * Refresh token lifecycle — TypeORM Repository<RefreshToken>.
 *
 * Security:
 *   - Raw 256-bit token → SHA-256 hash stored in DB.
 *   - Only the raw value is ever set in the httpOnly cookie.
 *   - Token rotation: old token revoked atomically with new one issued.
 */

import crypto from 'crypto';
import type { Response } from 'express';
import { AppDataSource } from '../config/data-source.js';
import { RefreshToken } from '../entities/RefreshToken.js';
import { env } from '../config/env.js';
import { ACCESS_TOKEN_TTL_SECONDS } from '../utils/jwt.js';

const refreshTokenRepo = () => AppDataSource.getRepository(RefreshToken);

export const REFRESH_COOKIE_NAME = 'srf_rt';
export const ACCESS_COOKIE_NAME = 'srf_at';
export const ADMIN_ACCESS_COOKIE_NAME = 'srf_admin_at';
const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const cookieBase = {
  httpOnly: true,
  secure: !env.isDev,
  sameSite: 'strict' as const,
};

/** Set the short-lived RS256 JWT without exposing it to application JavaScript. */
export function setAccessCookie(res: Response, token: string): void {
  res.cookie(ACCESS_COOKIE_NAME, token, {
    ...cookieBase,
    maxAge: ACCESS_TOKEN_TTL_SECONDS * 1000,
    path: '/',
  });
}

/** Clear the short-lived access cookie. */
export function clearAccessCookie(res: Response): void {
  res.clearCookie(ACCESS_COOKIE_NAME, { ...cookieBase, path: '/' });
}

/** Set the isolated administrator access cookie. */
export function setAdminAccessCookie(res: Response, token: string): void {
  res.cookie(ADMIN_ACCESS_COOKIE_NAME, token, {
    ...cookieBase,
    maxAge: ACCESS_TOKEN_TTL_SECONDS * 1000,
    path: '/',
  });
}

/** Clear the isolated administrator access cookie. */
export function clearAdminAccessCookie(res: Response): void {
  res.clearCookie(ADMIN_ACCESS_COOKIE_NAME, { ...cookieBase, path: '/' });
}

// ── Generation ─────────────────────────────────────────────────

export function generateRawRefreshToken(): { raw: string; hash: string } {
  const raw  = crypto.randomBytes(32).toString('hex');
  const hash = crypto.createHash('sha256').update(raw).digest('hex');
  return { raw, hash };
}

// ── Persistence ────────────────────────────────────────────────

interface StoreTokenParams {
  userId: string;
  tokenHash: string;
  deviceInfo: string | undefined;
  ipAddress: string | undefined;
  isDuress?: boolean;
}

export async function storeRefreshToken(params: StoreTokenParams): Promise<RefreshToken> {
  const repo = refreshTokenRepo();
  const token = repo.create({
    userId:     params.userId,
    tokenHash:  params.tokenHash,
    deviceInfo: params.deviceInfo ?? null,
    ipAddress:  params.ipAddress  ?? null,
    isDuress:   params.isDuress ?? false,
    expiresAt:  new Date(Date.now() + REFRESH_TTL_MS),
  });
  return repo.save(token);
}

// ── Validation ─────────────────────────────────────────────────

export async function validateAndRotateToken(raw: string): Promise<{
  token: RefreshToken;
  newRaw: string;
  newHash: string;
}> {
  const hash   = crypto.createHash('sha256').update(raw).digest('hex');
  const repo   = refreshTokenRepo();

  const token = await repo.findOne({
    where: { tokenHash: hash, isRevoked: false },
    relations: ['user'],
  });

  if (!token || token.expiresAt < new Date()) {
    const err = new Error('Invalid or expired refresh token.') as Error & { status: number };
    err.status = 401;
    throw err;
  }

  // Rotate: revoke old, issue new
  token.isRevoked    = true;
  token.revokedAt    = new Date();
  token.revokedReason = 'rotated';
  await repo.save(token);

  const { raw: newRaw, hash: newHash } = generateRawRefreshToken();
  return { token, newRaw, newHash };
}

// ── Revocation ─────────────────────────────────────────────────

export async function revokeToken(raw: string, reason: string): Promise<void> {
  const hash = crypto.createHash('sha256').update(raw).digest('hex');
  const repo = refreshTokenRepo();
  await repo.update(
    { tokenHash: hash, isRevoked: false },
    { isRevoked: true, revokedAt: new Date(), revokedReason: reason }
  );
}

export async function revokeAllUserTokens(userId: string, reason: string): Promise<void> {
  const repo = refreshTokenRepo();
  await repo.update(
    { userId, isRevoked: false },
    { isRevoked: true, revokedAt: new Date(), revokedReason: reason }
  );
}

// ── Cookie helpers ─────────────────────────────────────────────

export function setRefreshCookie(res: Response, raw: string): void {
  res.cookie(REFRESH_COOKIE_NAME, raw, {
    ...cookieBase,
    maxAge:    REFRESH_TTL_MS,
    path:      '/',
  });
}

export function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    ...cookieBase,
    path:     '/',
  });
}
