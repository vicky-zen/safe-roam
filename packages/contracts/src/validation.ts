import { z } from 'zod';
import { ValidationError } from './errors.js';
import {
  INCIDENT_SEVERITIES,
  INCIDENT_STATUSES,
  SUPPORT_TICKET_PRIORITIES,
  SUPPORT_TICKET_STATUSES,
} from './incidents.js';
import {
  ACCESS_GRANT_DECISION_STATUSES,
  ACCESS_GRANT_DURATION_HOURS,
  ACCESS_GRANT_STATUSES,
  GRANTABLE_ADMIN_ROLES,
} from './governance.js';

// ── Shared Primitives ────────────────────────────────────────────────────────

const ISO_DATETIME_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

function isValidIsoCalendarDate(raw: string): boolean {
  if (!ISO_DATETIME_RE.test(raw)) return false;
  const parsed = Date.parse(raw);
  if (!Number.isFinite(parsed)) return false;

  // Reject rollover dates such as 2026-02-31T00:00:00Z
  const [datePart] = raw.split('T');
  if (!datePart) return false;
  const [yStr, mStr, dStr] = datePart.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

export const isoTimestampSchema = z
  .string()
  .trim()
  .max(64, 'Timestamp must be at most 64 characters.')
  .refine(isValidIsoCalendarDate, 'Must be a valid ISO-8601 timestamp with timezone (e.g. 2026-12-18T12:00:00Z).');

export const latitudeSchema = z
  .number()
  .finite('Latitude must be a finite number.')
  .min(-90, 'Latitude must be between -90 and 90.')
  .max(90, 'Latitude must be between -90 and 90.');

export const longitudeSchema = z
  .number()
  .finite('Longitude must be a finite number.')
  .min(-180, 'Longitude must be between -180 and 180.')
  .max(180, 'Longitude must be between -180 and 180.');

export const nonEmptyIdSchema = (maxLength = 128) =>
  z
    .string()
    .trim()
    .min(1, 'Identifier must not be empty.')
    .max(maxLength, `Identifier must be at most ${maxLength} characters.`)
    .refine((v) => !/[\u0000-\u001f\u007f]/.test(v), 'Identifier contains invalid control characters.');

export const boundedString = (maxLength: number, minLength = 1) =>
  z
    .string()
    .trim()
    .min(minLength, `Must be at least ${minLength} character(s).`)
    .max(maxLength, `Must be at most ${maxLength} characters.`);

export const optionalNullableString = (maxLength: number) =>
  z
    .string()
    .trim()
    .max(maxLength, `Must be at most ${maxLength} characters.`)
    .nullable()
    .optional();

export const emailSchema = z
  .string()
  .trim()
  .min(3, 'Email is required.')
  .max(254, 'Email must be at most 254 characters.')
  .email('Must be a valid email address.');

export const phoneSchema = z
  .string()
  .trim()
  .min(7, 'Phone number is too short.')
  .max(24, 'Phone number must be at most 24 characters.');

export const httpUrlSchema = z
  .string()
  .trim()
  .min(1, 'URL is required.')
  .max(2048, 'URL must be at most 2048 characters.')
  .refine((value) => {
    try {
      const parsed = new URL(value);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      return false;
    }
  }, 'Must be a valid http:// or https:// URL.');

// ── Schema Parsing Helpers ───────────────────────────────────────────────────

export interface ValidationIssue {
  readonly field: string;
  readonly message: string;
  readonly code: string;
}

export function parseWithSchema<T>(
  schema: z.ZodType<T>,
  input: unknown,
  label = 'request'
): T {
  const result = schema.safeParse(input);
  if (result.success) {
    return result.data;
  }
  const issues: ValidationIssue[] = result.error.issues.map((issue) => ({
    field: issue.path.length > 0 ? issue.path.map(String).join('.') : label,
    message: issue.message,
    code: String(issue.code),
  }));
  const first = issues[0];
  const summary = first
    ? `Invalid ${label}: ${first.field} — ${first.message}`
    : `Invalid ${label}.`;
  throw new ValidationError(summary, { issues });
}

export function queryParamsToObject(query: URLSearchParams): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of query.entries()) {
    out[key] = value;
  }
  return out;
}

