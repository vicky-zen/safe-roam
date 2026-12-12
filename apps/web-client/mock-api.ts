import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Connect } from 'vite';

// MOCKED — in-memory API layer for AI Studio runtime when PostgreSQL/Redis backend is not connected
type StoredUser = {
  id: string;
  name: string;
  email: string;
  phone: string;
  passwordSalt: string;
  passwordHash: string;
  duressHash: string | null;
};

type StoredSession = {
  id: string;
  sessionId: string;
  userId: string;
  userName: string;
  status: 'active' | 'completed';
  startedAt: string;
  expectedEndAt: string | null;
  destAddress: string | null;
  lastLat: string | null;
  lastLng: string | null;
  lastPingAt: string | null;
  pingCount: number;
  shareToken: string;
  hasAlert: boolean;
};

type StoredContact = {
  id: string;
  userId: string;
  contactName: string;
  contactPhone: string | null;
  contactEmail: string | null;
  priorityLevel: number;
};

type StoredCheckin = {
  id: string;
  userId: string;
  deadline: string;
  message: string | null;
  contactIds: string[] | null;
  status: string;
  createdAt: string;
};

type StoredZone = {
  id: string;
  lat: string;
  lng: string;
  radiusMeters: number;
  title: string | null;
  description: string | null;
  category: string;
  voteCount: number;
  verificationStatus: string;
  createdAt: string;
};

type StoredAlert = {
  id: string;
  userId: string;
  userName: string;
  sessionId: string | null;
  alertType: string;
  severity: string;
  status: string;
  lastLat: string | null;
  lastLng: string | null;
  responseToken: string;
  createdAt: string;
  isRead: boolean;
};

type StoredEvidence = {
  id: string;
  userId: string;
  sessionId: string | null;
  type: string;
  title: string | null;
  content: string | null;
  createdAt: string;
};

const clientConfig = Object.freeze({
  market: {
    countryCode: 'IN',
    countryName: 'India',
    defaultPhonePrefix: '+91',
    emergencyNumber: '112',
  },
  journeyDurations: [
    { value: 15, label: '15 minutes' },
    { value: 30, label: '30 minutes' },
    { value: 60, label: '1 hour' },
    { value: 120, label: '2 hours' },
  ],
  transportModes: [
    { value: 'walk', label: 'Walking' },
    { value: 'car', label: 'Car' },
    { value: 'bike', label: 'Bike' },
    { value: 'transit', label: 'Public transport' },
  ],
  snoozeDurations: [
    { value: 15, label: '15 min' },
    { value: 30, label: '30 min' },
    { value: 60, label: '60 min' },
  ],
  zoneCategories: [
    { value: 'harassment', label: 'Harassment' },
    { value: 'assault', label: 'Assault' },
    { value: 'theft', label: 'Theft' },
    { value: 'poor_lighting', label: 'Poor lighting' },
    { value: 'isolated_area', label: 'Isolated area' },
    { value: 'other', label: 'Other' },
  ],
  fakeCallDelays: [
    { value: 5, label: 'In 5 seconds' },
    { value: 10, label: 'In 10 seconds' },
    { value: 30, label: 'In 30 seconds' },
  ],
  fakeCallCallerName: 'Home',
});

const usersByEmail = new Map<string, StoredUser>();
const usersById = new Map<string, StoredUser>();
const authSessions = new Map<string, string>(); // cookie token -> userId
const sessions = new Map<string, StoredSession>();
const contacts: StoredContact[] = [];
const checkins: StoredCheckin[] = [];
const zones: StoredZone[] = [];
const alerts: StoredAlert[] = [];
const evidenceEntries: StoredEvidence[] = [];
const uploads = new Map<string, { fileSizeBytes: number; mimeType: string; expiresAt: string }>();
const resetTokens = new Map<string, { userId: string; expiresAt: number }>();

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 32).toString('hex');
}

