import crypto from 'node:crypto';
import type { IncomingHttpHeaders, ServerResponse } from 'node:http';
import { PayloadTooLargeError, ValidationError } from './errors.js';

export const MIN_SECRET_LENGTH = 32;

const PLACEHOLDER_SECRET_PATTERNS = [
  /^<.+>$/,
  /^replace[_-]?with/i,
  /^change[_-]?me/i,
  /^your[_-]/i,
  /^placeholder/i,
  /^example/i,
  /^todo/i,
];

const STRICT_BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

export function isExplicitTestMode(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV?.trim().toLowerCase() === 'test';
}

function isPlaceholderSecret(value: string): boolean {
  return PLACEHOLDER_SECRET_PATTERNS.some((pattern) => pattern.test(value));
}

export interface ResolveSecretOptions {
  readonly explicitValue?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly fallbackEnvNames?: readonly string[];
  readonly minLength?: number;
  readonly allowEphemeralInTest?: boolean;
}

/**
 * Resolves and validates a required secret string at startup.
 * Fails fast on missing, whitespace-only, placeholder, or undersized secrets.
 * Ephemeral random fallback keys are strictly limited to explicit NODE_ENV=test mode.
 */
export function resolveRequiredSecret(
  envName: string,
  options: ResolveSecretOptions = {}
): string {
  const env = options.env ?? process.env;
  const minLength = options.minLength ?? MIN_SECRET_LENGTH;
  const allowEphemeralInTest = options.allowEphemeralInTest ?? true;

  let raw: string | undefined;
  let sourceName = envName;

  if (options.explicitValue !== undefined) {
    raw = options.explicitValue;
  } else {
    const candidates = [envName, ...(options.fallbackEnvNames ?? [])];
    for (const candidate of candidates) {
      const candidateVal = env[candidate];
      if (candidateVal !== undefined) {
        raw = candidateVal;
        sourceName = candidate;
        break;
      }
    }
  }

  if (raw === undefined || raw.trim() === '') {
    if (allowEphemeralInTest && isExplicitTestMode(env)) {
      return crypto.randomBytes(32).toString('hex');
    }
    throw new Error(
      `Missing required secret ${envName}. Set ${envName} to a cryptographically strong value of at least ${minLength} characters (generated fallback keys are only permitted when NODE_ENV=test).`
    );
  }

  const value = raw.trim();
  if (isPlaceholderSecret(value)) {
    throw new Error(
      `Secret ${sourceName} is set to an unreplaced placeholder value. Provide a cryptographically generated secret of at least ${minLength} characters.`
    );
  }
  if (value.length < minLength || Buffer.byteLength(value, 'utf8') < minLength) {
    throw new Error(
      `Secret ${sourceName} is too short (received ${value.length} chars; minimum is ${minLength} characters).`
    );
  }
  return value;
}

export interface ResolveAesKeyOptions {
  readonly explicitKey?: Buffer;
  readonly env?: NodeJS.ProcessEnv;
  readonly allowEphemeralInTest?: boolean;
}

/**
 * Resolves and strictly validates a 32-byte base64-encoded AES-256 key at startup.
 * Rejects missing keys (outside NODE_ENV=test), placeholder values, non-canonical base64,
 * and decoded lengths other than 32 bytes.
 */
export function resolveAes256KeyBase64(
  envName = 'DATA_ENCRYPTION_KEY_BASE64',
  options: ResolveAesKeyOptions = {}
): Buffer {
  const env = options.env ?? process.env;
  const allowEphemeralInTest = options.allowEphemeralInTest ?? true;

  if (options.explicitKey !== undefined) {
    if (!Buffer.isBuffer(options.explicitKey) || options.explicitKey.length !== 32) {
      throw new Error(
        `${envName} explicit key must be a 32-byte Buffer (received ${options.explicitKey?.length ?? 0} bytes).`
      );
    }
    return options.explicitKey;
  }

  const raw = env[envName];
  if (raw === undefined || raw.trim() === '') {
    if (allowEphemeralInTest && isExplicitTestMode(env)) {
      return crypto.randomBytes(32);
    }
    throw new Error(
      `Missing required encryption key ${envName}. Set ${envName} to a valid 32-byte base64 key (e.g. 'openssl rand -base64 32'); generated fallback keys are only permitted when NODE_ENV=test.`
    );
  }

  const trimmed = raw.trim();
  if (isPlaceholderSecret(trimmed)) {
    throw new Error(
      `Encryption key ${envName} is set to an unreplaced placeholder value. Provide a valid 32-byte base64-encoded key.`
    );
  }
  if (trimmed.length % 4 !== 0 || !STRICT_BASE64_PATTERN.test(trimmed)) {
    throw new Error(
      `Encryption key ${envName} is not valid canonical base64. Generate a valid 32-byte key with 'openssl rand -base64 32'.`
    );
  }

  const decoded = Buffer.from(trimmed, 'base64');
  if (decoded.toString('base64') !== trimmed) {
    throw new Error(
      `Encryption key ${envName} has invalid base64 encoding or non-canonical padding.`
    );
  }
  if (decoded.length !== 32) {
    throw new Error(
      `Encryption key ${envName} must decode to exactly 32 bytes for AES-256-GCM (received ${decoded.length} bytes).`
    );
  }
  return decoded;
}