export function parseQueryWithSchema<T>(
  schema: z.ZodType<T>,
  query: URLSearchParams,
  label = 'query parameters'
): T {
  return parseWithSchema(schema, queryParamsToObject(query), label);
}

// ── Cursor Pagination ────────────────────────────────────────────────────────

export interface CursorPayload {
  readonly ts: string;
  readonly id: string;
}

export interface PageMeta {
  readonly limit: number;
  readonly nextCursor: string | null;
  readonly hasMore: boolean;
}

export interface CursorPage<T> {
  readonly items: T[];
  readonly meta: PageMeta;
}

export interface CursorPaginationOptions {
  readonly limit?: number;
  readonly cursor?: string | null;
}

export const DEFAULT_PAGE_LIMIT = 25;
export const MAX_PAGE_LIMIT = 100;

const cursorPayloadSchema = z.object({
  ts: isoTimestampSchema,
  id: nonEmptyIdSchema(128),
});

export function encodeCursor(ts: string, id: string): string {
  const payload = JSON.stringify({ ts, id });
  return Buffer.from(payload, 'utf8').toString('base64url');
}

export function decodeCursor(raw: string): CursorPayload {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 512 || !/^[A-Za-z0-9\-_]+$/.test(trimmed)) {
    throw new ValidationError('Invalid pagination cursor format.');
  }
  let parsed: unknown;
  try {
    const decoded = Buffer.from(trimmed, 'base64url').toString('utf8');
    parsed = JSON.parse(decoded);
  } catch {
    throw new ValidationError('Invalid pagination cursor encoding.');
  }
  return parseWithSchema(cursorPayloadSchema, parsed, 'cursor');
}

export function parseLimitValue(
  raw: unknown,
  defaultLimit = DEFAULT_PAGE_LIMIT,
  maxLimit = MAX_PAGE_LIMIT
): number {
  if (raw === undefined || raw === null || raw === '') {
    return defaultLimit;
  }
  const str = String(raw).trim();
  if (!/^\d+$/.test(str)) {
    throw new ValidationError(`limit must be an integer between 1 and ${maxLimit}.`);
  }
  const parsed = Number.parseInt(str, 10);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > maxLimit) {
    throw new ValidationError(`limit must be an integer between 1 and ${maxLimit}.`);
  }
  return parsed;
}

export function createPaginationQuerySchema(
  defaultLimit = DEFAULT_PAGE_LIMIT,
  maxLimit = MAX_PAGE_LIMIT
) {
  return z.object({
    limit: z
      .string()
      .trim()
      .optional()
      .transform((val, ctx) => {
        if (val === undefined || val === '') return defaultLimit;
        if (!/^\d+$/.test(val)) {
          ctx.addIssue({
            code: 'custom',
            message: `Must be an integer between 1 and ${maxLimit}.`,
          });
          return z.NEVER;
        }
        const n = Number.parseInt(val, 10);
        if (!Number.isFinite(n) || n < 1 || n > maxLimit) {
          ctx.addIssue({
            code: 'custom',
            message: `Must be an integer between 1 and ${maxLimit}.`,
          });
          return z.NEVER;
        }
        return n;
      }),
    cursor: z
      .string()
      .trim()
      .max(512, 'Cursor must be at most 512 characters.')
      .optional()
      .transform((val, ctx) => {
        if (!val) return undefined;
        try {
          decodeCursor(val);
          return val;
        } catch (err) {
          ctx.addIssue({
            code: 'custom',
            message: err instanceof Error ? err.message : 'Invalid pagination cursor.',
          });
          return z.NEVER;
        }
      }),
  });
}

export function buildCursorPage<T>(
  rows: readonly T[],
  limit: number,
  getCursor: (item: T) => CursorPayload
): CursorPage<T> {
  const safeLimit = Math.min(Math.max(Math.trunc(limit) || DEFAULT_PAGE_LIMIT, 1), MAX_PAGE_LIMIT);
  const hasMore = rows.length > safeLimit;
  const items = hasMore ? rows.slice(0, safeLimit) : [...rows];
  const last = hasMore ? items[items.length - 1] : undefined;
  const nextCursor = last ? encodeCursor(getCursor(last).ts, getCursor(last).id) : null;
  return {
    items,
    meta: {
      limit: safeLimit,
      nextCursor,
      hasMore,
    },
  };
}

