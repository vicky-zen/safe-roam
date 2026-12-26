import crypto from 'node:crypto';
import type {
  ActivePqcKey,
  PendingPqcKey,
  PqcCipherMode,
  StoredAdmin,
  StoredAlert,
  StoredCheckin,
  StoredContact,
  StoredEvidence,
  StoredSession,
  StoredUser,
  StoredUserSession,
  StoredVerificationCode,
  StoredZone,
  UserPreferences,
} from './types.ts';

export const DATA_RETENTION_POLICY = Object.freeze({
  accountGracePeriodDays: 30,
  gracePeriodCancelableBySignIn: true,
  alertsRetentionDays: 365,
  alertsPolicy: 'anonymize_and_retain_1_year',
  evidencePolicy: 'delete_unless_legal_hold',
  communityZonesPolicy: 'keep_anonymized_delete_reporter_and_votes',
  journeysPolicy: 'purge_all_on_final_deletion',
  auditLogsPolicy: 'keep_immutable_with_pseudonymous_user_ids',
});

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  notifications: {
    pushEnabled: true,
    smsEnabled: true,
    emailEnabled: true,
    checkinReminders: true,
    safetyAlerts: true,
    communityUpdates: true,
  },
  privacy: {
    shareLocationWithContactsOnly: true,
    anonymousZoneReports: true,
    telemetryOptIn: false,
    locationRetentionDays: 90,
  },
};

export function normalizePreferences(input?: {
  notifications?: Partial<UserPreferences['notifications']>;
  privacy?: Partial<UserPreferences['privacy']>;
}): UserPreferences {
  const days = input?.privacy?.locationRetentionDays;
  const safeDays: 30 | 90 | 365 = days === 30 || days === 90 || days === 365 ? days : 90;
  return {
    notifications: {
      pushEnabled: input?.notifications?.pushEnabled ?? DEFAULT_USER_PREFERENCES.notifications.pushEnabled,
      smsEnabled: input?.notifications?.smsEnabled ?? DEFAULT_USER_PREFERENCES.notifications.smsEnabled,
      emailEnabled: input?.notifications?.emailEnabled ?? DEFAULT_USER_PREFERENCES.notifications.emailEnabled,
      checkinReminders: input?.notifications?.checkinReminders ?? DEFAULT_USER_PREFERENCES.notifications.checkinReminders,
      safetyAlerts: input?.notifications?.safetyAlerts ?? DEFAULT_USER_PREFERENCES.notifications.safetyAlerts,
      communityUpdates: input?.notifications?.communityUpdates ?? DEFAULT_USER_PREFERENCES.notifications.communityUpdates,
    },
    privacy: {
      shareLocationWithContactsOnly:
        input?.privacy?.shareLocationWithContactsOnly ?? DEFAULT_USER_PREFERENCES.privacy.shareLocationWithContactsOnly,
      anonymousZoneReports:
        input?.privacy?.anonymousZoneReports ?? DEFAULT_USER_PREFERENCES.privacy.anonymousZoneReports,
      telemetryOptIn: input?.privacy?.telemetryOptIn ?? DEFAULT_USER_PREFERENCES.privacy.telemetryOptIn,
      locationRetentionDays: safeDays,
    },
  };
}

export function describeUserAgent(ua: string | undefined): string {
  if (!ua) return 'Web browser';
  if (/android/i.test(ua)) return 'Android device';
  if (/iphone|ipad/i.test(ua)) return 'iPhone / iPad';
  if (/macintosh|mac os/i.test(ua)) return 'Mac browser';
  if (/windows/i.test(ua)) return 'Windows browser';
  if (/linux/i.test(ua)) return 'Linux browser';
  return 'Web browser';
}

export const clientConfig = Object.freeze({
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

export const usersByEmail = new Map<string, StoredUser>();
export const usersById = new Map<string, StoredUser>();
export const authSessions = new Map<string, string>(); // cookie token -> userId
export const userSessions = new Map<string, StoredUserSession>(); // jti -> session record
export const verificationCodes = new Map<string, StoredVerificationCode>(); // id -> verification record
export const adminSessions = new Map<string, string>(); // cookie token -> adminId
export const sessions = new Map<string, StoredSession>();
export const contacts: StoredContact[] = [];
export const checkins: StoredCheckin[] = [];
export const zones: StoredZone[] = [];
export const zoneVotes = new Set<string>();
export const processedPingKeys = new Set<string>();
export const processedSosKeys = new Map<string, { alertId: string; responseToken: string }>();
export const alerts: StoredAlert[] = [];
export const evidenceEntries: StoredEvidence[] = [];
export const uploads = new Map<string, { fileSizeBytes: number; mimeType: string; expiresAt: string }>();
export const resetTokens = new Map<string, { userId: string; expiresAt: number }>();
export const pendingPqcKeys = new Map<string, PendingPqcKey>();
export const activePqcKeys = new Map<string, ActivePqcKey>();

export const adminsByEmail = new Map<string, StoredAdmin>();
export const adminsById = new Map<string, StoredAdmin>();
export const adminSuspendedUsers = new Map<string, { isSuspended: boolean; suspensionReason: string | null }>();
export const adminAuditLogs: Array<{
  id: number;
  action: string;
  actionTarget: string | null;
  actionTargetId: string | null;
  createdAt: string;
  admin: { id: string; name: string; email: string };
}> = [];
let nextAuditId = 1001;
export function allocateAuditId(): number {
  return nextAuditId++;
}

export const adminFeatureFlags: Array<{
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

export const adminWebhooks: Array<{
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

export const adminIncidents: Array<Record<string, unknown>> = [
  {
    id: 'INC-2026-014',
    title: 'Prolonged Stop Alert — Koramangala Corridor',
    severity: 'P2',
    status: 'investigating',
    assignee: 'Kavya Menon',
    createdAt: new Date(Date.now() - 2 * 3_600_000).toISOString(),
  },
];
export const adminFraudCases: Array<Record<string, unknown>> = [];
export const adminSupportTickets: Array<Record<string, unknown>> = [];
export const adminAccessGrants: Array<Record<string, unknown>> = [];
export const adminAutomations: Array<Record<string, unknown>> = [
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

export function prunePqcMaps(): void {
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

export function pqcFingerprint(publicKey: Uint8Array, keyId: string): string {
  const digest = crypto
    .createHash('sha256')
    .update(Buffer.from(publicKey))
    .update(keyId, 'utf8')
    .digest();
  return Array.from(digest.subarray(0, 6))
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join(':');
}

export function decryptPqcEnvelope(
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

export function hashPassword(password: string, salt: string): string {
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
    emailVerified: true,
    emailVerifiedAt: new Date(Date.now() - 14 * 86_400_000).toISOString(),
    phoneVerified: false,
    phoneVerifiedAt: null,
    notificationPreferences: { ...DEFAULT_USER_PREFERENCES.notifications },
    privacyPreferences: { ...DEFAULT_USER_PREFERENCES.privacy },
    deletionRequestedAt: null,
    deletionScheduledFor: null,
    deletionFinalizedAt: null,
    createdAt: new Date(Date.now() - 30 * 86_400_000).toISOString(),
    updatedAt: new Date().toISOString(),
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