export function resolveInternalServiceSecret(
  explicitValue?: string,
  env: NodeJS.ProcessEnv = process.env
): string {
  return resolveRequiredSecret('INTERNAL_SERVICE_TOKEN', {
    explicitValue,
    env,
    fallbackEnvNames: ['INTERNAL_GATEWAY_SECRET'],
    minLength: MIN_SECRET_LENGTH,
  });
}

export const GATEWAY_IDENTITY_HEADERS = [
  'x-saferoam-user-id',
  'x-saferoam-is-admin',
  'x-saferoam-is-duress',
  'x-saferoam-mfa-verified',
  'x-saferoam-role',
  'x-saferoam-gateway-ts',
  'x-saferoam-gateway-sig',
  'x-saferoam-internal-token',
] as const;

export const ADMIN_ROLES = [
  'super_admin',
  'safety_operator',
  'moderator',
  'auditor',
] as const;

export type AdminRole = (typeof ADMIN_ROLES)[number];
export type UserRole = 'user' | 'admin' | AdminRole;

export type AdminPermission =
  | 'dashboard:read'
  | 'users:read'
  | 'users:update'
  | 'users:suspend'
  | 'users:delete'
  | 'users:export'
  | 'users:contacts:read'
  | 'users:evidence:read'
  | 'journeys:read'
  | 'journeys:end'
  | 'alerts:read'
  | 'alerts:resolve'
  | 'zones:read'
  | 'zones:verify'
  | 'zones:delete'
  | 'escalations:read'
  | 'escalations:escalate'
  | 'escalations:resolve'
  | 'locations:read_sensitive'
  | 'audit:read'
  | 'flags:read'
  | 'flags:write'
  | 'webhooks:read'
  | 'webhooks:write'
  | 'incidents:read'
  | 'incidents:write'
  | 'support_tickets:read'
  | 'support_tickets:write'
  | 'governance:read'
  | 'governance:request'
  | 'governance:approve'
  | 'governance:revoke';

const ALL_ADMIN_PERMISSIONS: readonly AdminPermission[] = [
  'dashboard:read',
  'users:read',
  'users:update',
  'users:suspend',
  'users:delete',
  'users:export',
  'users:contacts:read',
  'users:evidence:read',
  'journeys:read',
  'journeys:end',
  'alerts:read',
  'alerts:resolve',
  'zones:read',
  'zones:verify',
  'zones:delete',
  'escalations:read',
  'escalations:escalate',
  'escalations:resolve',
  'locations:read_sensitive',
  'audit:read',
  'flags:read',
  'flags:write',
  'webhooks:read',
  'webhooks:write',
  'incidents:read',
  'incidents:write',
  'support_tickets:read',
  'support_tickets:write',
  'governance:read',
  'governance:request',
  'governance:approve',
  'governance:revoke',
];

export const ADMIN_ROLE_PERMISSIONS: Readonly<Record<AdminRole, readonly AdminPermission[]>> = {
  super_admin: ALL_ADMIN_PERMISSIONS,
  safety_operator: [
    'dashboard:read',
    'users:read',
    'users:contacts:read',
    'journeys:read',
    'journeys:end',
    'alerts:read',
    'alerts:resolve',
    'zones:read',
    'zones:verify',
    'escalations:read',
    'escalations:escalate',
    'escalations:resolve',
    'locations:read_sensitive',
    'incidents:read',
    'incidents:write',
    'support_tickets:read',
    'support_tickets:write',
    'governance:read',
    'governance:request',
  ],
  moderator: [
    'dashboard:read',
    'users:read',
    'journeys:read',
    'alerts:read',
    'zones:read',
    'zones:verify',
    'zones:delete',
    'governance:read',
    'governance:request',
  ],
  auditor: [
    'dashboard:read',
    'users:read',
    'journeys:read',
    'alerts:read',
    'zones:read',
    'escalations:read',
    'audit:read',
    'flags:read',
    'webhooks:read',
    'incidents:read',
    'support_tickets:read',
    'governance:read',
  ],
};