/**
 * Applies DESC keyset pagination `(ts, id) < (cursor.ts, cursor.id)` on an array.
 */
export function applyInMemoryCursorPagination<T>(
  rows: readonly T[],
  options: CursorPaginationOptions,
  getCursor: (item: T) => CursorPayload,
  defaultLimit = DEFAULT_PAGE_LIMIT,
  maxLimit = MAX_PAGE_LIMIT
): CursorPage<T> {
  const limit = Math.min(Math.max(Math.trunc(options.limit ?? defaultLimit) || defaultLimit, 1), maxLimit);
  const decoded = options.cursor ? decodeCursor(options.cursor) : null;
  const cursorEpoch = decoded ? Date.parse(decoded.ts) : null;

  const sorted = [...rows].sort((a, b) => {
    const ca = getCursor(a);
    const cb = getCursor(b);
    const diff = Date.parse(cb.ts) - Date.parse(ca.ts);
    if (diff !== 0) return diff;
    return cb.id.localeCompare(ca.id);
  });

  const filtered = decoded
    ? sorted.filter((item) => {
        const cur = getCursor(item);
        const curEpoch = Date.parse(cur.ts);
        if (curEpoch < cursorEpoch!) return true;
        if (curEpoch > cursorEpoch!) return false;
        return cur.id.localeCompare(decoded.id) < 0;
      })
    : sorted;

  return buildCursorPage(filtered.slice(0, limit + 1), limit, getCursor);
}

// ── Identity Service Schemas ─────────────────────────────────────────────────

export const registerBodySchema = z.object({
  name: boundedString(120, 1),
  email: emailSchema,
  phone: phoneSchema,
  password: z.string().min(1, 'Password is required.').max(256, 'Password must be at most 256 characters.'),
  duressPassword: z.string().max(256, 'Duress password must be at most 256 characters.').nullable().optional(),
  termsAccepted: z.boolean().optional(),
  privacyAccepted: z.boolean().optional(),
});

export const loginBodySchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required.').max(256, 'Password must be at most 256 characters.'),
  totpCode: z.string().trim().max(16).optional(),
  recoveryCode: z.string().trim().max(64).optional(),
});

export const forgotPasswordBodySchema = z.object({
  email: emailSchema,
});

export const resetPasswordBodySchema = z.object({
  token: boundedString(512, 1),
  newPassword: z.string().min(1, 'New password is required.').max(256, 'Password must be at most 256 characters.'),
});

export const fcmTokenBodySchema = z.object({
  fcmToken: z.string().trim().max(4096, 'FCM token must be at most 4096 characters.').nullable().optional(),
});

export const setDuressPasswordBodySchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required.').max(256),
  duressPassword: z.string().max(256, 'Duress password must be at most 256 characters.').nullable().optional(),
});

export const changePasswordBodySchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required.').max(256),
  newPassword: z.string().min(1, 'New password is required.').max(256),
});

export const mfaConfirmBodySchema = z.object({
  totpCode: boundedString(16, 4),
});

export const mfaDisableBodySchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required.').max(256),
    totpCode: z.string().trim().max(16).optional(),
    recoveryCode: z.string().trim().max(64).optional(),
  })
  .superRefine((val, ctx) => {
    const hasTotp = Boolean(val.totpCode && val.totpCode.length >= 4);
    const hasRecovery = Boolean(val.recoveryCode && val.recoveryCode.length >= 4);
    if (!hasTotp && !hasRecovery) {
      ctx.addIssue({
        code: 'custom',
        path: ['totpCode'],
        message: 'Enter your authenticator code or a recovery code.',
      });
    }
  });

export const createContactBodySchema = z.object({
  contactName: boundedString(120, 1),
  contactPhone: phoneSchema.nullable().optional(),
  contactEmail: emailSchema.nullable().optional(),
  priorityLevel: z.number().int().min(1).max(10).optional(),
});

export const updateContactBodySchema = z.object({
  contactName: boundedString(120, 1).optional(),
  contactPhone: phoneSchema.nullable().optional(),
  contactEmail: emailSchema.nullable().optional(),
  priorityLevel: z.number().int().min(1).max(10).optional(),
});

