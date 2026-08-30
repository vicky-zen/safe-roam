/**
 * src/utils/jwt.ts
 *
 * RS256 JWT helpers — sign and verify access tokens.
 *
 * Architecture Mandates:
 *   - RS256 asymmetric signing.  Private key signs; public key verifies.
 *     The private key NEVER leaves the server process.
 *   - Access tokens are SHORT-LIVED (default 15 min).
 *   - The `is_duress` claim must be present in every token — server code reads
 *     it on mount to decide whether to fire a silent background alert.
 *   - Tokens carry only the minimum claims needed (sub, email, name,
 *     is_duress, iat, exp).  No sensitive PII beyond email.
 */

import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import type { AccessTokenPayload } from '../types/auth.types.js';

/** Access token TTL in seconds (parsed from e.g. "15m") */
function parseTtlSeconds(expiry: string): number {
  const match = expiry.match(/^(\d+)([smhd])$/);
  if (!match) return 900; // fallback: 15 min
  const value = parseInt(match[1] as string, 10);
  const unit = match[2] as string;
  const multipliers: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };
  return value * (multipliers[unit] ?? 60);
}

export const ACCESS_TOKEN_TTL_SECONDS = parseTtlSeconds(env.JWT_ACCESS_EXPIRY);

/**
 * Sign a new RS256 access token.
 *
 * @param payload  - Caller provides sub, email, name, is_duress.
 *                   iat and exp are injected by jsonwebtoken.
 */
export function signAccessToken(payload: AccessTokenPayload): string {
  return jwt.sign(
    {
      sub: payload.sub,
      email: payload.email,
      name: payload.name,
      is_duress: payload.is_duress,
    },
    env.JWT_PRIVATE_KEY,
    {
      algorithm: 'RS256',
      // Use numeric seconds — avoids @types/jsonwebtoken ms.StringValue brand requirement
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
      issuer: 'saferoam-api',
      audience: 'saferoam-client',
    }
  );
}

/**
 * Verify and decode an RS256 access token.
 * Throws `JsonWebTokenError` or `TokenExpiredError` on failure —
 * caught by the global errorHandler middleware.
 */
export function verifyAccessToken(token: string): AccessTokenPayload {
  const decoded = jwt.verify(token, env.JWT_PUBLIC_KEY, {
    algorithms: ['RS256'],
    issuer: 'saferoam-api',
    audience: 'saferoam-client',
  });

  // jwt.verify returns string | JwtPayload; we narrow to our shape
  if (typeof decoded === 'string') {
    throw new Error('Unexpected string JWT payload');
  }

  return {
    sub: decoded['sub'] as string,
    email: decoded['email'] as string,
    name: decoded['name'] as string,
    is_duress: Boolean(decoded['is_duress']),
  };
}
