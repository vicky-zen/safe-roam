import crypto from 'node:crypto';
import { z } from 'zod';

/**
 * Approved SafeRoam data-retention policy for account deletion (Task 22).
 * Single source of truth shared by identity-service, data exports, and UI copy.
 */
export const DATA_RETENTION_POLICY = Object.freeze({
  accountGracePeriodDays: 30,
  gracePeriodCancelableBySignIn: true,
  alertsRetentionDays: 365,
  alertsPolicy: 'anonymize_and_retain_1_year',
  evidencePolicy: 'delete_unless_legal_hold',
  communityZonesPolicy: 'keep_anonymized_delete_reporter_and_votes',
  journeysPolicy: 'purge_all_on_final_deletion',
  auditLogsPolicy: 'keep_immutable_with_pseudonymous_user_ids',
} as const);

export type VerificationChannel = 'email' | 'phone';

export interface NotificationPreferences {
  pushEnabled: boolean;
  smsEnabled: boolean;
  emailEnabled: boolean;
  checkinReminders: boolean;
  safetyAlerts: boolean;
  communityUpdates: boolean;
}

export interface PrivacyPreferences {
  shareLocationWithContactsOnly: boolean;
  anonymousZoneReports: boolean;
  telemetryOptIn: boolean;
  locationRetentionDays: 30 | 90 | 365;
}

export interface UserPreferences {
  notifications: NotificationPreferences;
  privacy: PrivacyPreferences;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: Readonly<NotificationPreferences> = Object.freeze({
  pushEnabled: true,
  smsEnabled: true,
  emailEnabled: true,
  checkinReminders: true,
  safetyAlerts: true,
  communityUpdates: true,
});

export const DEFAULT_PRIVACY_PREFERENCES: Readonly<PrivacyPreferences> = Object.freeze({
  shareLocationWithContactsOnly: true,
  anonymousZoneReports: true,
  telemetryOptIn: false,
  locationRetentionDays: 90,
});

export function defaultUserPreferences(): UserPreferences {
  return {
    notifications: { ...DEFAULT_NOTIFICATION_PREFERENCES },
    privacy: { ...DEFAULT_PRIVACY_PREFERENCES },
  };
}

export function normalizeUserPreferences(raw: Partial<{
  notifications?: Partial<NotificationPreferences> | null;
  privacy?: Partial<PrivacyPreferences> | null;
}> | null | undefined): UserPreferences {
  const n = raw?.notifications ?? {};
  const p = raw?.privacy ?? {};
  const retention = p.locationRetentionDays === 30 || p.locationRetentionDays === 365 ? p.locationRetentionDays : 90;
  return {
    notifications: {
      pushEnabled: typeof n.pushEnabled === 'boolean' ? n.pushEnabled : DEFAULT_NOTIFICATION_PREFERENCES.pushEnabled,
      smsEnabled: typeof n.smsEnabled === 'boolean' ? n.smsEnabled : DEFAULT_NOTIFICATION_PREFERENCES.smsEnabled,
      emailEnabled: typeof n.emailEnabled === 'boolean' ? n.emailEnabled : DEFAULT_NOTIFICATION_PREFERENCES.emailEnabled,
      checkinReminders:
        typeof n.checkinReminders === 'boolean'
          ? n.checkinReminders
          : DEFAULT_NOTIFICATION_PREFERENCES.checkinReminders,
      safetyAlerts:
        typeof n.safetyAlerts === 'boolean' ? n.safetyAlerts : DEFAULT_NOTIFICATION_PREFERENCES.safetyAlerts,
      communityUpdates:
        typeof n.communityUpdates === 'boolean'
          ? n.communityUpdates
          : DEFAULT_NOTIFICATION_PREFERENCES.communityUpdates,
    },
    privacy: {
      shareLocationWithContactsOnly:
        typeof p.shareLocationWithContactsOnly === 'boolean'
          ? p.shareLocationWithContactsOnly
          : DEFAULT_PRIVACY_PREFERENCES.shareLocationWithContactsOnly,
      anonymousZoneReports:
        typeof p.anonymousZoneReports === 'boolean'
          ? p.anonymousZoneReports
          : DEFAULT_PRIVACY_PREFERENCES.anonymousZoneReports,
      telemetryOptIn:
        typeof p.telemetryOptIn === 'boolean' ? p.telemetryOptIn : DEFAULT_PRIVACY_PREFERENCES.telemetryOptIn,
      locationRetentionDays: retention,
    },
  };
}

export const requestVerificationBodySchema = z.object({
  channel: z.enum(['email', 'phone']),
});

export const confirmVerificationBodySchema = z.object({
  channel: z.enum(['email', 'phone']),
  code: z.string().trim().regex(/^\d{6}$/, 'Verification code must be 6 digits.'),
});

export const updatePreferencesBodySchema = z.object({
  notifications: z
    .object({
      pushEnabled: z.boolean().optional(),
      smsEnabled: z.boolean().optional(),
      emailEnabled: z.boolean().optional(),
      checkinReminders: z.boolean().optional(),
      safetyAlerts: z.boolean().optional(),
      communityUpdates: z.boolean().optional(),
    })
    .optional(),
  privacy: z
    .object({
      shareLocationWithContactsOnly: z.boolean().optional(),
      anonymousZoneReports: z.boolean().optional(),
      telemetryOptIn: z.boolean().optional(),
      locationRetentionDays: z.union([z.literal(30), z.literal(90), z.literal(365)]).optional(),
    })
    .optional(),
});

export const deleteAccountBodySchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required.').max(256),
  confirmation: z.literal('DELETE', {
    message: 'Type DELETE to confirm account deletion.',
  }),
});

/**
 * Computes a deterministic pseudonymous identifier for immutable audit logs
 * without storing or exposing the raw user UUID after account deletion.
 */
export function pseudonymizeSubjectId(userId: string, secret: string): string {
  const digest = crypto
    .createHmac('sha256', secret)
    .update(`saferoam:audit-pseudonym:v1:${userId}`)
    .digest('hex')
    .slice(0, 24);
  return `anon:${digest}`;
}

export function describeUserAgent(userAgent?: string | null): string {
  const ua = String(userAgent ?? '').trim();
  if (!ua) return 'Unknown device';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Chrome\//.test(ua) && !/Chromium\//.test(ua)
    ? 'Chrome'
    : /Firefox\//.test(ua)
    ? 'Firefox'
    : /Safari\//.test(ua) && !/Chrome\//.test(ua)
    ? 'Safari'
    : /SafeRoam/i.test(ua)
    ? 'SafeRoam App'
    : 'Browser';
  const os = /Android/i.test(ua)
    ? 'Android'
    : /iPhone|iPad|iOS/i.test(ua)
    ? 'iOS'
    : /Mac OS X|Macintosh/i.test(ua)
    ? 'macOS'
    : /Windows/i.test(ua)
    ? 'Windows'
    : /Linux/i.test(ua)
    ? 'Linux'
    : 'Device';
  return `${browser} on ${os}`;
}