export function isAdminRole(role: string | null | undefined): boolean {
  if (!role) return false;
  return role === 'admin' || (ADMIN_ROLES as readonly string[]).includes(role);
}

export function normalizeAdminRole(role: string | null | undefined): AdminRole | null {
  if (!role) return null;
  if (role === 'admin') return 'super_admin';
  return (ADMIN_ROLES as readonly string[]).includes(role) ? (role as AdminRole) : null;
}

export function listAdminPermissions(role: string | null | undefined): AdminPermission[] {
  const normalized = normalizeAdminRole(role);
  if (!normalized) return [];
  return [...ADMIN_ROLE_PERMISSIONS[normalized]];
}

export function hasAdminPermission(
  role: string | null | undefined,
  permission: AdminPermission
): boolean {
  const normalized = normalizeAdminRole(role);
  if (!normalized) return false;
  return ADMIN_ROLE_PERMISSIONS[normalized].includes(permission);
}

export interface GatewayIdentity {
  readonly userId: string;
  readonly isAdmin: boolean;
  readonly isDuress: boolean;
  readonly mfaVerified?: boolean;
  readonly role?: string;
}

export interface SessionClaims {
  sub: string;
  email: string;
  name: string;
  role?: UserRole;
  isAdmin?: boolean;
  isDuress: boolean;
  mfaVerified?: boolean;
  jti: string;
  sid?: string;
  iat: number;
  iatMs?: number;
  exp: number;
}

export const ACCESS_TOKEN_TTL_SECONDS = 900; // 15 minutes
export const REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
export const ADMIN_SESSION_IDLE_TTL_SECONDS = 30 * 60; // 30 minutes idle
export const ADMIN_SESSION_MAX_TTL_SECONDS = 8 * 60 * 60; // 8 hours absolute max

export interface RefreshTokenClaims {
  typ: 'refresh';
  scope: 'refresh_only';
  aud?: 'user' | 'admin';
  authTimeMs?: number;
  sub: string;
  role?: UserRole;
  isAdmin?: boolean;
  isDuress: boolean;
  mfaVerified?: boolean;
  /** Session family ID shared across the rotation chain. */
  sid: string;
  /** Paired access token jti minted alongside this refresh token. */
  jti: string;
  /** Unique single-use refresh token identifier. */
  rtid: string;
  iat: number;
  iatMs?: number;
  exp: number;
}

/**
 * Returns true only for native Android requests carrying X-SafeRoam-Client: android
 * with neither a Cookie header nor a browser Origin header.
 */
export function isNativeAndroidClient(headers: IncomingHttpHeaders): boolean {
  const clientHeader = headers['x-saferoam-client'];
  const isAndroid =
    typeof clientHeader === 'string' && clientHeader.trim().toLowerCase() === 'android';
  if (!isAndroid) return false;
  const cookie = headers.cookie;
  if (typeof cookie === 'string' && cookie.trim().length > 0) return false;
  const origin = headers.origin;
  if (typeof origin === 'string' && origin.trim().length > 0) return false;
  return true;
}

export function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    // Perform a dummy constant-time comparison to avoid early-return timing leakage
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (!key) continue;
    const rawVal = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

function gatewaySignaturePayload(ts: number, identity: GatewayIdentity): string {
  return `${ts}:${identity.userId}:${identity.isAdmin ? '1' : '0'}:${identity.isDuress ? '1' : '0'}:${identity.mfaVerified ? '1' : '0'}:${identity.role ?? ''}`;
}

export function signGatewayIdentityHeaders(
  identity: GatewayIdentity,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000)
): Record<string, string> {
  const normalizedRole = identity.role ? String(identity.role).trim() : '';
  const normalized: GatewayIdentity = {
    userId: identity.userId,
    isAdmin: Boolean(identity.isAdmin),
    isDuress: Boolean(identity.isDuress),
    mfaVerified: Boolean(identity.mfaVerified),
    role: normalizedRole,
  };
  const payload = gatewaySignaturePayload(nowSec, normalized);
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return {
    'x-saferoam-user-id': normalized.userId,
    'x-saferoam-is-admin': normalized.isAdmin ? 'true' : 'false',
    'x-saferoam-is-duress': normalized.isDuress ? 'true' : 'false',
    'x-saferoam-mfa-verified': normalized.mfaVerified ? 'true' : 'false',
    'x-saferoam-role': normalizedRole,
    'x-saferoam-gateway-ts': String(nowSec),
    'x-saferoam-gateway-sig': sig,
  };
}