export const reorderContactsBodySchema = z.object({
  orderedContactIds: z
    .array(nonEmptyIdSchema(128))
    .min(1, 'orderedContactIds must contain at least one contact ID.')
    .max(20, 'orderedContactIds cannot contain more than 20 items.'),
});

// ── Journey Service Schemas ──────────────────────────────────────────────────

export const sessionHistoryQuerySchema = createPaginationQuerySchema(25, 100);

export const geocodeSearchQuerySchema = z.object({
  q: z.string().trim().max(200, 'Search query must be at most 200 characters.').optional().default(''),
  countrycodes: z
    .string()
    .trim()
    .max(32, 'countrycodes must be at most 32 characters.')
    .regex(/^[a-zA-Z,]*$/, 'countrycodes must contain only letters and commas.')
    .optional()
    .default('in'),
  limit: z
    .string()
    .trim()
    .optional()
    .transform((val, ctx) => {
      if (!val) return 1;
      if (!/^\d+$/.test(val)) {
        ctx.addIssue({ code: 'custom', message: 'Must be an integer between 1 and 5.' });
        return z.NEVER;
      }
      const n = Number.parseInt(val, 10);
      if (n < 1 || n > 5) {
        ctx.addIssue({ code: 'custom', message: 'Must be an integer between 1 and 5.' });
        return z.NEVER;
      }
      return n;
    }),
});

function finiteCoordQuerySchema(label: string, min: number, max: number) {
  return z
    .string({ message: `${label} is required.` })
    .trim()
    .min(1, `${label} is required.`)
    .refine((val) => /^-?\d+(?:\.\d+)?$/.test(val), `${label} must be a valid decimal number.`)
    .transform((val, ctx) => {
      const n = Number(val);
      if (!Number.isFinite(n) || n < min || n > max) {
        ctx.addIssue({
          code: 'custom',
          message: `${label} must be between ${min} and ${max}.`,
        });
        return z.NEVER;
      }
      return n;
    });
}

function boundedIntQuerySchema(label: string, defaultVal: number, min: number, max: number) {
  return z
    .string()
    .trim()
    .optional()
    .transform((val, ctx) => {
      if (!val) return defaultVal;
      if (!/^\d+$/.test(val)) {
        ctx.addIssue({ code: 'custom', message: `${label} must be an integer between ${min} and ${max}.` });
        return z.NEVER;
      }
      const n = Number.parseInt(val, 10);
      if (!Number.isFinite(n) || n < min || n > max) {
        ctx.addIssue({ code: 'custom', message: `${label} must be an integer between ${min} and ${max}.` });
        return z.NEVER;
      }
      return n;
    });
}

export const geocodeReverseQuerySchema = z.object({
  lat: finiteCoordQuerySchema('lat', -90, 90),
  lng: finiteCoordQuerySchema('lng', -180, 180),
});

export const geocodeNearbyQuerySchema = z.object({
  lat: finiteCoordQuerySchema('lat', -90, 90),
  lng: finiteCoordQuerySchema('lng', -180, 180),
  radius: boundedIntQuerySchema('radius', 3000, 100, 15000),
  limit: boundedIntQuerySchema('limit', 20, 1, 50),
});

export const ROUTING_MODES = ['walk', 'driving', 'cycling'] as const;

export const routingRouteQuerySchema = z.object({
  originLat: finiteCoordQuerySchema('originLat', -90, 90),
  originLng: finiteCoordQuerySchema('originLng', -180, 180),
  destLat: finiteCoordQuerySchema('destLat', -90, 90),
  destLng: finiteCoordQuerySchema('destLng', -180, 180),
  mode: z.enum(ROUTING_MODES).optional().default('walk'),
});

export const startSessionBodySchema = z
  .object({
    originLat: latitudeSchema.optional(),
    originLng: longitudeSchema.optional(),
    destAddress: z.string().trim().max(500, 'destAddress must be at most 500 characters.').optional(),
    expectedDurationS: z
      .number()
      .int('expectedDurationS must be an integer.')
      .min(60, 'expectedDurationS must be at least 60 seconds.')
      .max(86400, 'expectedDurationS cannot exceed 86400 seconds (24 hours).')
      .optional(),
    metadata: z
      .object({
        clientPlatform: z.enum(['android', 'ios_pwa', 'web']).optional(),
      })
      .optional(),
  })
  .refine(
    (v) => (v.originLat === undefined) === (v.originLng === undefined),
    'originLat and originLng must be provided together.'
  );