// Seed realistic demo workspace so first-time preview visitors can explore immediately or register fresh
(function seedDemoWorkspace() {
  const demoId = '00000000-0000-4000-8000-000000000101';
  const salt = 'saferoam-demo-salt-2026';
  const demoUser: StoredUser = {
    id: demoId,
    name: 'Asha Rao',
    email: 'asha@saferoam.app',
    phone: '+91 98450 21904',
    passwordSalt: salt,
    passwordHash: hashPassword('SafeRoam2026!', salt),
    duressHash: hashPassword('SilentCode99!', salt),
  };
  usersByEmail.set(demoUser.email, demoUser);
  usersById.set(demoUser.id, demoUser);

  contacts.push(
    {
      id: '00000000-0000-4000-8000-000000000201',
      userId: demoId,
      contactName: 'Meera Rao (Sister)',
      contactPhone: '+91 98450 88210',
      contactEmail: 'meera.rao@example.com',
      priorityLevel: 1,
    },
    {
      id: '00000000-0000-4000-8000-000000000202',
      userId: demoId,
      contactName: 'Rohan Nair',
      contactPhone: '+91 99001 44712',
      contactEmail: 'rohan.nair@example.com',
      priorityLevel: 2,
    }
  );

  const pastId = '00000000-0000-4000-8000-000000000301';
  sessions.set(pastId, {
    id: pastId,
    sessionId: pastId,
    userId: demoId,
    userName: demoUser.name,
    status: 'completed',
    startedAt: new Date(Date.now() - 18 * 3600_000).toISOString(),
    expectedEndAt: new Date(Date.now() - 17.5 * 3600_000).toISOString(),
    destAddress: 'Indiranagar 100 Feet Road, Bengaluru',
    lastLat: '12.9784',
    lastLng: '77.6408',
    lastPingAt: new Date(Date.now() - 17.6 * 3600_000).toISOString(),
    pingCount: 42,
    shareToken: 'demo-completed',
    hasAlert: false,
  });

  zones.push(
    {
      id: '00000000-0000-4000-8000-000000000401',
      lat: '12.9719',
      lng: '77.6412',
      radiusMeters: 120,
      title: 'Dimly lit pedestrian underpass near Domlur Flyover',
      description: 'Three streetlights out along the east footpath after 8:30 PM; prefer the main signal crossing.',
      category: 'poor_lighting',
      voteCount: 7,
      verificationStatus: 'verified',
      createdAt: new Date(Date.now() - 36 * 3600_000).toISOString(),
    },
    {
      id: '00000000-0000-4000-8000-000000000402',
      lat: '12.9352',
      lng: '77.6245',
      radiusMeters: 90,
      title: 'Quiet service lane behind Koramangala 4th Block',
      description: 'Low foot traffic late evenings with blind corners near construction hoarding.',
      category: 'isolated_area',
      voteCount: 4,
      verificationStatus: 'verified',
      createdAt: new Date(Date.now() - 52 * 3600_000).toISOString(),
    }
  );

  checkins.push({
    id: '00000000-0000-4000-8000-000000000501',
    userId: demoId,
    deadline: new Date(Date.now() + 2 * 3600_000).toISOString(),
    message: 'Arrived home from evening metro ride',
    contactIds: ['00000000-0000-4000-8000-000000000201'],
    status: 'pending',
    createdAt: new Date(Date.now() - 15 * 60_000).toISOString(),
  });
})();

function parseCookies(req: IncomingMessage): Record<string, string> {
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

function isHttpsRequest(req: IncomingMessage): boolean {
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.includes('https')) return true;
  const origin = req.headers.origin ?? req.headers.referer ?? '';
  return origin.startsWith('https://');
}

function setSessionCookie(req: IncomingMessage, res: ServerResponse, token: string | null): void {
  const https = isHttpsRequest(req);
  const sameSite = https ? 'SameSite=None; Secure' : 'SameSite=Lax';
  if (!token) {
    res.setHeader('Set-Cookie', `sr_session=; Path=/; HttpOnly; Max-Age=0; ${sameSite}`);
    return;
  }
  res.setHeader('Set-Cookie', `sr_session=${encodeURIComponent(token)}; Path=/; HttpOnly; Max-Age=604800; ${sameSite}`);
}

