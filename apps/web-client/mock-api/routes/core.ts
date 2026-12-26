import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  activePqcKeys,
  alerts,
  authSessions,
  checkins,
  contacts,
  DATA_RETENTION_POLICY,
  decryptPqcEnvelope,
  evidenceEntries,
  hashPassword,
  normalizePreferences,
  processedPingKeys,
  processedSosKeys,
  sessions,
  uploads,
  userSessions,
  verificationCodes,
  zones,
  zoneVotes,
} from '../store.ts';
import {
  ALLOWED_UPLOAD_MIMES,
  getAuthenticatedUser,
  getCurrentSessionJti,
  MAX_UPLOAD_BODY_BYTES,
  readBody,
  readJsonBody,
  revokeAllUserSessions,
  sendJson,
  setSessionCookie,
  timingSafeStrEqual,
  timingSafeVerifyPassword,
} from '../http.ts';
import type { StoredAlert, StoredCheckin, StoredContact, StoredEvidence, StoredSession, StoredZone } from '../types.ts';

export async function handleCoreRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  method: string,
  pathname: string,
  parsedUrl: URL
): Promise<void> {
  // ── Authenticated routes ────────────────────────────────────
  const user = getAuthenticatedUser(req);
  if (!user) {
    sendJson(res, 401, { success: false, message: 'Authentication required.' });
    return;
  }

  if (method === 'GET' && pathname === '/users/me') {
    const prefs = normalizePreferences({
      notifications: user.notificationPreferences,
      privacy: user.privacyPreferences,
    });
    sendJson(res, 200, {
      success: true,
      data: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        hasDuressPassword: Boolean(user.duressHash),
        emailVerified: Boolean(user.emailVerified),
        emailVerifiedAt: user.emailVerifiedAt ?? null,
        phoneVerified: Boolean(user.phoneVerified),
        phoneVerifiedAt: user.phoneVerifiedAt ?? null,
        notificationPreferences: prefs.notifications,
        privacyPreferences: prefs.privacy,
        deletionScheduledFor: user.deletionScheduledFor ?? null,
      },
    });
    return;
  }

  if (method === 'POST' && pathname === '/users/verification/request') {
    const body = await readJsonBody(req);
    const channel = body.channel === 'email' || body.channel === 'phone' ? body.channel : null;
    if (!channel) {
      sendJson(res, 400, { success: false, message: 'channel must be email or phone.' });
      return;
    }
    const target = channel === 'email' ? user.email : user.phone;
    if (!target) {
      sendJson(res, 400, { success: false, message: `No ${channel} address is configured on this account.` });
      return;
    }
    const alreadyVerified = channel === 'email' ? Boolean(user.emailVerified) : Boolean(user.phoneVerified);
    if (alreadyVerified) {
      sendJson(res, 200, { success: true, data: { channel, target, alreadyVerified: true, sent: false } });
      return;
    }
    const nowMs = Date.now();
    const recent = [...verificationCodes.values()]
      .filter((v) => v.userId === user.id && v.channel === channel)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    if (recent && nowMs - Date.parse(recent.createdAt) < 60_000) {
      sendJson(res, 429, {
        success: false,
        message: `Please wait a moment before requesting another ${channel} verification code.`,
      });
      return;
    }
    const code = String(crypto.randomInt(100000, 1000000));
    const expiresAt = new Date(nowMs + 10 * 60_000).toISOString();
    const id = crypto.randomUUID();
    const codeHash = crypto.createHash('sha256').update(`${user.id}:${channel}:${code}`).digest('hex');
    verificationCodes.set(id, {
      id,
      userId: user.id,
      channel,
      target,
      codeHash,
      attempts: 0,
      maxAttempts: 5,
      expiresAt,
      consumedAt: null,
      createdAt: new Date(nowMs).toISOString(),
    });
    const isProd = process.env.NODE_ENV === 'production';
    sendJson(res, 200, {
      success: true,
      data: {
        channel,
        target,
        alreadyVerified: false,
        sent: true,
        expiresAt,
        ...(!isProd ? { devCodePreview: code } : {}),
      },
    });
    return;
  }

  if (method === 'POST' && pathname === '/users/verification/confirm') {
    const body = await readJsonBody(req);
    const channel = body.channel === 'email' || body.channel === 'phone' ? body.channel : null;
    const code = String(body.code ?? '').trim();
    if (!channel || !/^\d{6}$/.test(code)) {
      sendJson(res, 400, { success: false, message: 'Provide a valid channel and 6-digit verification code.' });
      return;
    }
    const latest = [...verificationCodes.values()]
      .filter((v) => v.userId === user.id && v.channel === channel)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    if (!latest || latest.consumedAt) {
      sendJson(res, 400, { success: false, message: `No active ${channel} verification code found. Request a new code.` });
      return;
    }
    const nowMs = Date.now();
    if (Date.parse(latest.expiresAt) <= nowMs) {
      sendJson(res, 400, { success: false, message: 'This verification code has expired. Request a new code.' });
      return;
    }
    if (latest.attempts >= latest.maxAttempts) {
      sendJson(res, 429, { success: false, message: 'Too many invalid verification attempts. Request a new code.' });
      return;
    }
    const actualHash = crypto.createHash('sha256').update(`${user.id}:${channel}:${code}`).digest('hex');
    if (!timingSafeStrEqual(latest.codeHash, actualHash)) {
      latest.attempts += 1;
      sendJson(res, 400, { success: false, message: 'Invalid verification code.' });
      return;
    }
    const verifiedAt = new Date(nowMs).toISOString();
    latest.consumedAt = verifiedAt;
    if (channel === 'email') {
      user.emailVerified = true;
      user.emailVerifiedAt = verifiedAt;
    } else {
      user.phoneVerified = true;
      user.phoneVerifiedAt = verifiedAt;
    }
    user.updatedAt = verifiedAt;
    sendJson(res, 200, {
      success: true,
      data: {
        channel,
        verified: true,
        verifiedAt,
        emailVerified: Boolean(user.emailVerified),
        phoneVerified: Boolean(user.phoneVerified),
      },
    });
    return;
  }

  if (method === 'GET' && pathname === '/users/sessions') {
    const currentJti = getCurrentSessionJti(req);
    const nowMs = Date.now();
    const list = [...userSessions.values()]
      .filter((s) => s.userId === user.id && !s.revokedAt && Date.parse(s.expiresAt) > nowMs)
      .sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt))
      .map((s) => ({
        jti: s.jti,
        deviceLabel: s.deviceLabel,
        ipAddress: s.ipAddress,
        createdAt: s.createdAt,
        lastSeenAt: s.lastSeenAt,
        expiresAt: s.expiresAt,
        isCurrent: Boolean(currentJti && s.jti === currentJti),
      }));
    sendJson(res, 200, { success: true, data: list });
    return;
  }

  if (method === 'POST' && pathname === '/users/sessions/revoke-others') {
    const currentJti = getCurrentSessionJti(req);
    if (!currentJti) {
      sendJson(res, 401, { success: false, message: 'Active session token required.' });
      return;
    }
    const nowIso = new Date().toISOString();
    let revokedCount = 0;
    for (const s of userSessions.values()) {
      if (s.userId === user.id && s.jti !== currentJti && !s.revokedAt) {
        s.revokedAt = nowIso;
        authSessions.delete(s.token);
        revokedCount += 1;
      }
    }
    sendJson(res, 200, { success: true, data: { revokedCount } });
    return;
  }

  const userSessionMatch = pathname.match(/^\/users\/sessions\/([^/]+)$/);
  if (method === 'DELETE' && userSessionMatch) {
    const targetJti = decodeURIComponent(userSessionMatch[1]!);
    const session = userSessions.get(targetJti);
    if (!session || session.userId !== user.id || session.revokedAt) {
      sendJson(res, 404, { success: false, message: 'Active session not found.' });
      return;
    }
    const currentJti = getCurrentSessionJti(req);
    const revokedAt = new Date().toISOString();
    session.revokedAt = revokedAt;
    authSessions.delete(session.token);
    if (currentJti === targetJti) {
      setSessionCookie(req, res, null);
    }
    sendJson(res, 200, { success: true, data: { revoked: true, jti: targetJti, revokedAt } });
    return;
  }

  if (method === 'GET' && pathname === '/users/preferences') {
    sendJson(res, 200, {
      success: true,
      data: normalizePreferences({
        notifications: user.notificationPreferences,
        privacy: user.privacyPreferences,
      }),
    });
    return;
  }

  if (method === 'PUT' && pathname === '/users/preferences') {
    const body = await readJsonBody(req);
    const incomingNotif =
      body.notifications && typeof body.notifications === 'object'
        ? (body.notifications as Record<string, unknown>)
        : {};
    const incomingPrivacy =
      body.privacy && typeof body.privacy === 'object' ? (body.privacy as Record<string, unknown>) : {};
    if (
      incomingPrivacy.locationRetentionDays !== undefined &&
      incomingPrivacy.locationRetentionDays !== 30 &&
      incomingPrivacy.locationRetentionDays !== 90 &&
      incomingPrivacy.locationRetentionDays !== 365
    ) {
      sendJson(res, 400, { success: false, message: 'locationRetentionDays must be 30, 90, or 365.' });
      return;
    }
    const current = normalizePreferences({
      notifications: user.notificationPreferences,
      privacy: user.privacyPreferences,
    });
    const updated = normalizePreferences({
      notifications: {
        pushEnabled: typeof incomingNotif.pushEnabled === 'boolean' ? incomingNotif.pushEnabled : current.notifications.pushEnabled,
        smsEnabled: typeof incomingNotif.smsEnabled === 'boolean' ? incomingNotif.smsEnabled : current.notifications.smsEnabled,
        emailEnabled: typeof incomingNotif.emailEnabled === 'boolean' ? incomingNotif.emailEnabled : current.notifications.emailEnabled,
        checkinReminders:
          typeof incomingNotif.checkinReminders === 'boolean'
            ? incomingNotif.checkinReminders
            : current.notifications.checkinReminders,
        safetyAlerts:
          typeof incomingNotif.safetyAlerts === 'boolean'
            ? incomingNotif.safetyAlerts
            : current.notifications.safetyAlerts,
        communityUpdates:
          typeof incomingNotif.communityUpdates === 'boolean'
            ? incomingNotif.communityUpdates
            : current.notifications.communityUpdates,
      },
      privacy: {
        shareLocationWithContactsOnly:
          typeof incomingPrivacy.shareLocationWithContactsOnly === 'boolean'
            ? incomingPrivacy.shareLocationWithContactsOnly
            : current.privacy.shareLocationWithContactsOnly,
        anonymousZoneReports:
          typeof incomingPrivacy.anonymousZoneReports === 'boolean'
            ? incomingPrivacy.anonymousZoneReports
            : current.privacy.anonymousZoneReports,
        telemetryOptIn:
          typeof incomingPrivacy.telemetryOptIn === 'boolean'
            ? incomingPrivacy.telemetryOptIn
            : current.privacy.telemetryOptIn,
        locationRetentionDays:
          (incomingPrivacy.locationRetentionDays as 30 | 90 | 365 | undefined) ?? current.privacy.locationRetentionDays,
      },
    });
    user.notificationPreferences = updated.notifications;
    user.privacyPreferences = updated.privacy;
    user.updatedAt = new Date().toISOString();
    sendJson(res, 200, { success: true, data: updated });
    return;
  }

  if (method === 'GET' && pathname === '/users/export') {
    const currentJti = getCurrentSessionJti(req);
    const exportedAt = new Date().toISOString();
    const prefs = normalizePreferences({
      notifications: user.notificationPreferences,
      privacy: user.privacyPreferences,
    });
    const payload = {
      exportedAt,
      schemaVersion: '1.0',
      profile: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        emailVerified: Boolean(user.emailVerified),
        emailVerifiedAt: user.emailVerifiedAt ?? null,
        phoneVerified: Boolean(user.phoneVerified),
        phoneVerifiedAt: user.phoneVerifiedAt ?? null,
        createdAt: user.createdAt ?? exportedAt,
        updatedAt: user.updatedAt ?? exportedAt,
      },
      preferences: prefs,
      trustedContacts: contacts
        .filter((c) => c.userId === user.id)
        .map((c) => ({
          id: c.id,
          contactName: c.contactName,
          contactPhone: c.contactPhone,
          contactEmail: c.contactEmail,
          priorityLevel: c.priorityLevel,
        })),
      activeSessions: [...userSessions.values()]
        .filter((s) => s.userId === user.id && !s.revokedAt && Date.parse(s.expiresAt) > Date.now())
        .map((s) => ({
          jti: s.jti,
          deviceLabel: s.deviceLabel,
          ipAddress: s.ipAddress,
          createdAt: s.createdAt,
          lastSeenAt: s.lastSeenAt,
          expiresAt: s.expiresAt,
          isCurrent: Boolean(currentJti && s.jti === currentJti),
        })),
      retentionPolicy: DATA_RETENTION_POLICY,
      excludedSecretsNotice:
        'Password hashes, salts, duress credentials, MFA secrets, recovery codes, and session tokens are never included in exports.',
    };
    res.setHeader('Content-Disposition', `attachment; filename="saferoam-export-${exportedAt.slice(0, 10)}.json"`);
    sendJson(res, 200, { success: true, data: payload });
    return;
  }

  if (method === 'POST' && pathname === '/users/delete') {
    const body = await readJsonBody(req);
    const currentPassword = String(body.currentPassword ?? '');
    const confirmation = String(body.confirmation ?? '');
    if (confirmation !== 'DELETE') {
      sendJson(res, 400, { success: false, message: 'Type DELETE to confirm account deletion.' });
      return;
    }
    if (!timingSafeVerifyPassword(currentPassword, user.passwordSalt, user.passwordHash)) {
      sendJson(res, 401, { success: false, message: 'Current password is incorrect.' });
      return;
    }
    const nowMs = Date.now();
    const requestedAt = new Date(nowMs).toISOString();
    const scheduledFor = new Date(nowMs + DATA_RETENTION_POLICY.accountGracePeriodDays * 86_400_000).toISOString();
    user.deletionRequestedAt = requestedAt;
    user.deletionScheduledFor = scheduledFor;
    user.updatedAt = requestedAt;
    revokeAllUserSessions(user.id);
    setSessionCookie(req, res, null);
    sendJson(res, 200, {
      success: true,
      data: {
        scheduled: true,
        requestedAt,
        scheduledFor,
        gracePeriodDays: DATA_RETENTION_POLICY.accountGracePeriodDays,
        cancelableBySignIn: DATA_RETENTION_POLICY.gracePeriodCancelableBySignIn,
        retentionPolicy: DATA_RETENTION_POLICY,
      },
    });
    return;
  }

  if (method === 'PUT' && pathname === '/users/duress-password') {
    const body = await readJsonBody(req);
    const currentPassword = String(body.currentPassword ?? '');
    const duressPassword = body.duressPassword ? String(body.duressPassword) : null;
    if (!timingSafeVerifyPassword(currentPassword, user.passwordSalt, user.passwordHash)) {
      sendJson(res, 401, { success: false, message: 'Current password is incorrect.' });
      return;
    }
    if (!duressPassword) {
      user.duressSalt = null;
      user.duressHash = null;
      sendJson(res, 200, { success: true, data: { hasDuressPassword: false } });
      return;
    }
    if (duressPassword.length < 8 || !/[A-Z]/.test(duressPassword) || !/[0-9]/.test(duressPassword)) {
      sendJson(res, 400, { success: false, message: 'Duress password must be at least 8 characters with an uppercase letter and number.' });
      return;
    }
    if (duressPassword === currentPassword) {
      sendJson(res, 400, { success: false, message: 'Duress password must be different from your primary password.' });
      return;
    }
    const duressSalt = crypto.randomBytes(16).toString('hex');
    user.duressSalt = duressSalt;
    user.duressHash = hashPassword(duressPassword, duressSalt);
    sendJson(res, 200, { success: true, data: { hasDuressPassword: true } });
    return;
  }

  if (method === 'POST' && pathname === '/auth/password/change') {
    const body = await readJsonBody(req);
    const currentPassword = String(body.currentPassword ?? '');
    const newPassword = String(body.newPassword ?? '');
    if (!timingSafeVerifyPassword(currentPassword, user.passwordSalt, user.passwordHash)) {
      sendJson(res, 401, { success: false, message: 'Current password is incorrect.' });
      return;
    }
    if (newPassword.length < 8 || !/[A-Z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      sendJson(res, 400, { success: false, message: 'New password must be at least 8 characters with an uppercase letter and number.' });
      return;
    }
    const duressSalt = user.duressSalt ?? user.passwordSalt;
    if (user.duressHash && timingSafeVerifyPassword(newPassword, duressSalt, user.duressHash)) {
      sendJson(res, 400, { success: false, message: 'Primary password cannot match your duress password.' });
      return;
    }
    // Preserve duress salt before rotating primary password salt
    if (user.duressHash && !user.duressSalt) {
      user.duressSalt = user.passwordSalt;
    }
    const nextSalt = crypto.randomBytes(16).toString('hex');
    user.passwordSalt = nextSalt;
    user.passwordHash = hashPassword(newPassword, nextSalt);
    // Revoke all previous sessions and issue a freshly rotated session cookie
    revokeAllUserSessions(user.id);
    const freshToken = crypto.randomBytes(32).toString('hex');
    authSessions.set(freshToken, user.id);
    setSessionCookie(req, res, freshToken);
    sendJson(res, 200, { success: true, data: { updated: true } });
    return;
  }

  if (method === 'PUT' && pathname === '/users/fcm-token') {
    sendJson(res, 200, { success: true, data: { updated: true } });
    return;
  }

  // ── Geocoding ───────────────────────────────────────────────
  if (method === 'GET' && pathname === '/geocode/search') {
    const q = parsedUrl.searchParams.get('q')?.trim() ?? '';
    const countrycodes = parsedUrl.searchParams.get('countrycodes') ?? 'in';
    const limit = parsedUrl.searchParams.get('limit') ?? '1';
    if (!q) {
      sendJson(res, 200, { success: true, data: [] });
      return;
    }
    try {
      const upstream = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(q)}&countrycodes=${encodeURIComponent(countrycodes)}&limit=${encodeURIComponent(limit)}`,
        { headers: { 'User-Agent': 'SafeRoam/1.0' }, signal: AbortSignal.timeout(4000) }
      );
      if (upstream.ok) {
        const rows = await upstream.json() as Array<{ name?: string; lat: string; lon: string; display_name?: string }>;
        if (rows.length > 0) {
          const normalized = rows
            .map((row) => {
              const lat = Number(row.lat);
              const lon = Number(row.lon);
              if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
              const displayName = row.display_name?.trim() || null;
              return {
                name: row.name?.trim() || displayName || `${lat.toFixed(5)}, ${lon.toFixed(5)}`,
                lat,
                lon,
                displayName,
              };
            })
            .filter((item): item is NonNullable<typeof item> => item !== null);
          sendJson(res, 200, { success: true, data: normalized });
          return;
        }
      }
    } catch {
      // Fallback below when offline or rate-limited
    }
    sendJson(res, 200, {
      success: true,
      data: [],
    });
    return;
  }

  // ── Sessions ────────────────────────────────────────────────
  if (method === 'GET' && pathname === '/sessions/active') {
    const active = [...sessions.values()].find((s) => s.userId === user.id && s.status === 'active') ?? null;
    sendJson(res, 200, { success: true, data: active });
    return;
  }

  if (method === 'GET' && pathname === '/sessions/history') {
    const history = [...sessions.values()]
      .filter((s) => s.userId === user.id && s.status !== 'active')
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    sendJson(res, 200, { success: true, data: history });
    return;
  }

  if (method === 'POST' && pathname === '/sessions/start') {
    const body = await readJsonBody(req);
    const id = crypto.randomUUID();
    const shareToken = crypto.randomBytes(16).toString('hex');
    const startedAt = new Date().toISOString();
    const durationS = typeof body.expectedDurationS === 'number' ? body.expectedDurationS : 1800;
    const expectedEndAt = new Date(Date.now() + durationS * 1000).toISOString();
    const hasOrigin =
      body.originLat != null &&
      body.originLng != null &&
      body.originLat !== '' &&
      body.originLng !== '' &&
      Number.isFinite(Number(body.originLat)) &&
      Number.isFinite(Number(body.originLng));
    const session: StoredSession = {
      id,
      sessionId: id,
      userId: user.id,
      userName: user.name,
      status: 'active',
      startedAt,
      expectedEndAt,
      destAddress: typeof body.destAddress === 'string' ? body.destAddress : null,
      lastLat: hasOrigin ? String(body.originLat) : null,
      lastLng: hasOrigin ? String(body.originLng) : null,
      lastPingAt: hasOrigin ? startedAt : null,
      pingCount: hasOrigin ? 1 : 0,
      shareToken,
      hasAlert: false,
    };
    sessions.set(id, session);
    sendJson(res, 201, { success: true, data: { sessionId: id, shareToken } });
    return;
  }

  const sessionActionMatch = pathname.match(/^\/sessions\/([^/]+)\/(ping|pings\/batch|snooze|sos|end|tracking-token)$/);
  if (method === 'POST' && sessionActionMatch) {
    const sessionId = sessionActionMatch[1]!;
    const action = sessionActionMatch[2]!;
    const session = sessions.get(sessionId);
    if (!session || session.userId !== user.id) {
      sendJson(res, 404, { success: false, message: 'Journey session not found.' });
      return;
    }
    const body = await readJsonBody(req);
    if (action === 'ping') {
      const idemKey = String(req.headers['x-idempotency-key'] ?? '').trim();
      const cacheKey = idemKey ? `${user.id}:${session.sessionId}:${idemKey}` : '';
      if (cacheKey && processedPingKeys.has(cacheKey)) {
        sendJson(res, 200, { success: true, data: { accepted: false, deduplicated: true } });
        return;
      }
      if (cacheKey) processedPingKeys.add(cacheKey);
      if (body.lat != null) session.lastLat = String(body.lat);
      if (body.lng != null) session.lastLng = String(body.lng);
      session.lastPingAt = new Date().toISOString();
      session.pingCount += 1;
      sendJson(res, 200, { success: true, data: { accepted: true, deduplicated: false } });
      return;
    }
    if (action === 'pings/batch') {
      if (!Array.isArray(body.pings) || body.pings.length < 1) {
        sendJson(res, 400, { success: false, message: 'pings must contain at least 1 location ping.' });
        return;
      }
      if (body.pings.length > 100) {
        sendJson(res, 400, { success: false, message: 'Batch ping limit exceeded: maximum 100 pings per request.' });
        return;
      }
      let accepted = 0;
      let deduplicated = 0;
      for (const rawItem of body.pings) {
        if (!rawItem || typeof rawItem !== 'object') {
          sendJson(res, 400, { success: false, message: 'Each ping item must be an object.' });
          return;
        }
        const item = rawItem as Record<string, unknown>;
        const lat = Number(item.lat);
        const lng = Number(item.lng);
        if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
          sendJson(res, 400, { success: false, message: 'Each ping must include finite lat/lng coordinates.' });
          return;
        }
        const itemKey = typeof item.idempotencyKey === 'string' ? item.idempotencyKey.trim() : '';
        const cacheKey = itemKey ? `${user.id}:${session.sessionId}:${itemKey}` : '';
        if (cacheKey && processedPingKeys.has(cacheKey)) {
          deduplicated += 1;
          continue;
        }
        if (cacheKey) processedPingKeys.add(cacheKey);
        session.lastLat = String(lat);
        session.lastLng = String(lng);
        accepted += 1;
      }
      session.pingCount += accepted;
      if (accepted > 0) session.lastPingAt = new Date().toISOString();
      sendJson(res, 200, { success: true, data: { accepted, deduplicated } });
      return;
    }
    if (action === 'snooze') {
      const minutes = typeof body.durationMinutes === 'number' ? body.durationMinutes : 15;
      sendJson(res, 200, {
        success: true,
        data: { snoozedUntil: new Date(Date.now() + minutes * 60_000).toISOString() },
      });
      return;
    }
    if (action === 'sos') {
      const rawIdemKey = String(req.headers['x-idempotency-key'] ?? '').trim();
      const idempotencyKey = rawIdemKey || crypto.randomUUID();
      const cacheKey = `${user.id}:${session.sessionId}:${idempotencyKey}`;
      const existing = processedSosKeys.get(cacheKey);
      if (existing) {
        sendJson(res, 200, {
          success: true,
          data: {
            alertId: existing.alertId,
            idempotencyKey,
            deduplicated: true,
            deliveryStatus: 'dispatched',
          },
        });
        return;
      }
      session.hasAlert = true;
      const alert: StoredAlert = {
        id: crypto.randomUUID(),
        userId: user.id,
        userName: user.name,
        sessionId: session.sessionId,
        alertType: 'manual_sos',
        severity: 'critical',
        status: 'active',
        lastLat: session.lastLat,
        lastLng: session.lastLng,
        responseToken: crypto.randomBytes(16).toString('hex'),
        createdAt: new Date().toISOString(),
        isRead: false,
      };
      alerts.unshift(alert);
      processedSosKeys.set(cacheKey, { alertId: alert.id, responseToken: alert.responseToken });
      sendJson(res, 201, {
        success: true,
        data: {
          alertId: alert.id,
          idempotencyKey,
          deduplicated: false,
          deliveryStatus: 'dispatched',
          responseToken: alert.responseToken,
        },
      });
      return;
    }
    if (action === 'end') {
      session.status = 'completed';
      sendJson(res, 200, { success: true, data: { ok: true } });
      return;
    }
    if (action === 'tracking-token') {
      sendJson(res, 200, { success: true, data: { shareToken: session.shareToken } });
      return;
    }
  }

  // ── Contacts ────────────────────────────────────────────────
  if (method === 'GET' && pathname === '/contacts') {
    const list = contacts
      .filter((c) => c.userId === user.id)
      .sort((a, b) => a.priorityLevel - b.priorityLevel);
    sendJson(res, 200, { success: true, data: list });
    return;
  }

  if (method === 'POST' && pathname === '/contacts') {
    const body = await readJsonBody(req);
    const contact: StoredContact = {
      id: crypto.randomUUID(),
      userId: user.id,
      contactName: String(body.contactName ?? '').trim(),
      contactPhone: body.contactPhone ? String(body.contactPhone).trim() : null,
      contactEmail: body.contactEmail ? String(body.contactEmail).trim() : null,
      priorityLevel: typeof body.priorityLevel === 'number' ? body.priorityLevel : contacts.length + 1,
    };
    contacts.push(contact);
    sendJson(res, 201, { success: true, data: contact });
    return;
  }

  if (method === 'PUT' && pathname === '/contacts/reorder') {
    const body = await readJsonBody(req);
    const ids = Array.isArray(body.orderedContactIds) ? body.orderedContactIds.map(String) : [];
    ids.forEach((id, idx) => {
      const target = contacts.find((c) => c.id === id && c.userId === user.id);
      if (target) target.priorityLevel = idx + 1;
    });
    const list = contacts
      .filter((c) => c.userId === user.id)
      .sort((a, b) => a.priorityLevel - b.priorityLevel);
    sendJson(res, 200, { success: true, data: list });
    return;
  }

  const contactItemMatch = pathname.match(/^\/contacts\/([^/]+)$/);
  if (contactItemMatch) {
    const contactId = decodeURIComponent(contactItemMatch[1]!);
    const idx = contacts.findIndex((c) => c.id === contactId && c.userId === user.id);
    if (idx === -1) {
      sendJson(res, 404, { success: false, message: 'Trusted contact not found.' });
      return;
    }
    if (method === 'PATCH') {
      const body = await readJsonBody(req);
      const target = contacts[idx]!;
      if (typeof body.contactName === 'string' && body.contactName.trim()) {
        target.contactName = body.contactName.trim();
      }
      if (body.contactPhone !== undefined) {
        target.contactPhone = body.contactPhone ? String(body.contactPhone).trim() : null;
      }
      if (body.contactEmail !== undefined) {
        target.contactEmail = body.contactEmail ? String(body.contactEmail).trim() : null;
      }
      if (typeof body.priorityLevel === 'number') {
        target.priorityLevel = body.priorityLevel;
      }
      sendJson(res, 200, { success: true, data: target });
      return;
    }
    if (method === 'DELETE') {
      contacts.splice(idx, 1);
      sendJson(res, 200, { success: true, data: { deleted: true } });
      return;
    }
  }

  // ── Check-ins ───────────────────────────────────────────────
  if (method === 'GET' && pathname === '/checkins') {
    const list = checkins.filter((c) => c.userId === user.id);
    sendJson(res, 200, { success: true, data: list });
    return;
  }

  if (method === 'POST' && pathname === '/checkins') {
    const body = await readJsonBody(req);
    const checkin: StoredCheckin = {
      id: crypto.randomUUID(),
      userId: user.id,
      deadline: String(body.deadline ?? new Date(Date.now() + 3600_000).toISOString()),
      message: typeof body.message === 'string' ? body.message : null,
      contactIds: Array.isArray(body.contactIds) ? body.contactIds.map(String) : null,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    checkins.unshift(checkin);
    sendJson(res, 201, { success: true, data: checkin });
    return;
  }

  const checkinActionMatch = pathname.match(/^\/checkins\/([^/]+)\/(confirm|cancel)$/);
  if (method === 'POST' && checkinActionMatch) {
    const item = checkins.find((c) => c.id === checkinActionMatch[1] && c.userId === user.id);
    if (!item) {
      sendJson(res, 404, { success: false, message: 'Check-in not found.' });
      return;
    }
    item.status = checkinActionMatch[2] === 'confirm' ? 'confirmed' : 'cancelled';
    sendJson(res, 200, { success: true, data: item });
    return;
  }

  // ── Unsafe Zones ────────────────────────────────────────────
  if (method === 'GET' && pathname === '/zones') {
    sendJson(res, 200, { success: true, data: zones });
    return;
  }

  if (method === 'POST' && pathname === '/zones') {
    const body = await readJsonBody(req);
    const hasCoords =
      body.lat != null &&
      body.lng != null &&
      body.lat !== '' &&
      body.lng !== '' &&
      Number.isFinite(Number(body.lat)) &&
      Number.isFinite(Number(body.lng));
    if (!hasCoords) {
      sendJson(res, 400, {
        success: false,
        message: 'Location coordinates are required to report an unsafe zone.',
      });
      return;
    }
    const zone: StoredZone = {
      id: crypto.randomUUID(),
      lat: String(body.lat),
      lng: String(body.lng),
      radiusMeters: typeof body.radiusMeters === 'number' ? body.radiusMeters : 100,
      title: typeof body.title === 'string' ? body.title : null,
      description: typeof body.description === 'string' ? body.description : null,
      category: String(body.category ?? 'other'),
      voteCount: 0,
      verificationStatus: 'pending',
      createdAt: new Date().toISOString(),
    };
    zones.unshift(zone);
    sendJson(res, 201, { success: true, data: zone });
    return;
  }

  const zoneVoteMatch = pathname.match(/^\/zones\/([^/]+)\/vote$/);
  if (method === 'POST' && zoneVoteMatch) {
    const zone = zones.find((z) => z.id === zoneVoteMatch[1]);
    if (!zone) {
      sendJson(res, 404, { success: false, message: 'Zone report not found.' });
      return;
    }
    const voteKey = `${zone.id}:${user.id}`;
    const alreadyVoted = zoneVotes.has(voteKey);
    if (!alreadyVoted) {
      zoneVotes.add(voteKey);
      zone.voteCount += 1;
    }
    sendJson(res, 200, { success: true, data: zone, meta: { alreadyVoted } });
    return;
  }

  // ── Alerts ──────────────────────────────────────────────────
  if (method === 'GET' && pathname === '/alerts') {
    const list = alerts.filter((a) => a.userId === user.id);
    sendJson(res, 200, { success: true, data: list });
    return;
  }

  const alertReadMatch = pathname.match(/^\/alerts\/([^/]+)\/read$/);
  if (method === 'PATCH' && alertReadMatch) {
    const target = alerts.find((a) => a.id === decodeURIComponent(alertReadMatch[1]!) && a.userId === user.id);
    if (!target) {
      sendJson(res, 404, { success: false, message: 'Alert not found.' });
      return;
    }
    target.isRead = true;
    sendJson(res, 200, { success: true, data: target });
    return;
  }

  const alertResolveMatch = pathname.match(/^\/alerts\/([^/]+)\/resolve$/);
  if (method === 'POST' && alertResolveMatch) {
    const target = alerts.find((a) => a.id === decodeURIComponent(alertResolveMatch[1]!) && a.userId === user.id);
    if (!target) {
      sendJson(res, 404, { success: false, message: 'Alert not found.' });
      return;
    }
    target.status = 'resolved';
    target.isRead = true;
    sendJson(res, 200, { success: true, data: target });
    return;
  }

  const alertIdMatch = pathname.match(/^\/alerts\/([^/]+)$/);
  if (alertIdMatch) {
    const alertId = decodeURIComponent(alertIdMatch[1]!);
    const idx = alerts.findIndex((a) => a.id === alertId && a.userId === user.id);
    if (idx === -1) {
      sendJson(res, 404, { success: false, message: 'Alert not found.' });
      return;
    }
    if (method === 'GET') {
      sendJson(res, 200, { success: true, data: alerts[idx] });
      return;
    }
    if (method === 'DELETE') {
      alerts.splice(idx, 1);
      sendJson(res, 200, { success: true, data: { deleted: true } });
      return;
    }
  }

  // ── Evidence ────────────────────────────────────────────────
  if (method === 'GET' && pathname === '/evidence') {
    const list = evidenceEntries.filter((e) => e.userId === user.id);
    sendJson(res, 200, { success: true, data: list });
    return;
  }

  if (method === 'POST' && pathname === '/evidence/upload') {
    const rawMime = String(req.headers['content-type'] ?? 'application/octet-stream')
      .split(';')[0]!
      .trim()
      .toLowerCase();
    if (!ALLOWED_UPLOAD_MIMES.has(rawMime)) {
      sendJson(res, 400, {
        success: false,
        message: `Unsupported upload media type '${rawMime || 'unknown'}'.`,
      });
      return;
    }
    const raw = await readBody(req, MAX_UPLOAD_BODY_BYTES);
    const uploadToken = crypto.randomBytes(24).toString('hex');
    const meta = {
      uploadToken,
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      fileSizeBytes: raw.length,
      mimeType: rawMime,
    };
    uploads.set(uploadToken, meta);
    sendJson(res, 201, { success: true, data: meta });
    return;
  }

  if (method === 'POST' && pathname === '/evidence') {
    const body = await readJsonBody(req);
    const evType = body.type;
    if (evType !== 'text' && evType !== 'photo' && evType !== 'audio') {
      sendJson(res, 400, { success: false, message: 'type must be one of "text", "photo", or "audio".' });
      return;
    }
    let content = typeof body.content === 'string' ? body.content : null;
    let cipherMode = 'AES-256-GCM';
    let pqcKeyId: string | null = null;

    if (body.pqcEnvelope && typeof body.pqcEnvelope === 'object') {
      const env = body.pqcEnvelope as { v?: unknown; alg?: unknown; keyId?: unknown; iv?: unknown; ct?: unknown };
      if (env.v !== 1) {
        sendJson(res, 400, { success: false, message: 'pqcEnvelope.v must equal 1.' });
        return;
      }
      const verified = decryptPqcEnvelope(env);
      if (!verified) {
        sendJson(res, 400, {
          success: false,
          message: 'Post-quantum encrypted evidence envelope could not be verified. Rotate session key and retry.',
        });
        return;
      }
      content = verified.plaintext;
      cipherMode = verified.mode;
      pqcKeyId = verified.keyId;
    }

    const entry: StoredEvidence = {
      id: crypto.randomUUID(),
      userId: user.id,
      sessionId: typeof body.sessionId === 'string' ? body.sessionId : null,
      type: evType,
      title: typeof body.title === 'string' ? body.title : null,
      content,
      cipherMode,
      pqcKeyId,
      createdAt: new Date().toISOString(),
    };
    evidenceEntries.unshift(entry);
    sendJson(res, 201, { success: true, data: entry });
    return;
  }

  sendJson(res, 404, { success: false, message: `Endpoint not found: ${method} ${pathname}` });
}