export const pingBodySchema = z.object({
  lat: latitudeSchema,
  lng: longitudeSchema,
  accuracy: z.number().finite().min(0).max(50_000).optional(),
  speed: z.number().finite().min(0).max(200).optional(),
  heading: z.number().finite().min(0).max(360).optional(),
  recordedAt: isoTimestampSchema.optional(),
});

export const batchPingItemSchema = pingBodySchema.extend({
  idempotencyKey: z.string().trim().min(1).max(200).optional(),
});

export const batchPingsBodySchema = z.object({
  pings: z
    .array(batchPingItemSchema)
    .min(1, 'pings must contain at least 1 location ping.')
    .max(100, 'Batch ping limit exceeded: maximum 100 pings per request.'),
});

export const snoozeSessionBodySchema = z.object({
  durationMinutes: z.number().int().min(1).max(120).optional(),
});

export const createCheckinBodySchema = z.object({
  deadline: isoTimestampSchema,
  message: optionalNullableString(500),
  contactIds: z
    .array(nonEmptyIdSchema(128))
    .max(20, 'contactIds cannot contain more than 20 entries.')
    .optional(),
  reminderLeadSeconds: z.number().int().min(0).max(86400).optional(),
});

// ── Alerting Service Schemas ─────────────────────────────────────────────────

export const alertsListQuerySchema = createPaginationQuerySchema(25, 100).extend({
  status: z.enum(['active', 'acknowledged', 'resolved']).optional(),
});

export const triggerAlertBodySchema = z.object({
  alertId: nonEmptyIdSchema(128).optional(),
  idempotencyKey: z.string().trim().min(1).max(256).optional(),
  userId: nonEmptyIdSchema(128),
  userName: z.string().trim().max(160).optional(),
  sessionId: nonEmptyIdSchema(128).nullable().optional(),
  alertType: boundedString(80, 1),
  severity: z.string().trim().min(1).max(40).optional(),
  lastLat: latitudeSchema.nullable().optional(),
  lastLng: longitudeSchema.nullable().optional(),
  targetContactIds: z.array(nonEmptyIdSchema(128)).max(20).nullable().optional(),
  escalationIntervalsSeconds: z.array(z.number().int().min(1).max(86400)).min(1).max(10).optional(),
  stagedEscalation: z.boolean().optional(),
  isCovert: z.boolean().optional(),
});

export const deliveryReceiptBodySchema = z.object({
  provider: boundedString(64, 1),
  providerMessageId: z.string().trim().min(1).max(256).optional(),
  deliveryId: nonEmptyIdSchema(128).optional(),
  status: z.enum(['sent', 'delivered', 'failed', 'bounced']),
  failureReason: optionalNullableString(500),
});

export const sendGridWebhookBodySchema = z
  .array(
    z.object({
      event: z.string().trim().max(64).optional(),
      sg_message_id: z.string().trim().max(256).optional(),
      deliveryId: z.string().trim().max(128).optional(),
      reason: z.string().trim().max(500).optional(),
    })
  )
  .max(100, 'SendGrid webhook batch cannot exceed 100 events.');

export const emergencyAcknowledgeBodySchema = z.object({
  outcome: z.enum(['acknowledged', 'called_emergency']).optional().default('acknowledged'),
});

export const escalationPolicyBodySchema = z.object({
  intervalsSeconds: z
    .array(z.number().int().min(1).max(86400))
    .min(1, 'intervalsSeconds must contain at least 1 interval.')
    .max(10, 'intervalsSeconds cannot contain more than 10 intervals.')
    .optional(),
  contactOrder: z
    .array(nonEmptyIdSchema(128))
    .max(20, 'contactOrder cannot contain more than 20 contacts.')
    .optional(),
  stagedEscalation: z.boolean().optional(),
  reminderLeadSeconds: z.number().int().min(0).max(86400).optional(),
});

// ── Community Service Schemas ────────────────────────────────────────────────

export const zonesListQuerySchema = createPaginationQuerySchema(50, 100).extend({
  status: z.enum(['pending', 'verified', 'rejected']).optional(),
});

