import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Connect } from 'vite';
import { ml_kem1024, ml_kem768 } from '@noble/post-quantum/ml-kem.js';

// MOCKED — in-memory API layer for AI Studio runtime when PostgreSQL/Redis backend is not connected
type StoredUser = {
  id: string;
  name: string;
  email: string;
  phone: string;
  passwordSalt: string;
  passwordHash: string;
  duressSalt?: string | null;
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
  cipherMode?: string;
  pqcKeyId?: string | null;
  createdAt: string;
};

type PqcCipherMode = 'ML-KEM-768+AES-256-GCM' | 'ML-KEM-1024+AES-256-GCM';

type PendingPqcKey = {
  keyId: string;
  mode: PqcCipherMode;
  secretKey: Uint8Array;
  fingerprint: string;
  expiresAt: number;
};

type ActivePqcKey = {
  keyId: string;
  mode: PqcCipherMode;
  aesKey: Buffer;
  fingerprint: string;
  establishedAt: string;
  expiresAt: number;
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
const adminSessions = new Map<string, string>(); // cookie token -> adminId
const sessions = new Map<string, StoredSession>();
const contacts: StoredContact[] = [];
const checkins: StoredCheckin[] = [];
const zones: StoredZone[] = [];
const zoneVotes = new Set<string>();
const alerts: StoredAlert[] = [];
const evidenceEntries: StoredEvidence[] = [];
const uploads = new Map<string, { fileSizeBytes: number; mimeType: string; expiresAt: string }>();
const resetTokens = new Map<string, { userId: string; expiresAt: number }>();
const pendingPqcKeys = new Map<string, PendingPqcKey>();
const activePqcKeys = new Map<string, ActivePqcKey>();

type StoredAdmin = {
  id: string;
  email: string;
  name: string;
  role: string;
  passwordSalt: string;
  passwordHash: string;
};

const adminsByEmail = new Map<string, StoredAdmin>();
const adminsById = new Map<string, StoredAdmin>();
const adminSuspendedUsers = new Map<string, { isSuspended: boolean; suspensionReason: string | null }>();
const adminAuditLogs: Array<{
  id: number;
  action: string;
  actionTarget: string | null;
  actionTargetId: string | null;
  createdAt: string;
  admin: { id: string; name: string; email: string };
}> = [];
let nextAuditId = 1001;

const adminFeatureFlags: Array<{
  id: string;
  key: string;
  name: string;
  description: string;
  enabled: boolean;
  rolloutPercentage: number;
  updatedAt: string;
}> = [
  {
    id: 'ff-pqc-enforce',
    key: 'pqc_ml_kem_enforce',
    name: 'NIST FIPS 203 ML-KEM Session Enforcement',
    description: 'Require post-quantum key encapsulation for Evidence Vault payloads.',
    enabled: true,
    rolloutPercentage: 100,
    updatedAt: new Date(Date.now() - 86_400_000).toISOString(),
  },
  {
    id: 'ff-anomaly-v2',
    key: 'anomaly_lof_scoring_v2',
    name: 'LOF & Isolation Forest v2 Risk Scoring',
    description: 'Enable enhanced route deviation and prolonged-stop risk weights.',
    enabled: true,
    rolloutPercentage: 75,
    updatedAt: new Date(Date.now() - 43_200_000).toISOString(),
  },
  {
    id: 'ff-duress-silent',
    key: 'covert_duress_escalation',
    name: 'Covert Duress Silent Escalation',
    description: 'Silently alert operations and primary trusted contacts on duress login.',
    enabled: true,
    rolloutPercentage: 100,
    updatedAt: new Date(Date.now() - 21_600_000).toISOString(),
  },
];

const adminWebhooks: Array<{
  id: string;
  name: string;
  url: string;
  events: string[];
  method: string;
  enabled: boolean;
  isActive: boolean;
  signPayload: boolean;
  timeoutSeconds: number;
  maxRetries: number;
  secretPreview: string;
  createdAt: string;
}> = [
  {
    id: 'wh-ops-pager',
    name: 'Operations Pager Escalation',
    url: 'https://ops-relay.saferoam.app/hooks/escalations',
    events: ['alert.escalated', 'identity.duress_detected'],
    method: 'POST',
    enabled: true,
    isActive: true,
    signPayload: true,
    timeoutSeconds: 10,
    maxRetries: 3,
    secretPreview: 'whsec_••••••••9f2a',
    createdAt: new Date(Date.now() - 5 * 86_400_000).toISOString(),
  },
];

const adminIncidents: Array<Record<string, unknown>> = [
  {
    id: 'INC-2026-014',
    title: 'Prolonged Stop Alert — Koramangala Corridor',
    severity: 'P2',
    status: 'investigating',
    assignee: 'Kavya Menon',
    createdAt: new Date(Date.now() - 2 * 3_600_000).toISOString(),
  },
];
const adminFraudCases: Array<Record<string, unknown>> = [];
const adminSupportTickets: Array<Record<string, unknown>> = [];
const adminAccessGrants: Array<Record<string, unknown>> = [];
const adminAutomations: Array<Record<string, unknown>> = [
  {
    id: 'auto-01',
    name: 'Auto-Escalate Missed Dead Man Switch',
    trigger: 'checkin.missed',
    conditionField: 'severity',
    action: 'notify_primary_contacts',
    enabled: true,
    createdAt: new Date(Date.now() - 3 * 86_400_000).toISOString(),
  },
];

function prunePqcMaps(): void {
  const now = Date.now();
  for (const [id, entry] of pendingPqcKeys) {
    if (entry.expiresAt < now || pendingPqcKeys.size > 500) {
      entry.secretKey.fill(0);
      pendingPqcKeys.delete(id);
    }
  }
  for (const [id, entry] of activePqcKeys) {
    if (entry.expiresAt < now || activePqcKeys.size > 500) {
      entry.aesKey.fill(0);
      activePqcKeys.delete(id);
    }
  }
}

function pqcFingerprint(publicKey: Uint8Array, keyId: string): string {
  const digest = crypto
    .createHash('sha256')
    .update(Buffer.from(publicKey))
    .update(keyId, 'utf8')
    .digest();
  return Array.from(digest.subarray(0, 6))
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join(':');
}

function decryptPqcEnvelope(
  envelope: { v?: unknown; alg?: unknown; keyId?: unknown; iv?: unknown; ct?: unknown },
  aad = 'saferoam:evidence:v1'
): { plaintext: string; mode: string; keyId: string } | null {
  try {
    if (envelope.v !== 1) return null;
    if (typeof envelope.alg !== 'string' || typeof envelope.keyId !== 'string') return null;
    if (typeof envelope.iv !== 'string' || typeof envelope.ct !== 'string') return null;
    const active = activePqcKeys.get(envelope.keyId);
    if (!active || active.expiresAt < Date.now()) return null;
    if (envelope.alg !== active.mode) return null;
    const iv = Buffer.from(envelope.iv, 'base64');
    const raw = Buffer.from(envelope.ct, 'base64');
    if (iv.length !== 12 || raw.length < 16) return null;
    const ciphertext = raw.subarray(0, raw.length - 16);
    const authTag = raw.subarray(raw.length - 16);
    const decipher = crypto.createDecipheriv('aes-256-gcm', active.aesKey, iv);
    decipher.setAAD(Buffer.from(aad, 'utf8'));
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    return { plaintext: decrypted, mode: active.mode, keyId: active.keyId };
  } catch {
    return null;
  }
}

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

  const adminSalt = 'saferoam-admin-salt-2026';
  const defaultAdmin: StoredAdmin = {
    id: '00000000-0000-4000-8000-000000000001',
    email: 'admin@saferoam.com',
    name: 'Kavya Menon',
    role: 'super_admin',
    passwordSalt: adminSalt,
    passwordHash: hashPassword('SafeRoamAdmin2026!', adminSalt),
  };
  adminsByEmail.set(defaultAdmin.email, defaultAdmin);
  adminsById.set(defaultAdmin.id, defaultAdmin);

  adminAuditLogs.push(
    {
      id: nextAuditId++,
      action: 'zone.verified',
      actionTarget: 'unsafe_zone',
      actionTargetId: 'zone-indiranagar-01',
      createdAt: new Date(Date.now() - 50 * 60_000).toISOString(),
      admin: { id: defaultAdmin.id, name: defaultAdmin.name, email: defaultAdmin.email },
    },
    {
      id: nextAuditId++,
      action: 'security.pqc_policy_verified',
      actionTarget: 'system',
      actionTargetId: 'ml-kem-768',
      createdAt: new Date(Date.now() - 180 * 60_000).toISOString(),
      admin: { id: defaultAdmin.id, name: defaultAdmin.name, email: defaultAdmin.email },
    }
  );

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

function setAdminSessionCookie(req: IncomingMessage, res: ServerResponse, token: string | null): void {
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

function getAuthenticatedAdmin(req: IncomingMessage): StoredAdmin | null {
  const cookies = parseCookies(req);
  const token = cookies['sr_admin_session'];
  if (!token) return null;
  const adminId = adminSessions.get(token);
  if (!adminId) return null;
  return adminsById.get(adminId) ?? null;
}

function recordAdminAudit(admin: StoredAdmin, action: string, target: string | null, targetId: string | null): void {
  adminAuditLogs.unshift({
    id: nextAuditId++,
    action,
    actionTarget: target,
    actionTargetId: targetId,
    createdAt: new Date().toISOString(),
    admin: { id: admin.id, name: admin.name, email: admin.email },
  });
}

function setCsrfCookie(req: IncomingMessage, res: ServerResponse, token: string): void {
  const https = isHttpsRequest(req);
  const sameSite = https ? 'SameSite=None; Secure' : 'SameSite=Lax';
  res.setHeader('Set-Cookie', `sr_csrf=${encodeURIComponent(token)}; Path=/; Max-Age=86400; ${sameSite}`);
}

function timingSafeStrEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function timingSafeVerifyPassword(password: string, salt: string, expectedHex: string | null): boolean {
  const derivedHex = hashPassword(password, salt);
  if (!expectedHex) {
    // Keep constant work even when duress hash is absent
    return false;
  }
  return timingSafeStrEqual(derivedHex, expectedHex);
}

const MAX_JSON_BODY_BYTES = 262_144; // 256 KiB
const MAX_UPLOAD_BODY_BYTES = 10 * 1024 * 1024; // 10 MiB
const ALLOWED_UPLOAD_MIMES = new Set([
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

class MockPayloadTooLargeError extends Error {
  public readonly statusCode = 413;
  constructor(message = 'Request payload exceeds maximum allowed size.') {
    super(message);
  }
}

const loginFailureTracker = new Map<string, { attempts: number[]; lockedUntil: number }>();
const MAX_LOGIN_FAILURES = 5;
const LOGIN_WINDOW_MS = 15 * 60_000;
const LOGIN_LOCKOUT_MS = 15 * 60_000;

function getLockoutRetryAfter(email: string): number | null {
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

function recordFailedLoginAttempt(email: string): void {
  const now = Date.now();
  const entry = loginFailureTracker.get(email) ?? { attempts: [], lockedUntil: 0 };
  entry.attempts = entry.attempts.filter((t) => now - t < LOGIN_WINDOW_MS);
  entry.attempts.push(now);
  if (entry.attempts.length >= MAX_LOGIN_FAILURES) {
    entry.lockedUntil = now + LOGIN_LOCKOUT_MS;
  }
  loginFailureTracker.set(email, entry);
}

function revokeAllUserSessions(userId: string): void {
  for (const [token, uid] of authSessions.entries()) {
    if (uid === userId) authSessions.delete(token);
  }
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
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  res.end(JSON.stringify(payload));
}

async function readBody(req: IncomingMessage, maxBytes = MAX_JSON_BODY_BYTES): Promise<Buffer> {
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

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const raw = await readBody(req, MAX_JSON_BODY_BYTES);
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
      if (err instanceof MockPayloadTooLargeError) {
        sendJson(res, 413, { success: false, status: 413, message: err.message });
        return;
      }
      sendJson(res, 500, { success: false, status: 500, message: 'Internal server error' });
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

  // ── Post-Quantum Key Encapsulation (NIST FIPS 203 ML-KEM) ──
  if (method === 'GET' && pathname === '/crypto/pqc-key') {
    prunePqcMaps();
    const requestedMode = parsedUrl.searchParams.get('mode');
    const mode: PqcCipherMode =
      requestedMode === 'ML-KEM-1024+AES-256-GCM' ? 'ML-KEM-1024+AES-256-GCM' : 'ML-KEM-768+AES-256-GCM';
    const kem = mode === 'ML-KEM-1024+AES-256-GCM' ? ml_kem1024 : ml_kem768;
    const { publicKey, secretKey } = kem.keygen();
    const keyId = `pqc_${crypto.randomBytes(8).toString('hex')}`;
    const fingerprint = pqcFingerprint(publicKey, keyId);
    pendingPqcKeys.set(keyId, {
      keyId,
      mode,
      secretKey,
      fingerprint,
      expiresAt: Date.now() + 5 * 60_000,
    });
    res.setHeader('X-SafeRoam-Cipher', mode);
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: {
        keyId,
        mode,
        algorithm: mode === 'ML-KEM-1024+AES-256-GCM' ? 'ML-KEM-1024' : 'ML-KEM-768',
        nistStandard: mode === 'ML-KEM-1024+AES-256-GCM' ? 'NIST FIPS 203 (Level 5)' : 'NIST FIPS 203 (Level 3)',
        publicKeyBase64: Buffer.from(publicKey).toString('base64'),
        fingerprint,
      },
    });
    return;
  }

  if (method === 'POST' && pathname === '/crypto/pqc-handshake') {
    prunePqcMaps();
    const body = await readJsonBody(req);
    const keyId = String(body.keyId ?? '');
    const mode = body.mode;
    const cipherTextBase64 = String(body.cipherTextBase64 ?? '');
    const confirmationMac = String(body.confirmationMac ?? '');
    if (mode !== 'ML-KEM-768+AES-256-GCM' && mode !== 'ML-KEM-1024+AES-256-GCM') {
      sendJson(res, 400, { success: false, message: 'A valid mode (ML-KEM-768+AES-256-GCM or ML-KEM-1024+AES-256-GCM) is required.' });
      return;
    }
    const pending = pendingPqcKeys.get(keyId);
    if (!pending || pending.expiresAt < Date.now()) {
      sendJson(res, 400, { success: false, message: 'Post-quantum key exchange session expired. Retry handshake.' });
      return;
    }
    if (pending.mode !== mode) {
      sendJson(res, 400, { success: false, message: 'Requested PQC mode does not match the issued key.' });
      return;
    }
    try {
      const kem = pending.mode === 'ML-KEM-1024+AES-256-GCM' ? ml_kem1024 : ml_kem768;
      const cipherText = new Uint8Array(Buffer.from(cipherTextBase64, 'base64'));
      const sharedSecret = kem.decapsulate(cipherText, pending.secretKey);
      // Forward secrecy: immediately destroy ephemeral secret key after decapsulation
      pending.secretKey.fill(0);
      pendingPqcKeys.delete(keyId);

      const aesKey = Buffer.from(
        crypto.hkdfSync('sha256', Buffer.from(sharedSecret), Buffer.from(keyId, 'utf8'), Buffer.from('saferoam-pqc-aes-256-gcm-v1', 'utf8'), 32)
      );
      const expectedConfirm = Buffer.from(
        crypto.hkdfSync('sha256', Buffer.from(sharedSecret), Buffer.from(keyId, 'utf8'), Buffer.from('saferoam-pqc-key-confirm-v1', 'utf8'), 32)
      );
      sharedSecret.fill(0);

      const receivedConfirm = Buffer.from(confirmationMac, 'base64');
      if (receivedConfirm.length !== expectedConfirm.length || !crypto.timingSafeEqual(receivedConfirm, expectedConfirm)) {
        aesKey.fill(0);
        sendJson(res, 403, { success: false, message: 'Post-quantum key confirmation MAC mismatch.' });
        return;
      }

      const establishedAt = new Date().toISOString();
      activePqcKeys.set(keyId, {
        keyId,
        mode: pending.mode,
        aesKey,
        fingerprint: pending.fingerprint,
        establishedAt,
        expiresAt: Date.now() + 60 * 60_000,
      });

      res.setHeader('X-SafeRoam-Cipher', pending.mode);
      sendJson(res, 200, {
        success: true,
        status: 200,
        data: {
          verified: true,
          keyId,
          mode: pending.mode,
          fingerprint: pending.fingerprint,
          establishedAt,
        },
      });
      return;
    } catch {
      pending.secretKey.fill(0);
      pendingPqcKeys.delete(keyId);
      sendJson(res, 400, { success: false, message: 'Invalid post-quantum encapsulation payload.' });
      return;
    }
  }

  const reqPqcKeyId = req.headers['x-saferoam-pqc-key-id'];
  if (typeof reqPqcKeyId === 'string' && activePqcKeys.has(reqPqcKeyId)) {
    const activePqc = activePqcKeys.get(reqPqcKeyId)!;
    res.setHeader('X-SafeRoam-Cipher', activePqc.mode);
  }

  // ── Auth & CSRF ─────────────────────────────────────────────
  if (method === 'GET' && pathname === '/auth/csrf') {
    const csrfToken = crypto.randomBytes(24).toString('hex');
    setCsrfCookie(req, res, csrfToken);
    sendJson(res, 200, { success: true, status: 200, data: { csrfToken } });
    return;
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
          return;
        }
      } catch {
        sendJson(res, 403, { success: false, message: 'Invalid Origin header.' });
        return;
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
      return;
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
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      sendJson(res, 400, { success: false, message: 'A valid email address is required.' });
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
      duressSalt: null,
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

    const retryAfter = getLockoutRetryAfter(email);
    if (retryAfter !== null) {
      res.setHeader('Retry-After', String(retryAfter));
      sendJson(res, 429, {
        success: false,
        message: 'Too many failed login attempts. Account temporarily locked for security.',
      });
      return;
    }

    const user = usersByEmail.get(email);
    if (!user) {
      // Constant-work decoy scrypt to resist email enumeration via response timing
      hashPassword(password, '0000000000000000');
      recordFailedLoginAttempt(email);
      sendJson(res, 401, { success: false, message: 'Invalid email or password.' });
      return;
    }

    const normalMatch = timingSafeVerifyPassword(password, user.passwordSalt, user.passwordHash);
    const duressSalt = user.duressSalt ?? user.passwordSalt;
    const duressMatch = timingSafeVerifyPassword(password, duressSalt, user.duressHash);
    if (!normalMatch && !duressMatch) {
      recordFailedLoginAttempt(email);
      sendJson(res, 401, { success: false, message: 'Invalid email or password.' });
      return;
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
    return;
  }

  if (method === 'POST' && pathname === '/auth/refresh') {
    const user = getAuthenticatedUser(req);
    if (!user) {
      sendJson(res, 401, { success: false, message: 'Session expired.' });
      return;
    }
    const cookies = parseCookies(req);
    if (cookies['sr_session']) authSessions.delete(cookies['sr_session']);
    const rotated = crypto.randomBytes(32).toString('hex');
    authSessions.set(rotated, user.id);
    setSessionCookie(req, res, rotated);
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
    const body = await readJsonBody(req);
    const outcome = body.outcome;
    if (outcome !== 'acknowledged' && outcome !== 'called_emergency') {
      sendJson(res, 400, { success: false, message: 'outcome is required and must be "acknowledged" or "called_emergency".' });
      return;
    }
    const alert = alerts.find((a) => a.responseToken === token);
    if (!alert) {
      sendJson(res, 404, { success: false, message: 'Emergency response link not found.' });
      return;
    }
    if (alert.status === 'resolved') {
      sendJson(res, 409, { success: false, message: 'Alert has already been resolved.' });
      return;
    }
    alert.status = outcome === 'called_emergency' ? 'manual_handoff_requested' : 'acknowledged';
    sendJson(res, 200, { success: true, data: { acknowledged: true, outcome, status: alert.status } });
    return;
  }

  // ── Admin Operations Console API ────────────────────────────
  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    await handleAdminApiRequest(req, res, method, pathname, parsedUrl);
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
      if (!Array.isArray(body.pings) || body.pings.length < 1) {
        sendJson(res, 400, { success: false, message: 'pings must contain at least 1 location ping.' });
        return;
      }
      if (body.pings.length > 100) {
        sendJson(res, 400, { success: false, message: 'Batch ping limit exceeded: maximum 100 pings per request.' });
        return;
      }
      const batch = body.pings;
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

function toAdminUserDto(u: StoredUser) {
  const suspension = adminSuspendedUsers.get(u.id);
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    phone: u.phone,
    isSuspended: suspension?.isSuspended ?? false,
    suspensionReason: suspension?.suspensionReason ?? null,
    createdAt: new Date(Date.now() - 14 * 86_400_000).toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function toAdminSessionDto(s: StoredSession) {
  const owner = usersById.get(s.userId);
  return {
    id: s.id,
    userId: s.userId,
    status: s.hasAlert ? 'sos' : s.status,
    startedAt: s.startedAt,
    endedAt: s.status === 'completed' ? s.lastPingAt : null,
    durationMinutes: 45,
    escalationLevel: s.hasAlert ? 2 : 0,
    lastLat: s.lastLat,
    lastLng: s.lastLng,
    destAddress: s.destAddress,
    user: owner ? toAdminUserDto(owner) : undefined,
  };
}

function toAdminAlertDto(a: StoredAlert) {
  const owner = usersById.get(a.userId);
  return {
    id: a.id,
    userId: a.userId,
    sessionId: a.sessionId,
    status: a.status,
    alertType: a.alertType,
    severity: a.severity,
    severityScore: a.severity === 'critical' ? 96 : a.severity === 'high' ? 82 : 54,
    resolvedAt: a.status === 'resolved' ? new Date().toISOString() : null,
    resolutionNote: null,
    createdAt: a.createdAt,
    lastLat: a.lastLat,
    lastLng: a.lastLng,
    user: owner ? toAdminUserDto(owner) : undefined,
  };
}

function toAdminZoneDto(z: StoredZone) {
  return {
    ...z,
    reportedById: [...usersById.keys()][0] ?? null,
    isActive: z.verificationStatus !== 'rejected',
  };
}

async function handleAdminApiRequest(
  req: IncomingMessage,
  res: ServerResponse,
  method: string,
  pathname: string,
  parsedUrl: URL
): Promise<void> {
  if (method === 'POST' && pathname === '/admin/login') {
    const body = await readJsonBody(req);
    const email = String(body.email ?? '').trim().toLowerCase();
    const password = String(body.password ?? '');
    const lockoutKey = `admin:${email}`;
    const retryAfter = getLockoutRetryAfter(lockoutKey);
    if (retryAfter !== null) {
      res.setHeader('Retry-After', String(retryAfter));
      sendJson(res, 429, {
        success: false,
        status: 429,
        message: 'Too many failed operator login attempts. Account temporarily locked.',
      });
      return;
    }

    const admin = adminsByEmail.get(email);
    if (!admin || !timingSafeVerifyPassword(password, admin.passwordSalt, admin.passwordHash)) {
      if (!admin) hashPassword(password, '0000000000000000');
      recordFailedLoginAttempt(lockoutKey);
      sendJson(res, 401, { success: false, status: 401, message: 'Invalid administrative credentials.' });
      return;
    }

    loginFailureTracker.delete(lockoutKey);
    const token = crypto.randomBytes(32).toString('hex');
    adminSessions.set(token, admin.id);
    setAdminSessionCookie(req, res, token);
    recordAdminAudit(admin, 'admin.login', 'admin_session', admin.id);
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: {
        admin: { id: admin.id, email: admin.email, name: admin.name, role: admin.role },
      },
    });
    return;
  }

  if (method === 'POST' && pathname === '/admin/forgot-password') {
    sendJson(res, 200, {
      success: true,
      status: 200,
      message: 'If that operator email is registered, recovery instructions have been dispatched.',
    });
    return;
  }

  if (method === 'POST' && pathname === '/admin/logout') {
    const cookies = parseCookies(req);
    if (cookies['sr_admin_session']) adminSessions.delete(cookies['sr_admin_session']);
    setAdminSessionCookie(req, res, null);
    sendJson(res, 200, { success: true, status: 200, data: { ok: true } });
    return;
  }

  const admin = getAuthenticatedAdmin(req);
  if (!admin) {
    sendJson(res, 401, { success: false, status: 401, message: 'Administrator authentication required.' });
    return;
  }

  if (method === 'GET' && pathname === '/admin/session') {
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: { admin: { id: admin.id, email: admin.email, name: admin.name, role: admin.role } },
    });
    return;
  }

  if (method === 'GET' && pathname === '/admin/health') {
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: { status: 'healthy', database: 'connected', timestamp: new Date().toISOString() },
    });
    return;
  }

  if (method === 'GET' && pathname === '/admin/dashboard') {
    const allUsers = [...usersById.values()];
    const trendDays = Array.from({ length: 7 }, (_, idx) => {
      const d = new Date(Date.now() - (6 - idx) * 86_400_000);
      return { date: d.toISOString().slice(0, 10), count: 14 + idx * 4 };
    });
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: {
        totalUsers: allUsers.length,
        activeUsers: allUsers.length,
        newUsersToday: 1,
        growthRate: 18.4,
        loginTrends: trendDays,
        deviceCounts: allUsers.length * 2,
        apiUsage: { requestsTotal: 1428, errorRatePct: 0.14 },
      },
    });
    return;
  }

  if (method === 'GET' && pathname === '/admin/dashboard/stats') {
    const allSessions = [...sessions.values()];
    const activeSessions = allSessions.filter((s) => s.status === 'active').length;
    const activeSos = alerts.filter((a) => a.status !== 'resolved').length;
    const pendingZones = zones.filter((z) => z.verificationStatus === 'pending').length;
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: {
        activeSessions,
        activeSos,
        pendingZones,
        totalUsers: usersById.size,
        activeAnomalies: activeSos,
        criticalAlerts: alerts.filter((a) => a.severity === 'critical' && a.status !== 'resolved').length,
        openIncidents: adminIncidents.filter((i) => i.status !== 'resolved').length,
        tripsToday: allSessions.length,
        highRiskAreaCount: zones.length,
        activeJobs: 2,
        queueHealth: 'healthy',
        queueCounts: { waiting: 0, active: 2, completed: 148, failed: 0 },
      },
    });
    return;
  }

  if (method === 'GET' && pathname === '/admin/dashboard/recent-alerts') {
    sendJson(res, 200, { success: true, status: 200, data: alerts.slice(0, 10).map(toAdminAlertDto) });
    return;
  }

  if (method === 'GET' && pathname === '/admin/dashboard/pending-moderation') {
    const pending = zones.filter((z) => z.verificationStatus === 'pending').map(toAdminZoneDto);
    sendJson(res, 200, { success: true, status: 200, data: pending.length ? pending : zones.slice(0, 5).map(toAdminZoneDto) });
    return;
  }

  if (method === 'GET' && pathname === '/admin/analytics') {
    const days = Array.from({ length: 7 }, (_, i) => new Date(Date.now() - (6 - i) * 86_400_000).toISOString().slice(0, 10));
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: {
        signups: days.map((date, i) => ({ date, count: 6 + i * 2 })),
        journeys: days.map((date, i) => ({ date, count: 18 + i * 5 })),
        alerts: days.map((date, i) => ({ date, count: i % 3 === 0 ? 3 : 1 })),
        zones: days.map((date, i) => ({ date, count: 2 + (i % 4) })),
        alertBreakdown: [
          { type: 'prolonged_stop', count: 5 },
          { type: 'off_route', count: 3 },
          { type: 'manual_sos', count: Math.max(1, alerts.length) },
        ],
        zoneBreakdown: [
          { category: 'poor_lighting', count: 4 },
          { category: 'isolated_area', count: 3 },
          { category: 'harassment', count: 2 },
        ],
      },
    });
    return;
  }

  if (method === 'GET' && pathname === '/admin/ui/metadata') {
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: {
        fraudCaseStatuses: [
          { value: 'open', label: 'Open' },
          { value: 'investigating', label: 'Investigating' },
          { value: 'resolved', label: 'Resolved' },
        ],
        incidentStatuses: [
          { value: 'open', label: 'Open' },
          { value: 'investigating', label: 'Investigating' },
          { value: 'mitigated', label: 'Mitigated' },
          { value: 'resolved', label: 'Resolved' },
        ],
        supportTicketStatuses: [
          { value: 'open', label: 'Open' },
          { value: 'in_progress', label: 'In Progress' },
          { value: 'closed', label: 'Closed' },
        ],
        accessGrantDurations: [
          { value: 60, label: '1 hour' },
          { value: 240, label: '4 hours' },
          { value: 1440, label: '24 hours' },
        ],
        userStandingFilters: [
          { value: '', label: 'All citizens' },
          { value: 'false', label: 'Active' },
          { value: 'true', label: 'Suspended' },
        ],
        webhookMethods: [
          { value: 'POST', label: 'POST' },
          { value: 'PUT', label: 'PUT' },
        ],
        automation: {
          triggers: [
            { value: 'checkin.missed', label: 'Missed Check-In' },
            { value: 'anomaly.created', label: 'Anomaly Created' },
            { value: 'identity.duress_detected', label: 'Covert Duress Login' },
          ],
          conditionFields: [
            { value: 'severity', label: 'Severity' },
            { value: 'escalationLevel', label: 'Escalation Level' },
          ],
          actions: [
            { value: 'notify_primary_contacts', label: 'Notify Primary Contacts' },
            { value: 'open_p1_incident', label: 'Open P1 Incident' },
          ],
        },
      },
    });
    return;
  }

  if (method === 'GET' && pathname === '/admin/users') {
    const search = (parsedUrl.searchParams.get('search') ?? '').trim().toLowerCase();
    const suspended = parsedUrl.searchParams.get('suspended');
    let list = [...usersById.values()].map(toAdminUserDto);
    if (search) {
      list = list.filter(
        (u) =>
          u.name.toLowerCase().includes(search) ||
          u.email.toLowerCase().includes(search) ||
          u.phone.toLowerCase().includes(search)
      );
    }
    if (suspended === 'true') list = list.filter((u) => u.isSuspended);
    if (suspended === 'false') list = list.filter((u) => !u.isSuspended);
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: list,
      meta: { total: list.length, page: 1, limit: 25, pages: 1 },
    });
    return;
  }

  if (method === 'GET' && pathname === '/admin/users/export') {
    sendJson(res, 200, { success: true, status: 200, data: [...usersById.values()].map(toAdminUserDto) });
    return;
  }

  const userDetailMatch = pathname.match(/^\/admin\/users\/([^/]+)(?:\/([^/]+))?$/);
  if (userDetailMatch) {
    const targetId = decodeURIComponent(userDetailMatch[1]!);
    const sub = userDetailMatch[2];
    const target = usersById.get(targetId);
    if (!target) {
      sendJson(res, 404, { success: false, status: 404, message: 'Citizen record not found.' });
      return;
    }
    if (!sub && method === 'GET') {
      sendJson(res, 200, { success: true, status: 200, data: toAdminUserDto(target) });
      return;
    }
    if (sub === 'journeys' && method === 'GET') {
      sendJson(res, 200, {
        success: true,
        status: 200,
        data: [...sessions.values()].filter((s) => s.userId === target.id).map(toAdminSessionDto),
      });
      return;
    }
    if (sub === 'alerts' && method === 'GET') {
      sendJson(res, 200, {
        success: true,
        status: 200,
        data: alerts.filter((a) => a.userId === target.id).map(toAdminAlertDto),
      });
      return;
    }
    if (sub === 'contacts' && method === 'GET') {
      sendJson(res, 200, {
        success: true,
        status: 200,
        data: contacts.filter((c) => c.userId === target.id),
      });
      return;
    }
    if (sub === 'zone-reports' && method === 'GET') {
      sendJson(res, 200, { success: true, status: 200, data: zones.map(toAdminZoneDto) });
      return;
    }
    if (sub === 'evidence' && method === 'GET') {
      sendJson(res, 200, {
        success: true,
        status: 200,
        data: evidenceEntries.filter((e) => e.userId === target.id),
      });
      return;
    }
    if (sub === 'intelligence' && method === 'GET') {
      sendJson(res, 200, {
        success: true,
        status: 200,
        data: {
          user: toAdminUserDto(target),
          riskScore: 18,
          riskLevel: 'low',
          journeysCount: [...sessions.values()].filter((s) => s.userId === target.id).length,
          alertsCount: alerts.filter((a) => a.userId === target.id).length,
          timeline: adminAuditLogs.slice(0, 5),
        },
      });
      return;
    }
    if (sub === 'suspend' && method === 'PUT') {
      const body = await readJsonBody(req);
      const suspend = Boolean(body.suspend);
      adminSuspendedUsers.set(target.id, {
        isSuspended: suspend,
        suspensionReason: typeof body.reason === 'string' ? body.reason : null,
      });
      recordAdminAudit(admin, suspend ? 'user.suspended' : 'user.reinstated', 'user', target.id);
      sendJson(res, 200, { success: true, status: 200, data: toAdminUserDto(target) });
      return;
    }
  }

  if (method === 'GET' && pathname === '/admin/journeys') {
    const list = [...sessions.values()].map(toAdminSessionDto);
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: list,
      meta: { total: list.length, page: 1, limit: 25, pages: 1 },
    });
    return;
  }

  const journeyEndMatch = pathname.match(/^\/admin\/journeys\/([^/]+)\/end$/);
  if (method === 'POST' && journeyEndMatch) {
    const target = sessions.get(decodeURIComponent(journeyEndMatch[1]!));
    if (target) {
      target.status = 'completed';
      recordAdminAudit(admin, 'journey.force_ended', 'journey', target.id);
    }
    sendJson(res, 200, { success: true, status: 200, data: target ? toAdminSessionDto(target) : null });
    return;
  }

  if (method === 'GET' && pathname === '/admin/alerts') {
    const list = alerts.map(toAdminAlertDto);
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: list,
      meta: { total: list.length, page: 1, limit: 25, pages: 1 },
    });
    return;
  }

  const adminAlertResolveMatch = pathname.match(/^\/admin\/alerts\/([^/]+)\/resolve$/);
  if (method === 'PUT' && adminAlertResolveMatch) {
    const target = alerts.find((a) => a.id === decodeURIComponent(adminAlertResolveMatch[1]!));
    if (!target) {
      sendJson(res, 404, { success: false, status: 404, message: 'Alert not found.' });
      return;
    }
    target.status = 'resolved';
    target.isRead = true;
    recordAdminAudit(admin, 'alert.resolved', 'alert', target.id);
    sendJson(res, 200, { success: true, status: 200, data: toAdminAlertDto(target) });
    return;
  }

  if (method === 'GET' && pathname === '/admin/zones') {
    sendJson(res, 200, { success: true, status: 200, data: zones.map(toAdminZoneDto) });
    return;
  }

  const adminZoneVerifyMatch = pathname.match(/^\/admin\/zones\/([^/]+)\/verify$/);
  if (method === 'PUT' && adminZoneVerifyMatch) {
    const body = await readJsonBody(req);
    const target = zones.find((z) => z.id === decodeURIComponent(adminZoneVerifyMatch[1]!));
    if (!target) {
      sendJson(res, 404, { success: false, status: 404, message: 'Zone not found.' });
      return;
    }
    target.verificationStatus = body.status === 'rejected' ? 'rejected' : 'verified';
    recordAdminAudit(admin, `zone.${target.verificationStatus}`, 'unsafe_zone', target.id);
    sendJson(res, 200, { success: true, status: 200, data: toAdminZoneDto(target) });
    return;
  }

  const adminZoneDeleteMatch = pathname.match(/^\/admin\/zones\/([^/]+)$/);
  if (method === 'DELETE' && adminZoneDeleteMatch) {
    const idx = zones.findIndex((z) => z.id === decodeURIComponent(adminZoneDeleteMatch[1]!));
    if (idx !== -1) {
      const [removed] = zones.splice(idx, 1);
      recordAdminAudit(admin, 'zone.deleted', 'unsafe_zone', removed?.id ?? null);
    }
    sendJson(res, 200, { success: true, status: 200, data: { deleted: true } });
    return;
  }

  if (method === 'GET' && pathname === '/admin/escalations/active') {
    const active = alerts
      .filter((a) => a.status !== 'resolved')
      .map((a) => ({
        id: `esc-${a.id}`,
        sessionId: a.sessionId ?? '',
        alertId: a.id,
        attemptedAt: a.createdAt,
        outcome: 'delivered',
        alert: toAdminAlertDto(a),
        contact: contacts.find((c) => c.userId === a.userId) ?? null,
      }));
    sendJson(res, 200, { success: true, status: 200, data: active });
    return;
  }

  if (method === 'POST' && /^\/admin\/escalations\/[^/]+\/(escalate|resolve)$/.test(pathname)) {
    recordAdminAudit(admin, 'escalation.updated', 'escalation', pathname);
    sendJson(res, 200, { success: true, status: 200, data: { updated: true } });
    return;
  }

  if (method === 'GET' && (pathname === '/admin/audit-logs' || pathname === '/admin/audit')) {
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: adminAuditLogs,
      meta: { total: adminAuditLogs.length, page: 1, limit: 50, pages: 1 },
    });
    return;
  }

  if (method === 'GET' && pathname === '/admin/roles') {
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: [
        { id: 'role-super-admin', name: 'super_admin', description: 'Full operations, security, and governance access.' },
        { id: 'role-triage', name: 'triage_operator', description: 'Live distress alert triage and trusted contact handoff.' },
        { id: 'role-moderator', name: 'zone_moderator', description: 'Community unsafe zone review and verification.' },
      ],
    });
    return;
  }

  if (method === 'GET' && pathname === '/admin/operations/live') {
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: {
        activeJourneys: [...sessions.values()].filter((s) => s.status === 'active').map(toAdminSessionDto),
        activeAlerts: alerts.filter((a) => a.status !== 'resolved').map(toAdminAlertDto),
        zones: zones.map(toAdminZoneDto),
      },
    });
    return;
  }

  if (method === 'GET' && pathname === '/admin/risk/dashboard') {
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: { highRiskUsers: 0, openFraudCases: adminFraudCases.length, impossibleTravelCount: 0, threatIndex: 12 },
    });
    return;
  }

  if (method === 'GET' && (pathname === '/admin/risk/entities' || pathname === '/admin/risk/high-risk-users')) {
    sendJson(res, 200, { success: true, status: 200, data: [] });
    return;
  }

  if (pathname === '/admin/fraud/cases') {
    if (method === 'GET') {
      sendJson(res, 200, { success: true, status: 200, data: adminFraudCases, meta: { total: adminFraudCases.length, page: 1, limit: 25 } });
      return;
    }
    if (method === 'POST') {
      const body = await readJsonBody(req);
      const item = { id: crypto.randomUUID(), ...body, status: 'open', createdAt: new Date().toISOString() };
      adminFraudCases.unshift(item);
      sendJson(res, 201, { success: true, status: 201, data: item });
      return;
    }
  }

  if (pathname === '/admin/support/tickets') {
    if (method === 'GET') {
      sendJson(res, 200, { success: true, status: 200, data: adminSupportTickets, meta: { total: adminSupportTickets.length, page: 1, limit: 25 } });
      return;
    }
    if (method === 'POST') {
      const body = await readJsonBody(req);
      const item = { id: crypto.randomUUID(), ...body, status: 'open', createdAt: new Date().toISOString() };
      adminSupportTickets.unshift(item);
      sendJson(res, 201, { success: true, status: 201, data: item });
      return;
    }
  }

  if (pathname === '/admin/incidents') {
    if (method === 'GET') {
      sendJson(res, 200, { success: true, status: 200, data: adminIncidents, meta: { total: adminIncidents.length, page: 1, limit: 25 } });
      return;
    }
    if (method === 'POST') {
      const body = await readJsonBody(req);
      const item = { id: `INC-2026-0${adminIncidents.length + 15}`, ...body, status: 'open', createdAt: new Date().toISOString() };
      adminIncidents.unshift(item);
      sendJson(res, 201, { success: true, status: 201, data: item });
      return;
    }
  }

  if (pathname === '/admin/feature-flags') {
    if (method === 'GET') {
      sendJson(res, 200, { success: true, status: 200, data: adminFeatureFlags, meta: { total: adminFeatureFlags.length, page: 1, limit: 25 } });
      return;
    }
    if (method === 'POST') {
      const body = await readJsonBody(req);
      const created = {
        id: crypto.randomUUID(),
        key: String(body.key ?? 'custom_flag'),
        name: String(body.name ?? body.key ?? 'Feature Flag'),
        description: String(body.description ?? ''),
        enabled: Boolean(body.enabled),
        rolloutPercentage: Number(body.rolloutPercentage ?? 100),
        updatedAt: new Date().toISOString(),
      };
      adminFeatureFlags.unshift(created);
      recordAdminAudit(admin, 'feature_flag.created', 'feature_flag', created.key);
      sendJson(res, 201, { success: true, status: 201, data: created });
      return;
    }
  }

  const flagPatchMatch = pathname.match(/^\/admin\/feature-flags\/([^/]+)$/);
  if (method === 'PATCH' && flagPatchMatch) {
    const body = await readJsonBody(req);
    const flag = adminFeatureFlags.find((f) => f.id === decodeURIComponent(flagPatchMatch[1]!));
    if (flag) {
      if (typeof body.enabled === 'boolean') flag.enabled = body.enabled;
      if (typeof body.rolloutPercentage === 'number') flag.rolloutPercentage = body.rolloutPercentage;
      flag.updatedAt = new Date().toISOString();
      recordAdminAudit(admin, 'feature_flag.updated', 'feature_flag', flag.key);
    }
    sendJson(res, 200, { success: true, status: 200, data: flag ?? null });
    return;
  }

  if (pathname === '/admin/governance/grants') {
    if (method === 'GET') {
      sendJson(res, 200, { success: true, status: 200, data: adminAccessGrants, meta: { total: adminAccessGrants.length, page: 1, limit: 25 } });
      return;
    }
    if (method === 'POST') {
      const body = await readJsonBody(req);
      const grant = { id: crypto.randomUUID(), ...body, status: 'active', createdAt: new Date().toISOString() };
      adminAccessGrants.unshift(grant);
      sendJson(res, 201, { success: true, status: 201, data: grant });
      return;
    }
  }

  if (pathname === '/admin/automations') {
    if (method === 'GET') {
      sendJson(res, 200, { success: true, status: 200, data: adminAutomations, meta: { total: adminAutomations.length, page: 1, limit: 25 } });
      return;
    }
    if (method === 'POST') {
      const body = await readJsonBody(req);
      const item = { id: crypto.randomUUID(), ...body, enabled: true, createdAt: new Date().toISOString() };
      adminAutomations.unshift(item);
      sendJson(res, 201, { success: true, status: 201, data: item });
      return;
    }
  }

  if (method === 'GET' && pathname === '/admin/security/events') {
    sendJson(res, 200, { success: true, status: 200, data: adminAuditLogs });
    return;
  }

  if (method === 'GET' && pathname === '/admin/security/threats') {
    sendJson(res, 200, { success: true, status: 200, data: [] });
    return;
  }

  if (method === 'GET' && pathname === '/admin/reports/metadata') {
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: { tables: ['users', 'travel_sessions', 'alerts', 'unsafe_zones', 'audit_logs'] },
    });
    return;
  }

  if (method === 'POST' && pathname === '/admin/reports/query') {
    sendJson(res, 200, { success: true, status: 200, data: { rows: [...usersById.values()].map(toAdminUserDto), rowCount: usersById.size } });
    return;
  }

  if (method === 'GET' && pathname === '/admin/webhooks/events') {
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: ['alert.escalated', 'anomaly.created', 'checkin.missed', 'identity.duress_detected', 'community.zone_flagged'],
    });
    return;
  }

  if (method === 'GET' && pathname === '/admin/webhooks/stats') {
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: { total: adminWebhooks.length, active: adminWebhooks.filter((w) => w.enabled).length, deliverySuccessRate: 99.6 },
    });
    return;
  }

  if (pathname === '/admin/webhooks') {
    if (method === 'GET') {
      sendJson(res, 200, { success: true, status: 200, data: adminWebhooks });
      return;
    }
    if (method === 'POST') {
      const body = await readJsonBody(req);
      const url = String(body.url ?? '');
      if (!url.startsWith('https://')) {
        sendJson(res, 400, { success: false, status: 400, message: 'Webhook URL must use HTTPS.' });
        return;
      }
      const created = {
        id: crypto.randomUUID(),
        name: String(body.name ?? 'Custom Webhook'),
        url,
        events: Array.isArray(body.events) ? body.events.map(String) : ['alert.escalated'],
        method: String(body.method ?? 'POST'),
        enabled: true,
        isActive: true,
        signPayload: body.signPayload !== false,
        timeoutSeconds: Number(body.timeoutSeconds ?? 10),
        maxRetries: Number(body.maxRetries ?? 3),
        secretPreview: `whsec_••••••••${crypto.randomBytes(2).toString('hex')}`,
        createdAt: new Date().toISOString(),
      };
      adminWebhooks.unshift(created);
      recordAdminAudit(admin, 'webhook.created', 'webhook', created.id);
      sendJson(res, 201, { success: true, status: 201, data: created });
      return;
    }
  }

  const webhookActionMatch = pathname.match(/^\/admin\/webhooks\/([^/]+)(?:\/([^/]+))?$/);
  if (webhookActionMatch) {
    const whId = decodeURIComponent(webhookActionMatch[1]!);
    const action = webhookActionMatch[2];
    const wh = adminWebhooks.find((w) => w.id === whId);
    if (!wh) {
      sendJson(res, 404, { success: false, status: 404, message: 'Webhook not found.' });
      return;
    }
    if (!action && method === 'DELETE') {
      adminWebhooks.splice(adminWebhooks.indexOf(wh), 1);
      sendJson(res, 200, { success: true, status: 200, data: { deleted: true } });
      return;
    }
    if (action === 'toggle' || action === 'disable' || action === 'enable') {
      wh.enabled = action === 'enable' ? true : action === 'disable' ? false : !wh.enabled;
      wh.isActive = wh.enabled;
      sendJson(res, 200, { success: true, status: 200, data: wh });
      return;
    }
    if (action === 'test') {
      sendJson(res, 200, { success: true, status: 200, data: { delivered: true, statusCode: 200 } });
      return;
    }
    if (action === 'deliveries') {
      sendJson(res, 200, { success: true, status: 200, data: [], meta: { total: 0, page: 1, limit: 25 } });
      return;
    }
    sendJson(res, 200, { success: true, status: 200, data: wh });
    return;
  }

  sendJson(res, 404, { success: false, status: 404, message: `Admin endpoint not found: ${method} ${pathname}` });
}
