/**
 * src/middleware/auth.middleware.ts
 *
 * JWT Bearer-token authentication middleware.
 *
 * Algorithm:
 *   1. Extract the Bearer token from the Authorization header.
 *   2. Verify signature + expiry with the RS256 public key.
 *   3. Load the User record from the DB via Repository<User> to
 *      confirm the account still exists and is not suspended.
 *      (Token could be valid but account suspended after issuance.)
 *   4. Attach the lightweight user projection to req.user.
 *
 * Error propagation:
 *   - 401 — missing header / invalid token / expired / user not found
 *   - 403 — account suspended
 *   All errors are forwarded to the global errorHandler middleware.
 *
 * Usage:
 *   import { authMiddleware } from '../middleware/auth.middleware.js';
 *   router.use(authMiddleware);
 *   router.get('/', authMiddleware, handler);
 */

import type { Request, Response, NextFunction } from 'express';
import { AppDataSource } from '../config/data-source.js';
import { User } from '../entities/User.js';
import { verifyAccessToken } from '../utils/jwt.js';

// ── Typed HTTP error helper ────────────────────────────────────

function httpError(status: number, message: string): Error & { status: number } {
  return Object.assign(new Error(message), { status });
}

// ── Middleware ─────────────────────────────────────────────────

export async function authMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    // ── 1. Extract Bearer token ──────────────────────────────────
    const authHeader = req.headers['authorization'];

    if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
      next(httpError(401, 'Authorization header is missing or malformed. Expected: Bearer <token>'));
      return;
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      next(httpError(401, 'Bearer token is empty.'));
      return;
    }

    // ── 2. Verify RS256 signature + expiry ───────────────────────
    // verifyAccessToken() throws JsonWebTokenError or TokenExpiredError
    // which are caught by the global errorHandler and mapped to 401.
    const payload = verifyAccessToken(token);

    // ── 3. Load user from DB ─────────────────────────────────────
    // We never trust cached token state alone — we verify the account
    // is still active on every request to protected routes.
    const user = await AppDataSource
      .getRepository(User)
      .findOne({
        where:  { id: payload.sub },
        select: { id: true, email: true, name: true, isSuspended: true },
      });

    if (!user) {
      next(httpError(401, 'User account associated with this token no longer exists.'));
      return;
    }

    if (user.isSuspended) {
      next(httpError(403, 'Your account has been suspended. Please contact support.'));
      return;
    }

    // ── 4. Attach to request ─────────────────────────────────────
    req.user = {
      id:          user.id,
      email:       user.email,
      name:        user.name,
      isSuspended: user.isSuspended,
    };

    next();
  } catch (err) {
    next(err); // JWT errors forwarded to global handler → 401
  }
}

import { AdminUser } from '../entities/AdminUser.js';
import { Role } from '../entities/Role.js';
import { redisConnection } from '../config/redis.js';

export function requirePermission(permissionName: string) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.id || req.admin?.id;
      if (!userId) {
        next(httpError(401, 'Authentication required.'));
        return;
      }

      // Check cache first
      const cacheKey = `user_perms:${userId}`;
      let permissions: string[] = [];

      try {
        if (redisConnection) {
          const cached = await redisConnection.get(cacheKey);
          if (cached) {
            permissions = JSON.parse(cached);
          }
        }
      } catch (cacheErr) {
        // Fallback to DB if Redis fails
      }

      if (permissions.length === 0) {
        const isUser = !!req.user;
        let roleId: string | null = null;

        if (isUser) {
          const user = await AppDataSource.getRepository(User).findOne({
            where: { id: userId },
            select: { roleId: true },
          });
          roleId = user?.roleId ?? null;
        } else {
          const admin = await AppDataSource.getRepository(AdminUser).findOne({
            where: { id: userId },
            select: { roleId: true },
          });
          roleId = admin?.roleId ?? null;
        }

        if (roleId) {
          const role = await AppDataSource.getRepository(Role).findOne({
            where: { id: roleId },
            relations: ['permissions'],
          });
          if (role) {
            permissions = role.permissions.map((p) => p.name);
            // Cache permissions for 5 minutes
            try {
              if (redisConnection) {
                await redisConnection.setex(cacheKey, 300, JSON.stringify(permissions));
              }
            } catch (cacheErr) {
              // Ignore cache write failures
            }
          }
        }
      }

      const hasPerm = permissions.includes(permissionName);
      if (!hasPerm) {
        next(httpError(403, `Access denied. Requires permission: ${permissionName}`));
        return;
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}