export const reportZoneBodySchema = z.object({
  lat: latitudeSchema,
  lng: longitudeSchema,
  radiusMeters: z.number().int().min(10).max(5000).optional(),
  title: optionalNullableString(140),
  description: optionalNullableString(1000),
  category: boundedString(60, 1),
});

// ── Evidence Service Schemas ─────────────────────────────────────────────────

export const pqcCipherModeSchema = z.enum([
  'ML-KEM-768+AES-256-GCM',
  'ML-KEM-1024+AES-256-GCM',
]);

export const pqcKeyQuerySchema = z.object({
  mode: pqcCipherModeSchema.optional().default('ML-KEM-768+AES-256-GCM'),
});

export const pqcHandshakeBodySchema = z.object({
  keyId: z
    .string()
    .trim()
    .regex(/^pqc_[0-9a-f]{16,64}$/, 'keyId must be a valid PQC key identifier.'),
  mode: pqcCipherModeSchema,
  cipherTextBase64: z
    .string()
    .trim()
    .min(100, 'cipherTextBase64 is too short for ML-KEM ciphertext.')
    .max(4096, 'cipherTextBase64 exceeds maximum ML-KEM ciphertext length.'),
  confirmationMac: z
    .string()
    .trim()
    .min(32, 'confirmationMac must be a base64-encoded 256-bit confirmation tag.')
    .max(128, 'confirmationMac exceeds maximum length.'),
});

export const pqcEnvelopeSchema = z.object({
  v: z.literal(1),
  alg: pqcCipherModeSchema,
  keyId: z
    .string()
    .trim()
    .regex(/^pqc_[0-9a-f]{16,64}$/, 'pqcEnvelope.keyId must be a valid PQC key identifier.'),
  iv: z.string().trim().min(12).max(64),
  ct: z
    .string()
    .trim()
    .min(20, 'pqcEnvelope.ct is too short for AES-256-GCM ciphertext and tag.')
    .max(200_000, 'pqcEnvelope.ct exceeds maximum allowed size.'),
});

export const pqcRotateBodySchema = z.object({
  reason: z.string().trim().max(200).optional(),
  revokeActiveSessions: z.boolean().optional().default(true),
});

export const evidenceListQuerySchema = createPaginationQuerySchema(25, 100);

export const storeEvidenceBodySchema = z.object({
  type: z.enum(['text', 'photo', 'audio']),
  title: optionalNullableString(200),
  content: z.string().max(100_000, 'Evidence text content cannot exceed 100,000 characters.').nullable().optional(),
  pqcEnvelope: pqcEnvelopeSchema.nullable().optional(),
  sessionId: nonEmptyIdSchema(128).nullable().optional(),
  uploadToken: z.string().trim().min(1).max(256).optional(),
});

export const evidenceDownloadQuerySchema = z.object({
  token: z.string().trim().min(1).max(512).optional(),
});

// ── Operations Service Schemas ───────────────────────────────────────────────

export const auditLogsQuerySchema = createPaginationQuerySchema(50, 100);

export const recordAuditBodySchema = z.object({
  actorId: boundedString(128, 1),
  actorRole: boundedString(64, 1),
  action: boundedString(120, 1),
  resourceType: boundedString(80, 1),
  resourceId: boundedString(128, 1),
  outcome: boundedString(64, 1),
  metadata: z.record(z.string(), z.unknown()).optional(),
  recordedAt: isoTimestampSchema.optional(),
});

export const setFeatureFlagBodySchema = z.object({
  enabled: z.boolean(),
  description: z.string().trim().max(500).optional(),
});

export const createWebhookBodySchema = z.object({
  name: boundedString(120, 1),
  targetUrl: httpUrlSchema,
  events: z
    .array(boundedString(80, 1))
    .min(1, 'events must contain at least 1 event name.')
    .max(50, 'events cannot contain more than 50 event names.')
    .optional(),
});

export const toggleWebhookBodySchema = z.object({
  enabled: z.boolean(),
});

export const adminLoginBodySchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required.').max(256),
  totpCode: z.string().trim().max(16).optional(),
  recoveryCode: z.string().trim().max(64).optional(),
});

