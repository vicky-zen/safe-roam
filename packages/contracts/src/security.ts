import crypto from 'node:crypto';
import type { IncomingHttpHeaders, ServerResponse } from 'node:http';
import { PayloadTooLargeError, ValidationError } from './errors.js';

export const DEFAULT_INTERNAL_SECRET =
  process.env.INTERNAL_SERVICE_TOKEN ||
  process.env.INTERNAL_GATEWAY_SECRET ||
  crypto.randomBytes(32).toString('hex');

export const GATEWAY_IDENTITY_HEADERS = [
  'x-saferoam-user-id',
  'x-saferoam-is-admin',
  'x-saferoam-is-duress',
  'x-saferoam-gateway-ts',
  'x-saferoam-gateway-sig',
  'x-saferoam-internal-token',
] as const;

export interface GatewayIdentity {
  readonly userId: string;
  readonly isAdmin: boolean;
  readonly isDuress: boolean;
}

export interface SessionClaims {
  sub: string;
  email: string;
  name: string;
  role?: 'user' | 'admin';
  isAdmin?: boolean;
  isDuress: boolean;
  jti: string;
  exp: number;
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
  return `${ts}:${identity.userId}:${identity.isAdmin ? '1' : '0'}:${identity.isDuress ? '1' : '0'}`;
}

export function signGatewayIdentityHeaders(
  identity: GatewayIdentity,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000)
): Record<string, string> {
  const payload = gatewaySignaturePayload(nowSec, identity);
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return {
    'x-saferoam-user-id': identity.userId,
    'x-saferoam-is-admin': identity.isAdmin ? 'true' : 'false',
    'x-saferoam-is-duress': identity.isDuress ? 'true' : 'false',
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

  const identity: GatewayIdentity = {
    userId: rawUserId.trim(),
    isAdmin: headers['x-saferoam-is-admin'] === 'true',
    isDuress: headers['x-saferoam-is-duress'] === 'true',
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
  payload: Omit<SessionClaims, 'exp'>,
  signingSecret: string,
  ttlSeconds = 900
): string {
  const body = Buffer.from(
    JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', signingSecret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySignedSessionToken(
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
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionClaims;
    if (!parsed || typeof parsed.sub !== 'string' || typeof parsed.exp !== 'number') return null;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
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

export function verifyTotpCode(
  secret: string,
  code: string,
  window = 1,
  timeMs = Date.now(),
  stepSeconds = 30,
  digits = 6
): boolean {
  const normalized = code.replace(/\s+/g, '');
  if (!new RegExp(`^\\d{${digits}}$`).test(normalized)) {
    return false;
  }
  for (let delta = -window; delta <= window; delta += 1) {
    const candidate = generateTotpCode(secret, timeMs + delta * stepSeconds * 1000, stepSeconds, digits);
    if (timingSafeEqualString(normalized, candidate)) {
      return true;
    }
  }
  return false;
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