export function verifyGatewayIdentityHeaders(
  headers: IncomingHttpHeaders,
  secret: string,
  maxSkewSec = 60
): GatewayIdentity | null {
  const rawUserId = headers['x-saferoam-user-id'];
  const rawTs = headers['x-saferoam-gateway-ts'];
  const rawSig = headers['x-saferoam-gateway-sig'];
  if (typeof rawUserId !== 'string' || !rawUserId.trim()) return null;
  if (typeof rawTs !== 'string' || typeof rawSig !== 'string' || !rawSig) return null;

  const ts = Number.parseInt(rawTs, 10);
  if (!Number.isFinite(ts)) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - ts) > maxSkewSec) return null;

  const rawRole = typeof headers['x-saferoam-role'] === 'string' ? headers['x-saferoam-role'].trim() : '';
  const identity: GatewayIdentity = {
    userId: rawUserId.trim(),
    isAdmin: headers['x-saferoam-is-admin'] === 'true',
    isDuress: headers['x-saferoam-is-duress'] === 'true',
    mfaVerified: headers['x-saferoam-mfa-verified'] === 'true',
    role: rawRole,
  };
  const expected = crypto
    .createHmac('sha256', secret)
    .update(gatewaySignaturePayload(ts, identity))
    .digest('hex');

  if (!timingSafeEqualString(rawSig, expected)) {
    return null;
  }
  return identity;
}

export function verifyInternalServiceToken(
  headers: IncomingHttpHeaders,
  expectedSecret: string
): boolean {
  const provided = headers['x-saferoam-internal-token'];
  if (typeof provided !== 'string' || !provided || !expectedSecret) {
    return false;
  }
  return timingSafeEqualString(provided, expectedSecret);
}

export function applyApiSecurityHeaders(res: ServerResponse): void {
  if (res.headersSent) return;
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
}

