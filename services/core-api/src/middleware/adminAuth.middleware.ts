/**
 * src/middleware/adminAuth.middleware.ts
 *
 * RS256 cookie authentication middleware for administrative endpoints.
 * Verifies signatures using RS256 and retrieves the AdminUser session.
 */

import type { Request, Response, NextFunction } from 'express';
import { AppDataSource } from '../config/data-source.js';
import { AdminUser, type AdminRole } from '../entities/AdminUser.js';
import { verifyAccessToken } from '../utils/jwt.js';
import { ADMIN_ACCESS_COOKIE_NAME } from '../services/token.service.js';

function httpError(status: number, message: string): Error & { status: number } {
  return Object.assign(new Error(message), { status });
}

export async function adminAuthMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = req.cookies?.[ADMIN_ACCESS_COOKIE_NAME] as string | undefined;
    if (!token?.trim()) {
      next(httpError(401, 'Admin authentication cookie is missing or expired.'));
      return;
    }

    // Verify RS256 token
    const payload = verifyAccessToken(token);

    // Fetch AdminUser from database
    const admin = await AppDataSource
      .getRepository(AdminUser)
      .findOne({
        where: { id: payload.sub },
        select: { id: true, email: true, name: true, role: true, isActive: true },
      });

    if (!admin) {
      next(httpError(401, 'Admin account associated with this token does not exist.'));
      return;
    }

    if (!admin.isActive) {
      next(httpError(403, 'Your admin account is currently inactive. Please contact support.'));
      return;
    }

    // Attach to request
    req.admin = {
      id: admin.id,
      email: admin.email,
      name: admin.name,
      role: admin.role,
      isActive: admin.isActive,
    };

    next();
  } catch (err) {
    next(err); // JWT verification errors mapped to 401 in global handler
  }
}

/**
 * Role-Based Access Control (RBAC) guard.
 * Checks if the authenticated admin has one of the allowed roles.
 */
export function requireRole(allowedRoles: AdminRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.admin) {
      next(httpError(401, 'Authentication required.'));
      return;
    }

    if (!allowedRoles.includes(req.admin.role)) {
      next(httpError(403, `Access denied. Requires role: ${allowedRoles.join(' or ')}`));
      return;
    }

    next();
  };
}