export const adminUsersQuerySchema = createPaginationQuerySchema(20, 100).extend({
  search: z.string().trim().max(120).optional(),
  suspended: z.enum(['true', 'false']).optional(),
});

export const adminUpdateUserBodySchema = z
  .object({
    name: boundedString(120, 1).optional(),
    email: emailSchema.optional(),
    phone: phoneSchema.optional(),
  })
  .refine(
    (v) => v.name !== undefined || v.email !== undefined || v.phone !== undefined,
    'Provide at least one field (name, email, or phone) to update.'
  );

export const adminSuspendUserBodySchema = z.object({
  suspend: z.boolean(),
  reason: z.string().trim().max(400).optional(),
});

export const adminJourneysQuerySchema = createPaginationQuerySchema(20, 100).extend({
  status: z.enum(['active', 'completed']).optional(),
});

export const adminAlertsQuerySchema = createPaginationQuerySchema(20, 100).extend({
  status: z.enum(['active', 'acknowledged', 'manual_handoff_requested', 'resolved']).optional(),
});

export const adminResolveAlertBodySchema = z.object({
  note: z.string().trim().max(500).optional(),
});

export const adminZonesQuerySchema = createPaginationQuerySchema(50, 100).extend({
  status: z.enum(['pending', 'verified', 'rejected']).optional(),
});

export const adminVerifyZoneBodySchema = z.object({
  status: z.enum(['verified', 'rejected']),
});

export const adminEscalationsQuerySchema = createPaginationQuerySchema(50, 100);

const entityIdSchema = nonEmptyIdSchema(128);

export const adminIncidentsQuerySchema = createPaginationQuerySchema(25, 100).extend({
  status: z.enum(INCIDENT_STATUSES).optional(),
  severity: z.enum(INCIDENT_SEVERITIES).optional(),
  responder: entityIdSchema.optional(),
});

export const adminCreateIncidentBodySchema = z
  .object({
    title: boundedString(200, 1),
    description: z.string().trim().max(4000).optional(),
    severity: z.enum(INCIDENT_SEVERITIES),
    linkedAlertId: entityIdSchema.nullable().optional(),
    linkedSessionId: entityIdSchema.nullable().optional(),
    userId: entityIdSchema.nullable().optional(),
    responders: z.array(entityIdSchema).max(50).optional(),
    rootCause: z.string().trim().max(4000).nullable().optional(),
    postmortem: z.string().trim().max(8000).nullable().optional(),
    timelineEvent: z.string().trim().min(1).max(1000).optional(),
  })
  .strict();

export const adminPatchIncidentBodySchema = z
  .object({
    version: z.number().int().min(1).max(1_000_000),
    title: boundedString(200, 1).optional(),
    description: z.string().trim().max(4000).optional(),
    severity: z.enum(INCIDENT_SEVERITIES).optional(),
    status: z.enum(INCIDENT_STATUSES).optional(),
    responders: z.array(entityIdSchema).max(50).optional(),
    rootCause: z.string().trim().max(4000).nullable().optional(),
    postmortem: z.string().trim().max(8000).nullable().optional(),
    timelineEvent: z.string().trim().min(1).max(1000).optional(),
  })
  .strict()
  .refine(
    (v) =>
      v.title !== undefined ||
      v.description !== undefined ||
      v.severity !== undefined ||
      v.status !== undefined ||
      v.responders !== undefined ||
      v.rootCause !== undefined ||
      v.postmortem !== undefined ||
      v.timelineEvent !== undefined,
    'Provide at least one field to update.'
  );

export const adminSupportTicketsQuerySchema = createPaginationQuerySchema(25, 100).extend({
  status: z.enum(SUPPORT_TICKET_STATUSES).optional(),
  priority: z.enum(SUPPORT_TICKET_PRIORITIES).optional(),
  assignedTo: entityIdSchema.optional(),
});

export const adminCreateSupportTicketBodySchema = z
  .object({
    subject: boundedString(200, 1),
    description: z.string().trim().max(4000).optional(),
    priority: z.enum(SUPPORT_TICKET_PRIORITIES).optional(),
    userId: entityIdSchema.nullable().optional(),
    assignedTo: entityIdSchema.nullable().optional(),
  })
  .strict();