export function signSessionToken(
  payload: Omit<SessionClaims, 'exp' | 'iat' | 'iatMs'>,
  signingSecret: string,
  ttlSeconds = 900,
  nowMs = Date.now()
): string {
  const iat = Math.floor(nowMs / 1000);
  const body = Buffer.from(
    JSON.stringify({ ...payload, iat, iatMs: nowMs, exp: iat + ttlSeconds })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', signingSecret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySignedSessionToken(
  token: string,
  signingSecret: string,
  nowMs = Date.now()
): SessionClaims | null {
  const parsed = verifySignedSessionTokenIgnoreExpiry(token, signingSecret);
  if (!parsed) return null;
  if (parsed.exp < Math.floor(nowMs / 1000)) return null;
  return parsed;
}

export function verifySignedSessionTokenIgnoreExpiry(
  token: string,
  signingSecret: string
): SessionClaims | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', signingSecret).update(body).digest('base64url');
  if (!timingSafeEqualString(sig, expected)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionClaims & {
      typ?: string;
      scope?: string;
    };
    if (!parsed || typeof parsed.sub !== 'string' || typeof parsed.exp !== 'number') return null;
    // Never accept an offline SOS capability token or refresh token as a session access token.
    if (
      parsed.typ === 'sos_capability' ||
      parsed.scope === 'sos_only' ||
      parsed.typ === 'refresh' ||
      parsed.scope === 'refresh_only'
    ) {
      return null;
    }
    // Reject any token missing a valid numeric iat (required for session_revoked_before enforcement).
    if (typeof parsed.iat !== 'number' || !Number.isFinite(parsed.iat) || parsed.iat <= 0) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function signRefreshToken(
  payload: Omit<RefreshTokenClaims, 'typ' | 'scope' | 'exp' | 'iat' | 'iatMs'>,
  signingSecret: string,
  ttlSeconds = REFRESH_TOKEN_TTL_SECONDS,
  nowMs = Date.now()
): string {
  const iat = Math.floor(nowMs / 1000);
  const body = Buffer.from(
    JSON.stringify({
      ...payload,
      typ: 'refresh' as const,
      scope: 'refresh_only' as const,
      iat,
      iatMs: nowMs,
      exp: iat + ttlSeconds,
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', signingSecret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySignedRefreshTokenIgnoreExpiry(
  token: string,
  signingSecret: string
): RefreshTokenClaims | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', signingSecret).update(body).digest('base64url');
  if (!timingSafeEqualString(sig, expected)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as RefreshTokenClaims;
    if (
      !parsed ||
      parsed.typ !== 'refresh' ||
      parsed.scope !== 'refresh_only' ||
      typeof parsed.sub !== 'string' ||
      typeof parsed.sid !== 'string' ||
      typeof parsed.jti !== 'string' ||
      typeof parsed.rtid !== 'string' ||
      typeof parsed.exp !== 'number' ||
      typeof parsed.iat !== 'number' ||
      !Number.isFinite(parsed.iat) ||
      parsed.iat <= 0
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function verifySignedRefreshToken(
  token: string,
  signingSecret: string,
  nowMs = Date.now()
): RefreshTokenClaims | null {
  const parsed = verifySignedRefreshTokenIgnoreExpiry(token, signingSecret);
  if (!parsed) return null;
  if (parsed.exp < Math.floor(nowMs / 1000)) return null;
  return parsed;
}

// ── Domain-Separated Offline SOS Capability Tokens ───────────────────────────
export const OFFLINE_SOS_TOKEN_HEADER = 'x-saferoam-sos-token';
export const OFFLINE_SOS_TOKEN_MAX_TTL_SECONDS = 24 * 60 * 60; // 24 hours
export const OFFLINE_SOS_TOKEN_BUFFER_SECONDS = 2 * 60 * 60; // +2h buffer past expected journey end

export interface OfflineSosTokenClaims {
  readonly typ: 'sos_capability';
  readonly scope: 'sos_only';
  readonly sub: string;
  readonly sessionId: string;
  readonly jti: string;
  readonly isDuress?: boolean;
  readonly iat: number;
  readonly iatMs: number;
  readonly exp: number;
}

function deriveOfflineSosSigningKey(signingSecret: string): Buffer {
  return crypto
    .createHmac('sha256', signingSecret)
    .update('saferoam:offline-sos-capability:v1')
    .digest();
}

export function computeOfflineSosTtlSeconds(expectedDurationMinutes?: number | null): number {
  const durationSec =
    typeof expectedDurationMinutes === 'number' && Number.isFinite(expectedDurationMinutes) && expectedDurationMinutes > 0
      ? Math.round(expectedDurationMinutes * 60)
      : 60 * 60;
  return Math.min(
    OFFLINE_SOS_TOKEN_MAX_TTL_SECONDS,
    Math.max(60 * 60, durationSec + OFFLINE_SOS_TOKEN_BUFFER_SECONDS)
  );
}

export function signOfflineSosToken(
  payload: {
    sub: string;
    sessionId: string;
    jti: string;
    isDuress?: boolean;
  },
  signingSecret: string,
  ttlSeconds = OFFLINE_SOS_TOKEN_MAX_TTL_SECONDS,
  nowMs = Date.now()
): { token: string; expiresAt: string; expiresIn: number } {
  const boundedTtl = Math.min(
    OFFLINE_SOS_TOKEN_MAX_TTL_SECONDS,
    Math.max(60, Math.floor(ttlSeconds))
  );
  const iat = Math.floor(nowMs / 1000);
  const exp = iat + boundedTtl;
  const claims: OfflineSosTokenClaims = {
    typ: 'sos_capability',
    scope: 'sos_only',
    sub: payload.sub,
    sessionId: payload.sessionId,
    jti: payload.jti,
    ...(payload.isDuress ? { isDuress: true } : {}),
    iat,
    iatMs: nowMs,
    exp,
  };
  const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', deriveOfflineSosSigningKey(signingSecret))
    .update(body)
    .digest('base64url');
  return {
    token: `${body}.${sig}`,
    expiresAt: new Date(exp * 1000).toISOString(),
    expiresIn: boundedTtl,
  };
}

export function verifyOfflineSosToken(
  token: string,
  signingSecret: string,
  nowMs = Date.now()
): OfflineSosTokenClaims | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;
  const expected = crypto
    .createHmac('sha256', deriveOfflineSosSigningKey(signingSecret))
    .update(body)
    .digest('base64url');
  if (!timingSafeEqualString(sig, expected)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as OfflineSosTokenClaims;
    if (
      !parsed ||
      parsed.typ !== 'sos_capability' ||
      parsed.scope !== 'sos_only' ||
      typeof parsed.sub !== 'string' ||
      !parsed.sub ||
      typeof parsed.sessionId !== 'string' ||
      !parsed.sessionId ||
      typeof parsed.jti !== 'string' ||
      !parsed.jti ||
      typeof parsed.exp !== 'number' ||
      typeof parsed.iat !== 'number' ||
      !Number.isFinite(parsed.iat) ||
      parsed.iat <= 0
    ) {
      return null;
    }
    if (parsed.exp < Math.floor(nowMs / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function shouldUseSecureCookies(env: NodeJS.ProcessEnv = process.env): boolean {
  const nodeEnv = env.NODE_ENV?.trim().toLowerCase();
  if (nodeEnv === 'production') return true;
  const explicit = env.COOKIE_SECURE?.trim().toLowerCase();
  if (explicit === 'true') return true;
  if (explicit === 'false') return false;
  return false;
}

// ── RFC 6238 TOTP MFA Primitives (pure Node crypto) ─────────────────────────
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(byteLength = 20): string {
  return base32Encode(crypto.randomBytes(byteLength));
}

export function generateTotpCode(
  secret: string,
  timeMs = Date.now(),
  stepSeconds = 30,
  digits = 6
): string {
  const key = base32Decode(secret);
  const counter = Math.floor(timeMs / 1000 / stepSeconds);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const binary =
    ((hmac[offset]! & 0x7f) << 24) |
    ((hmac[offset + 1]! & 0xff) << 16) |
    ((hmac[offset + 2]! & 0xff) << 8) |
    (hmac[offset + 3]! & 0xff);

  const otp = binary % 10 ** digits;
  return String(otp).padStart(digits, '0');
}

export function findMatchingTotpStep(
  secret: string,
  code: string,
  window = 1,
  timeMs = Date.now(),
  stepSeconds = 30,
  digits = 6
): number | null {
  const normalized = code.replace(/\s+/g, '');
  if (!new RegExp(`^\\d{${digits}}$`).test(normalized)) {
    return null;
  }
  const baseStep = Math.floor(timeMs / 1000 / stepSeconds);
  let matchedStep: number | null = null;
  for (let delta = -window; delta <= window; delta += 1) {
    const candidateStep = baseStep + delta;
    const candidate = generateTotpCode(secret, candidateStep * stepSeconds * 1000, stepSeconds, digits);
    if (timingSafeEqualString(normalized, candidate)) {
      matchedStep = candidateStep;
    }
  }
  return matchedStep;
}

export function verifyTotpCode(
  secret: string,
  code: string,
  window = 1,
  timeMs = Date.now(),
  stepSeconds = 30,
  digits = 6
): boolean {
  return findMatchingTotpStep(secret, code, window, timeMs, stepSeconds, digits) !== null;
}

export function buildOtpAuthUri(issuer: string, accountName: string, secret: string): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(accountName)}`;
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30',
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

export function generateRecoveryCodes(count = 8): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const raw = crypto.randomBytes(4).toString('hex').toUpperCase();
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}`);
  }
  return codes;
}

// ── Evidence Upload Allowlist & Size Validation ─────────────────────────────
export const MAX_EVIDENCE_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MiB

export const ALLOWED_EVIDENCE_MIME_TYPES = new Set([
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

export function validateUploadMetadata(
  rawMimeType: string,
  fileSizeBytes: number
): { mimeType: string; fileSizeBytes: number } {
  const mimeType = String(rawMimeType || '')
    .split(';')[0]!
    .trim()
    .toLowerCase();

  if (!ALLOWED_EVIDENCE_MIME_TYPES.has(mimeType)) {
    throw new ValidationError(
      `Unsupported upload media type '${mimeType || 'unknown'}'. Allowed formats: JPEG, PNG, WebP, MP3/MP4/WebM/OGG/WAV audio, MP4/WebM video, PDF, or encrypted binary payload.`
    );
  }

  if (!Number.isFinite(fileSizeBytes) || fileSizeBytes < 0) {
    throw new ValidationError('Invalid upload file size.');
  }

  if (fileSizeBytes > MAX_EVIDENCE_UPLOAD_BYTES) {
    throw new PayloadTooLargeError(
      `Evidence upload exceeds maximum allowed size of ${Math.floor(MAX_EVIDENCE_UPLOAD_BYTES / (1024 * 1024))} MiB.`
    );
  }

  return { mimeType, fileSizeBytes };
}