function getAuthenticatedUser(req: IncomingMessage): StoredUser | null {
  const cookies = parseCookies(req);
  const token = cookies['sr_session'];
  if (!token) return null;
  const userId = authSessions.get(token);
  if (!userId) return null;
  return usersById.get(userId) ?? null;
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks);
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const raw = await readBody(req);
  if (!raw.length) return {};
  try {
    return JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export function createMockApiMiddleware(): Connect.NextHandleFunction {
  return (req, res, next) => {
    const rawUrl = req.url ?? '';
    if (!rawUrl.startsWith('/api/') && rawUrl !== '/api') {
      next();
      return;
    }

    void handleApiRequest(req, res).catch((err) => {
      const msg = err instanceof Error ? err.message : 'Internal server error';
      sendJson(res, 500, { success: false, status: 500, message: msg });
    });
  };
}

async function handleApiRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const method = (req.method ?? 'GET').toUpperCase();
  const parsedUrl = new URL(req.url ?? '/', 'http://localhost');
  let pathname = parsedUrl.pathname;
  if (pathname.startsWith('/api/v1/')) pathname = pathname.slice('/api/v1'.length);
  else if (pathname.startsWith('/api/')) pathname = pathname.slice('/api'.length);

  // ── Public configuration ────────────────────────────────────
  if (method === 'GET' && pathname === '/config/client') {
    sendJson(res, 200, { success: true, status: 200, data: clientConfig });
    return;
  }

  // ── Auth & CSRF ─────────────────────────────────────────────
  if (method === 'GET' && pathname === '/auth/csrf') {
    const csrfToken = crypto.randomBytes(24).toString('hex');
    sendJson(res, 200, { success: true, status: 200, data: { csrfToken } });
    return;
  }

  if (method === 'POST' && pathname === '/auth/register') {
    const body = await readJsonBody(req);
    const name = String(body.name ?? '').trim();
    const email = String(body.email ?? '').trim().toLowerCase();
    const phone = String(body.phone ?? '').trim();
    const password = String(body.password ?? '');
    if (!name || !email || !phone || !password) {
      sendJson(res, 400, { success: false, message: 'All registration fields are required.' });
      return;
    }
    if (password.length < 8 || !/[A-Z]/.test(password) || !/[0-9]/.test(password)) {
      sendJson(res, 400, {
        success: false,
        message: 'Password must be at least 8 characters and include an uppercase letter and a number.',
      });
      return;
    }
    if (!body.termsAccepted || !body.privacyAccepted) {
      sendJson(res, 400, { success: false, message: 'You must accept the Terms and Privacy Policy.' });
      return;
    }
    if (usersByEmail.has(email)) {
      sendJson(res, 409, { success: false, message: 'An account with this email already exists.' });
      return;
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const user: StoredUser = {
      id: crypto.randomUUID(),
      name,
      email,
      phone,
      passwordSalt: salt,
      passwordHash: hashPassword(password, salt),
      duressHash: null,
    };
    usersByEmail.set(email, user);
    usersById.set(user.id, user);
    sendJson(res, 201, {
      success: true,
      data: { id: user.id, name: user.name, email: user.email, phone: user.phone, hasDuressPassword: false },
    });
    return;
  }

  if (method === 'POST' && pathname === '/auth/login') {
    const body = await readJsonBody(req);
    const email = String(body.email ?? '').trim().toLowerCase();
    const password = String(body.password ?? '');
    const user = usersByEmail.get(email);
    const normalMatch = Boolean(user && hashPassword(password, user.passwordSalt) === user.passwordHash);
    const duressMatch = Boolean(user && user.duressHash && hashPassword(password, user.passwordSalt) === user.duressHash);
    if (!user || (!normalMatch && !duressMatch)) {
      sendJson(res, 401, { success: false, message: 'Invalid email or password. Create an account if you are new.' });
      return;
    }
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
        createdAt: new Date().toISOString(),
        isRead: false,
      });
    }
    const token = crypto.randomBytes(32).toString('hex');
    authSessions.set(token, user.id);
    setSessionCookie(req, res, token);
    sendJson(res, 200, {
      success: true,
      data: {
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          hasDuressPassword: Boolean(user.duressHash),
        },
      },
    });
    return;
  }

  if (method === 'POST' && pathname === '/auth/password/forgot') {
    const body = await readJsonBody(req);
    const email = String(body.email ?? '').trim().toLowerCase();
    const user = usersByEmail.get(email);
    let resetTokenPreview: string | undefined;
    if (user) {
      const token = crypto.randomBytes(12).toString('hex');
      resetTokens.set(token, { userId: user.id, expiresAt: Date.now() + 30 * 60_000 });
      resetTokenPreview = token;
    }
    sendJson(res, 200, {
      success: true,
      data: {
        message: 'If an account matches that email, password reset instructions have been sent.',
        ...(resetTokenPreview ? { resetTokenPreview } : {}),
      },
    });
    return;
  }

  if (method === 'POST' && pathname === '/auth/password/reset') {
    const body = await readJsonBody(req);
    const token = String(body.token ?? '').trim();
    const newPassword = String(body.newPassword ?? '');
    if (newPassword.length < 8 || !/[A-Z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      sendJson(res, 400, { success: false, message: 'New password must be at least 8 characters and include an uppercase letter and a number.' });
      return;
    }
    const record = resetTokens.get(token);
    if (!record || record.expiresAt < Date.now()) {
      sendJson(res, 400, { success: false, message: 'Password reset token is invalid or has expired.' });
      return;
    }
    const user = usersById.get(record.userId);
    if (user) {
      user.passwordHash = hashPassword(newPassword, user.passwordSalt);
      user.duressHash = null;
    }
    resetTokens.delete(token);
    sendJson(res, 200, { success: true, data: { reset: true } });
    return;
  }

  if (method === 'POST' && pathname === '/auth/refresh') {
    const user = getAuthenticatedUser(req);
    if (!user) {
      sendJson(res, 401, { success: false, message: 'Session expired.' });
      return;
    }
    sendJson(res, 200, { success: true, data: { refreshed: true } });
    return;
  }

  if (method === 'POST' && pathname === '/auth/logout') {
    const cookies = parseCookies(req);
    if (cookies['sr_session']) authSessions.delete(cookies['sr_session']);
    setSessionCookie(req, res, null);
    sendJson(res, 200, { success: true, data: { ok: true } });
    return;
  }

  // ── Public tracking & trusted-contact response links ────────
  const trackMatch = pathname.match(/^\/sessions\/track\/([^/]+)$/);
  if (method === 'GET' && trackMatch) {
    const token = decodeURIComponent(trackMatch[1]!);
    const session = [...sessions.values()].find((s) => s.shareToken === token && s.status === 'active');
    if (!session) {
      sendJson(res, 404, { success: false, message: 'This journey tracking link has expired or is invalid.' });
      return;
    }
    sendJson(res, 200, {
      success: true,
      data: {
        sessionId: session.sessionId,
        userName: session.userName,
        status: session.status,
        lastLat: session.lastLat,
        lastLng: session.lastLng,
        lastPingAt: session.lastPingAt,
        destAddress: session.destAddress,
        hasAlert: session.hasAlert,
      },
    });
    return;
  }

  const emergencyMatch = pathname.match(/^\/alerts\/emergency\/([^/]+)$/);
  if (method === 'GET' && emergencyMatch) {
    const token = decodeURIComponent(emergencyMatch[1]!);
    const alert = alerts.find((a) => a.responseToken === token);
    if (!alert) {
      sendJson(res, 404, { success: false, message: 'Emergency response link not found.' });
      return;
    }
    sendJson(res, 200, {
      success: true,
      data: {
        alertId: alert.id,
        userName: alert.userName,
        alertType: alert.alertType,
        severity: alert.severity,
        triggeredAt: alert.createdAt,
        lastLat: alert.lastLat,
        lastLng: alert.lastLng,
        sessionId: alert.sessionId,
      },
    });
    return;
  }

  const emergencyAckMatch = pathname.match(/^\/alerts\/emergency\/([^/]+)\/acknowledge$/);
  if (method === 'POST' && emergencyAckMatch) {
    const token = decodeURIComponent(emergencyAckMatch[1]!);
    const alert = alerts.find((a) => a.responseToken === token);
    if (!alert) {
      sendJson(res, 404, { success: false, message: 'Emergency response link not found.' });
      return;
    }
    alert.status = 'acknowledged';
    sendJson(res, 200, { success: true, data: { acknowledged: true } });
    return;
  }

  // ── Authenticated routes ────────────────────────────────────
  const user = getAuthenticatedUser(req);
  if (!user) {
    sendJson(res, 401, { success: false, message: 'Authentication required.' });
    return;
  }

  if (method === 'GET' && pathname === '/users/me') {
    sendJson(res, 200, {
      success: true,
      data: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        hasDuressPassword: Boolean(user.duressHash),
      },
    });
    return;
  }

  if (method === 'PUT' && pathname === '/users/duress-password') {
    const body = await readJsonBody(req);
    const currentPassword = String(body.currentPassword ?? '');
    const duressPassword = body.duressPassword ? String(body.duressPassword) : null;
    if (hashPassword(currentPassword, user.passwordSalt) !== user.passwordHash) {
      sendJson(res, 401, { success: false, message: 'Current password is incorrect.' });
      return;
    }
    if (!duressPassword) {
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
    user.duressHash = hashPassword(duressPassword, user.passwordSalt);
    sendJson(res, 200, { success: true, data: { hasDuressPassword: true } });
    return;
  }

  if (method === 'POST' && pathname === '/auth/password/change') {
    const body = await readJsonBody(req);
    const currentPassword = String(body.currentPassword ?? '');
    const newPassword = String(body.newPassword ?? '');
    if (hashPassword(currentPassword, user.passwordSalt) !== user.passwordHash) {
      sendJson(res, 401, { success: false, message: 'Current password is incorrect.' });
      return;
    }
    if (newPassword.length < 8 || !/[A-Z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      sendJson(res, 400, { success: false, message: 'New password must be at least 8 characters with an uppercase letter and number.' });
      return;
    }
    user.passwordHash = hashPassword(newPassword, user.passwordSalt);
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
        const rows = await upstream.json() as Array<{ lat: string; lon: string; display_name: string }>;
        if (rows.length > 0) {
          sendJson(res, 200, { success: true, data: rows });
          return;
        }
      }
    } catch {
      // Fallback below when offline or rate-limited
    }
    sendJson(res, 200, {
      success: true,
      data: [{ lat: '12.9784', lon: '77.5715', display_name: `${q}, India` }],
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
    const session: StoredSession = {
      id,
      sessionId: id,
      userId: user.id,
      userName: user.name,
      status: 'active',
      startedAt,
      expectedEndAt,
      destAddress: typeof body.destAddress === 'string' ? body.destAddress : null,
      lastLat: body.originLat != null ? String(body.originLat) : null,
      lastLng: body.originLng != null ? String(body.originLng) : null,
      lastPingAt: startedAt,
      pingCount: 1,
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
      if (body.lat != null) session.lastLat = String(body.lat);
      if (body.lng != null) session.lastLng = String(body.lng);
      session.lastPingAt = new Date().toISOString();
      session.pingCount += 1;
      sendJson(res, 200, { success: true, data: { ok: true } });
      return;
    }
    if (action === 'pings/batch') {
      const batch = Array.isArray(body.pings) ? body.pings : [];
      session.pingCount += batch.length;
      session.lastPingAt = new Date().toISOString();
      sendJson(res, 200, { success: true, data: { accepted: batch.length } });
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
      sendJson(res, 201, { success: true, data: { alertId: alert.id, responseToken: alert.responseToken } });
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
    const zone: StoredZone = {
      id: crypto.randomUUID(),
      lat: String(body.lat ?? '12.9716'),
      lng: String(body.lng ?? '77.5946'),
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
    zone.voteCount += 1;
    sendJson(res, 200, { success: true, data: zone });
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
    const raw = await readBody(req);
    const uploadToken = crypto.randomBytes(16).toString('hex');
    const meta = {
      uploadToken,
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      fileSizeBytes: raw.length,
      mimeType: String(req.headers['content-type'] ?? 'application/octet-stream'),
    };
    uploads.set(uploadToken, meta);
    sendJson(res, 201, { success: true, data: meta });
    return;
  }

  if (method === 'POST' && pathname === '/evidence') {
    const body = await readJsonBody(req);
    const entry: StoredEvidence = {
      id: crypto.randomUUID(),
      userId: user.id,
      sessionId: typeof body.sessionId === 'string' ? body.sessionId : null,
      type: String(body.type ?? 'text'),
      title: typeof body.title === 'string' ? body.title : null,
      content: typeof body.content === 'string' ? body.content : null,
      createdAt: new Date().toISOString(),
    };
    evidenceEntries.unshift(entry);
    sendJson(res, 201, { success: true, data: entry });
    return;
  }

  sendJson(res, 404, { success: false, message: `Endpoint not found: ${method} ${pathname}` });
}