export const adminPatchSupportTicketBodySchema = z
  .object({
    version: z.number().int().min(1).max(1_000_000),
    subject: boundedString(200, 1).optional(),
    description: z.string().trim().max(4000).optional(),
    priority: z.enum(SUPPORT_TICKET_PRIORITIES).optional(),
    status: z.enum(SUPPORT_TICKET_STATUSES).optional(),
    assignedTo: entityIdSchema.nullable().optional(),
    resolutionNote: z.string().trim().max(4000).nullable().optional(),
  })
  .strict()
  .refine(
    (v) =>
      v.subject !== undefined ||
      v.description !== undefined ||
      v.priority !== undefined ||
      v.status !== undefined ||
      v.assignedTo !== undefined ||
      v.resolutionNote !== undefined,
    'Provide at least one field to update.'
  );

// ── Governance Grants (strict role-only, fresh MFA required) ────────────────

const durationHoursSchema = z
  .number()
  .int()
  .refine(
    (val): val is (typeof ACCESS_GRANT_DURATION_HOURS)[number] =>
      (ACCESS_GRANT_DURATION_HOURS as readonly number[]).includes(val),
    `durationHours must be one of: ${ACCESS_GRANT_DURATION_HOURS.join(', ')}.`
  );

const stepUpMfaFields = {
  totpCode: z.string().trim().min(6).max(16).optional(),
  recoveryCode: z.string().trim().min(4).max(32).optional(),
};

export const adminGovernanceGrantsQuerySchema = createPaginationQuerySchema(25, 100).extend({
  status: z.enum(ACCESS_GRANT_STATUSES).optional(),
  targetRole: z.enum(GRANTABLE_ADMIN_ROLES).optional(),
  requesterId: entityIdSchema.optional(),
  targetAdminId: entityIdSchema.optional(),
});

export const adminCreateGovernanceGrantBodySchema = z
  .object({
    targetAdminId: entityIdSchema.optional(),
    targetRole: z.enum(GRANTABLE_ADMIN_ROLES),
    durationHours: durationHoursSchema,
    reason: z.string().trim().min(10, 'Reason must be at least 10 characters.').max(1000),
    ...stepUpMfaFields,
  })
  .strict()
  .refine(
    (v) => Boolean(v.totpCode || v.recoveryCode),
    'A fresh MFA code (totpCode or recoveryCode) is required.'
  );

export const adminPatchGovernanceGrantBodySchema = z
  .object({
    version: z.number().int().min(1).max(1_000_000),
    status: z.enum(ACCESS_GRANT_DECISION_STATUSES),
    decisionNote: z.string().trim().max(1000).optional(),
    ...stepUpMfaFields,
  })
  .strict()
  .refine(
    (v) => Boolean(v.totpCode || v.recoveryCode),
    'A fresh MFA code (totpCode or recoveryCode) is required.'
  );

export const internalStepUpMfaBodySchema = z
  .object({
    userId: entityIdSchema,
    totpCode: z.string().trim().min(6).max(16).optional(),
    recoveryCode: z.string().trim().min(4).max(32).optional(),
  })
  .strict()
  .refine(
    (v) => Boolean(v.totpCode || v.recoveryCode),
    'Provide either totpCode or recoveryCode.'
  );

export const internalAdminAlertEmailBodySchema = z
  .object({
    recipients: z
      .array(
        z.object({
          email: z.string().trim().email().max(255),
          name: z.string().trim().max(160).optional(),
        })
      )
      .min(1)
      .max(50),
    subject: boundedString(180, 1),
    textBody: boundedString(4000, 1),
    eventKey: boundedString(160, 1),
  })
  .strict();

export const internalSendVerificationBodySchema = z
  .object({
    channel: z.enum(['email', 'phone']),
    target: boundedString(255, 3),
    recipientName: boundedString(160, 1).optional(),
    code: z.string().trim().regex(/^\d{6}$/, 'Verification code must be 6 digits.'),
    expiresAt: z.string().trim().min(10).max(64),
    eventKey: boundedString(160, 1),
  })
  .strict();

export const internalSendTransactionalEmailBodySchema = z
  .object({
    to: z.string().trim().email().max(255),
    recipientName: boundedString(160, 1).optional(),
    subject: boundedString(180, 1),
    textBody: boundedString(4000, 1),
    eventKey: boundedString(160, 1),
  })
  .strict();
