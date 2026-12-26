import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  alerts,
  authSessions,
  contacts,
  DEFAULT_USER_PREFERENCES,
  describeUserAgent,
  hashPassword,
  resetTokens,
  sessions,
  userSessions,
  usersByEmail,
  usersById,
} from '../store.ts';
import {
  getAuthenticatedUser,
  getLockoutRetryAfter,
  loginFailureTracker,
  parseCookies,
  readJsonBody,
  recordFailedLoginAttempt,
  revokeAllUserSessions,
  sendJson,
  setCsrfCookie,
  setSessionCookie,
  timingSafeStrEqual,
  timingSafeVerifyPassword,
} from '../http.ts';
import type { StoredUser } from '../types.ts';

export async function handleAuthAndCsrf(
  req: IncomingMessage,
  res: ServerResponse,
  method: string,
  pathname: string
): Promise<boolean> {
  // ── Auth & CSRF ─────────────────────────────────────────────
  if (method === 'GET' && pathname === '/auth/csrf') {
    const csrfToken = crypto.randomBytes(24).toString('hex');
    setCsrfCookie(req, res, csrfToken);
    sendJson(res, 200, { success: true, status: 200, data: { csrfToken } });
    return true;
  }

  // Enforce Origin match & double-submit CSRF on state-changing routes
  const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(method);
  if (isMutation) {
    const originHeader = req.headers.origin;
    const hostHeader = req.headers.host;
    if (originHeader && hostHeader) {
      try {
        const originHost = new URL(originHeader).host;
        if (originHost !== hostHeader) {
          sendJson(res, 403, { success: false, message: 'Untrusted cross-origin request.' });
          return true;
        }
      } catch {
        sendJson(res, 403, { success: false, message: 'Invalid Origin header.' });
        return true;
      }
    }

    const cookies = parseCookies(req);
    const headerCsrf = req.headers['x-csrf-token'];
    const cookieCsrf = cookies['sr_csrf'];
    if (
      typeof headerCsrf !== 'string' ||
      typeof cookieCsrf !== 'string' ||
      headerCsrf.length < 16 ||
      !timingSafeStrEqual(headerCsrf, cookieCsrf)
    ) {
      sendJson(res, 403, { success: false, message: 'Missing or invalid CSRF token.' });
      return true;
    }
  }

  if (method === 'POST' && pathname === '/auth/register') {
    const body = await readJsonBody(req);
    const name = String(body.name ?? '').trim();
    const email = String(body.email ?? '').trim().toLowerCase();
    const phone = String(body.phone ?? '').trim();
    const password = String(body.password ?? '');
    if (!name || !email || !phone || !password) {
      sendJson(res, 400, { success: false, message: 'All registration fields are required.' });
      return true;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      sendJson(res, 400, { success: false, message: 'A valid email address is required.' });
      return true;
    }
    if (password.length < 8 || !/[A-Z]/.test(password) || !/[0-9]/.test(password)) {
      sendJson(res, 400, {
        success: false,
        message: 'Password must be at least 8 characters and include an uppercase letter and a number.',
      });
      return true;
    }
    if (!body.termsAccepted || !body.privacyAccepted) {
      sendJson(res, 400, { success: false, message: 'You must accept the Terms and Privacy Policy.' });
      return true;
    }
    if (usersByEmail.has(email)) {
      sendJson(res, 409, { success: false, message: 'An account with this email already exists.' });
      return true;
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const nowIso = new Date().toISOString();
    const user: StoredUser = {
      id: crypto.randomUUID(),
      name,
      email,
      phone,
      passwordSalt: salt,
      passwordHash: hashPassword(password, salt),
      duressSalt: null,
      duressHash: null,
      emailVerified: false,
      emailVerifiedAt: null,
      phoneVerified: false,
      phoneVerifiedAt: null,
      notificationPreferences: { ...DEFAULT_USER_PREFERENCES.notifications },
      privacyPreferences: { ...DEFAULT_USER_PREFERENCES.privacy },
      deletionRequestedAt: null,
      deletionScheduledFor: null,
      deletionFinalizedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    usersByEmail.set(email, user);
    usersById.set(user.id, user);
    sendJson(res, 201, {
      success: true,
      data: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        hasDuressPassword: false,
        emailVerified: false,
        phoneVerified: false,
      },
    });
    return true;
  }

  if (method === 'POST' && pathname === '/auth/login') {
    const body = await readJsonBody(req);
    const email = String(body.email ?? '').trim().toLowerCase();
    const password = String(body.password ?? '');

    const retryAfter = getLockoutRetryAfter(email);
    if (retryAfter !== null) {
      res.setHeader('Retry-After', String(retryAfter));
      sendJson(res, 429, {
        success: false,
        message: 'Too many failed login attempts. Account temporarily locked for security.',
      });
      return true;
    }

    const user = usersByEmail.get(email);
    if (!user || user.deletionFinalizedAt) {
      // Constant-work decoy scrypt to resist email enumeration via response timing
      hashPassword(password, '0000000000000000');
      recordFailedLoginAttempt(email);
      sendJson(res, 401, { success: false, message: 'Invalid email or password.' });
      return true;
    }

    const normalMatch = timingSafeVerifyPassword(password, user.passwordSalt, user.passwordHash);
    const duressSalt = user.duressSalt ?? user.passwordSalt;
    const duressMatch = timingSafeVerifyPassword(password, duressSalt, user.duressHash);
    if (!normalMatch && !duressMatch) {
      recordFailedLoginAttempt(email);
      sendJson(res, 401, { success: false, message: 'Invalid email or password.' });
      return true;
    }

    const nowMs = Date.now();
    if (user.deletionScheduledFor && Date.parse(user.deletionScheduledFor) <= nowMs) {
      sendJson(res, 401, { success: false, message: 'This account has been scheduled for final deletion.' });
      return true;
    }

    let deletionCanceled = false;
    if (normalMatch && user.deletionScheduledFor && Date.parse(user.deletionScheduledFor) > nowMs) {
      user.deletionRequestedAt = null;
      user.deletionScheduledFor = null;
      user.updatedAt = new Date(nowMs).toISOString();
      deletionCanceled = true;
    }

    loginFailureTracker.delete(email);
    if (!normalMatch && duressMatch) {
      alerts.unshift({
        id: crypto.randomUUID(),
        userId: user.id,
        userName: user.name,
        sessionId: null,
        alertType: 'duress_login',
        severity: 'critical',
        status: 'active',
        lastLat: null,
        lastLng: null,
        responseToken: crypto.randomBytes(16).toString('hex'),
        createdAt: new Date(nowMs).toISOString(),
        isRead: false,
      });
    }
    const token = crypto.randomBytes(32).toString('hex');
    const jti = crypto.randomUUID();
    const nowIso = new Date(nowMs).toISOString();
    authSessions.set(token, user.id);
    userSessions.set(jti, {
      jti,
      token,
      userId: user.id,
      deviceLabel: describeUserAgent(typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined),
      ipAddress:
        (typeof req.headers['x-forwarded-for'] === 'string' ? req.headers['x-forwarded-for'].split(',')[0]?.trim() : null) ||
        req.socket?.remoteAddress ||
        null,
      createdAt: nowIso,
      lastSeenAt: nowIso,
      expiresAt: new Date(nowMs + 7 * 86_400_000).toISOString(),
      revokedAt: null,
    });
    setSessionCookie(req, res, token);
    sendJson(res, 200, {
      success: true,
      data: {
        ...(deletionCanceled ? { deletionCanceled: true } : {}),
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          hasDuressPassword: Boolean(user.duressHash),
          emailVerified: Boolean(user.emailVerified),
          phoneVerified: Boolean(user.phoneVerified),
        },
      },
    });
    return true;
  }

  if (method === 'POST' && pathname === '/auth/password/forgot') {
    const body = await readJsonBody(req);
    const email = String(body.email ?? '').trim().toLowerCase();
    const user = usersByEmail.get(email);
    let resetTokenPreview: string | undefined;
    if (user) {
      const token = crypto.randomBytes(24).toString('hex');
      resetTokens.set(token, { userId: user.id, expiresAt: Date.now() + 30 * 60_000 });
      if (process.env.NODE_ENV !== 'production') {
        resetTokenPreview = token;
      }
    }
    sendJson(res, 200, {
      success: true,
      data: {
        message: 'If an account matches that email, password reset instructions have been sent.',
        ...(resetTokenPreview ? { resetTokenPreview } : {}),
      },
    });
    return true;
  }

  if (method === 'POST' && pathname === '/auth/password/reset') {
    const body = await readJsonBody(req);
    const token = String(body.token ?? '').trim();
    const newPassword = String(body.newPassword ?? '');
    if (newPassword.length < 8 || !/[A-Z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      sendJson(res, 400, { success: false, message: 'New password must be at least 8 characters and include an uppercase letter and a number.' });
      return true;
    }
    const record = resetTokens.get(token);
    if (!record || record.expiresAt < Date.now()) {
      sendJson(res, 400, { success: false, message: 'Password reset token is invalid or has expired.' });
      return true;
    }
    const user = usersById.get(record.userId);
    if (user) {
      const nextSalt = crypto.randomBytes(16).toString('hex');
      user.passwordSalt = nextSalt;
      user.passwordHash = hashPassword(newPassword, nextSalt);
      user.duressSalt = null;
      user.duressHash = null;
      revokeAllUserSessions(user.id);
      loginFailureTracker.delete(user.email);
    }
    resetTokens.delete(token);
    sendJson(res, 200, { success: true, data: { reset: true } });
    return true;
  }

  if (method === 'POST' && pathname === '/auth/refresh') {
    const user = getAuthenticatedUser(req);
    if (!user) {
      sendJson(res, 401, { success: false, message: 'Session expired.' });
      return true;
    }
    const cookies = parseCookies(req);
    const oldToken = cookies['sr_session'];
    if (oldToken) {
      authSessions.delete(oldToken);
      for (const s of userSessions.values()) {
        if (s.token === oldToken && !s.revokedAt) s.revokedAt = new Date().toISOString();
      }
    }
    const rotated = crypto.randomBytes(32).toString('hex');
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    authSessions.set(rotated, user.id);
    const newJti = crypto.randomUUID();
    userSessions.set(newJti, {
      jti: newJti,
      token: rotated,
      userId: user.id,
      deviceLabel: describeUserAgent(typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : undefined),
      ipAddress:
        (typeof req.headers['x-forwarded-for'] === 'string' ? req.headers['x-forwarded-for'].split(',')[0]?.trim() : null) ||
        req.socket?.remoteAddress ||
        null,
      createdAt: nowIso,
      lastSeenAt: nowIso,
      expiresAt: new Date(nowMs + 7 * 86_400_000).toISOString(),
      revokedAt: null,
    });
    setSessionCookie(req, res, rotated);
    sendJson(res, 200, { success: true, data: { refreshed: true } });
    return true;
  }

  if (method === 'POST' && pathname === '/auth/logout') {
    const cookies = parseCookies(req);
    const oldToken = cookies['sr_session'];
    if (oldToken) {
      authSessions.delete(oldToken);
      for (const s of userSessions.values()) {
        if (s.token === oldToken && !s.revokedAt) s.revokedAt = new Date().toISOString();
      }
    }
    setSessionCookie(req, res, null);
    sendJson(res, 200, { success: true, data: { ok: true } });
    return true;
  }

  return false;
}
