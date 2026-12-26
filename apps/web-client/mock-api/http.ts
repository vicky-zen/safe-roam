import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { adminAuditLogs, adminsById, allocateAuditId, authSessions, adminSessions, hashPassword, userSessions, usersById } from './store.ts';
import type { StoredAdmin, StoredUser } from './types.ts';

export function parseCookies(req: IncomingMessage): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const result: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    result[key] = decodeURIComponent(val);
  }
  return result;
}

export function isHttpsRequest(req: IncomingMessage): boolean {
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.includes('https')) return true;
  const origin = req.headers.origin ?? req.headers.referer ?? '';
  return origin.startsWith('https://');
}

export function setSessionCookie(req: IncomingMessage, res: ServerResponse, token: string | null): void {
  const https = isHttpsRequest(req);
  const sameSite = https ? 'SameSite=None; Secure' : 'SameSite=Lax';
  if (!token) {
    res.setHeader('Set-Cookie', `sr_session=; Path=/; HttpOnly; Max-Age=0; ${sameSite}`);
    return;
  }
  res.setHeader('Set-Cookie', `sr_session=${encodeURIComponent(token)}; Path=/; HttpOnly; Max-Age=604800; ${sameSite}`);
}

export function setAdminSessionCookie(req: IncomingMessage, res: ServerResponse, token: string | null): void {
  const https = isHttpsRequest(req);
  const sameSite = https ? 'SameSite=None; Secure' : 'SameSite=Lax';
  if (!token) {
    res.setHeader('Set-Cookie', `sr_admin_session=; Path=/; HttpOnly; Max-Age=0; ${sameSite}`);
    return;
  }
  res.setHeader(
    'Set-Cookie',
    `sr_admin_session=${encodeURIComponent(token)}; Path=/; HttpOnly; Max-Age=28800; ${sameSite}`
  );
}

export function getAuthenticatedAdmin(req: IncomingMessage): StoredAdmin | null {
  const cookies = parseCookies(req);
  const token = cookies['sr_admin_session'];
  if (!token) return null;
  const adminId = adminSessions.get(token);
  if (!adminId) return null;
  return adminsById.get(adminId) ?? null;
}

export function recordAdminAudit(admin: StoredAdmin, action: string, target: string | null, targetId: string | null): void {
  adminAuditLogs.unshift({
    id: allocateAuditId(),
    action,
    actionTarget: target,
    actionTargetId: targetId,
    createdAt: new Date().toISOString(),
    admin: { id: admin.id, name: admin.name, email: admin.email },
  });
}

export function setCsrfCookie(req: IncomingMessage, res: ServerResponse, token: string): void {
  const https = isHttpsRequest(req);
  const sameSite = https ? 'SameSite=None; Secure' : 'SameSite=Lax';
  res.setHeader('Set-Cookie', `sr_csrf=${encodeURIComponent(token)}; Path=/; Max-Age=86400; ${sameSite}`);
}

export function timingSafeStrEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function timingSafeVerifyPassword(password: string, salt: string, expectedHex: string | null): boolean {
  const derivedHex = hashPassword(password, salt);
  if (!expectedHex) {
    // Keep constant work even when duress hash is absent
    return false;
  }
  return timingSafeStrEqual(derivedHex, expectedHex);
}

export const MAX_JSON_BODY_BYTES = 262_144; // 256 KiB
export const MAX_UPLOAD_BODY_BYTES = 10 * 1024 * 1024; // 10 MiB
export const ALLOWED_UPLOAD_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'audio/mpeg',
  'audio/mp4',
  'audio/webm',
  'audio/ogg',
  'audio/wav',
  'video/mp4',
  'video/webm',
  'application/pdf',
  'application/octet-stream',
]);

export class MockPayloadTooLargeError extends Error {
  public readonly statusCode = 413;
  constructor(message = 'Request payload exceeds maximum allowed size.') {
    super(message);
  }
}

export const loginFailureTracker = new Map<string, { attempts: number[]; lockedUntil: number }>();
export const MAX_LOGIN_FAILURES = 5;
export const LOGIN_WINDOW_MS = 15 * 60_000;
export const LOGIN_LOCKOUT_MS = 15 * 60_000;

export function getLockoutRetryAfter(email: string): number | null {
  const entry = loginFailureTracker.get(email);
  if (!entry) return null;
  const now = Date.now();
  if (entry.lockedUntil > now) {
    return Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000));
  }
  entry.attempts = entry.attempts.filter((t) => now - t < LOGIN_WINDOW_MS);
  if (entry.attempts.length === 0) loginFailureTracker.delete(email);
  return null;
}

export function recordFailedLoginAttempt(email: string): void {
  const now = Date.now();
  const entry = loginFailureTracker.get(email) ?? { attempts: [], lockedUntil: 0 };
  entry.attempts = entry.attempts.filter((t) => now - t < LOGIN_WINDOW_MS);
  entry.attempts.push(now);
  if (entry.attempts.length >= MAX_LOGIN_FAILURES) {
    entry.lockedUntil = now + LOGIN_LOCKOUT_MS;
  }
  loginFailureTracker.set(email, entry);
}

export function revokeAllUserSessions(userId: string): void {
  const nowIso = new Date().toISOString();
  for (const [token, uid] of authSessions.entries()) {
    if (uid === userId) authSessions.delete(token);
  }
  for (const session of userSessions.values()) {
    if (session.userId === userId && !session.revokedAt) {
      session.revokedAt = nowIso;
    }
  }
}

export function getCurrentSessionJti(req: IncomingMessage): string | null {
  const cookies = parseCookies(req);
  const token = cookies['sr_session'];
  if (!token) return null;
  for (const session of userSessions.values()) {
    if (session.token === token && !session.revokedAt) {
      return session.jti;
    }
  }
  return null;
}

export function getAuthenticatedUser(req: IncomingMessage): StoredUser | null {
  const cookies = parseCookies(req);
  const token = cookies['sr_session'];
  if (!token) return null;
  const userId = authSessions.get(token);
  if (!userId) return null;
  const user = usersById.get(userId) ?? null;
  if (!user || user.deletionScheduledFor || user.deletionFinalizedAt) return null;
  for (const session of userSessions.values()) {
    if (session.token === token) {
      if (session.revokedAt || Date.parse(session.expiresAt) <= Date.now()) return null;
      session.lastSeenAt = new Date().toISOString();
      break;
    }
  }
  return user;
}

export function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  res.end(JSON.stringify(payload));
}

export async function readBody(req: IncomingMessage, maxBytes = MAX_JSON_BODY_BYTES): Promise<Buffer> {
  const declaredLen = Number(req.headers['content-length'] ?? 0);
  if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
    req.resume();
    throw new MockPayloadTooLargeError();
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
    total += buf.length;
    if (total > maxBytes) {
      req.resume();
      throw new MockPayloadTooLargeError();
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

export async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const raw = await readBody(req, MAX_JSON_BODY_BYTES);
  if (!raw.length) return {};
  try {
    return JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
  } catch {
    return {};
  }
}
