/** Cookie-bound CSRF protection for browser and native cookie sessions. */
import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { env } from '../config/env.js';
import { ACCESS_COOKIE_NAME, ADMIN_ACCESS_COOKIE_NAME } from '../services/token.service.js';

export const CSRF_COOKIE_NAME = 'srf_csrf';
export const CSRF_HEADER_NAME = 'x-csrf-token';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Create a CSRF token and set the same-site proof cookie. */
export function issueCsrfToken(res: Response): string {
  const token = crypto.randomBytes(32).toString('base64url');
  res.cookie(CSRF_COOKIE_NAME, token, {
    httpOnly: false,
    secure: !env.isDev,
    sameSite: 'strict',
    path: '/',
  });
  return token;
}

function equalToken(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Reject cross-origin or missing double-submit proofs on authenticated writes. */
export function csrfProtection(req: Request, _res: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(req.method)) {
    next();
    return;
  }

  // Native requests are not vulnerable to browser CSRF. This header is not
  // permitted by CORS, so cross-origin browser JavaScript cannot set it.
  if (req.get('x-saferoam-client') === 'android' && !req.get('origin')) {
    next();
    return;
  }

  const authenticated = Boolean(
    req.cookies?.[ACCESS_COOKIE_NAME] || req.cookies?.[ADMIN_ACCESS_COOKIE_NAME]
  );
  if (!authenticated) {
    next();
    return;
  }

  const origin = req.headers.origin;
  if (origin && !env.ALLOWED_ORIGINS.includes(origin)) {
    next(Object.assign(new Error('Request origin is not allowed.'), { status: 403 }));
    return;
  }

  const cookie = req.cookies?.[CSRF_COOKIE_NAME] as string | undefined;
  const header = req.headers[CSRF_HEADER_NAME] as string | undefined;
  if (!cookie || !header || !equalToken(cookie, header)) {
    next(Object.assign(new Error('CSRF token is missing or invalid.'), { status: 403 }));
    return;
  }

  next();
}
