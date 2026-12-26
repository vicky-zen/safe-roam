// MOCKED — shared types for the local development preview API.
export type NotificationPreferences = {
  pushEnabled: boolean;
  smsEnabled: boolean;
  emailEnabled: boolean;
  checkinReminders: boolean;
  safetyAlerts: boolean;
  communityUpdates: boolean;
};

export type PrivacyPreferences = {
  shareLocationWithContactsOnly: boolean;
  anonymousZoneReports: boolean;
  telemetryOptIn: boolean;
  locationRetentionDays: 30 | 90 | 365;
};

export type UserPreferences = {
  notifications: NotificationPreferences;
  privacy: PrivacyPreferences;
};

export type StoredUserSession = {
  jti: string;
  token: string;
  userId: string;
  deviceLabel: string;
  ipAddress: string | null;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  revokedAt: string | null;
};

export type StoredVerificationCode = {
  id: string;
  userId: string;
  channel: 'email' | 'phone';
  target: string;
  codeHash: string;
  attempts: number;
  maxAttempts: number;
  expiresAt: string;
  consumedAt: string | null;
  createdAt: string;
};

export type StoredUser = {
  id: string;
  name: string;
  email: string;
  phone: string;
  passwordSalt: string;
  passwordHash: string;
  duressSalt?: string | null;
  duressHash: string | null;
  emailVerified?: boolean;
  emailVerifiedAt?: string | null;
  phoneVerified?: boolean;
  phoneVerifiedAt?: string | null;
  notificationPreferences?: NotificationPreferences;
  privacyPreferences?: PrivacyPreferences;
  deletionRequestedAt?: string | null;
  deletionScheduledFor?: string | null;
  deletionFinalizedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
};

export type StoredSession = {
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

export type StoredContact = {
  id: string;
  userId: string;
  contactName: string;
  contactPhone: string | null;
  contactEmail: string | null;
  priorityLevel: number;
};

export type StoredCheckin = {
  id: string;
  userId: string;
  deadline: string;
  message: string | null;
  contactIds: string[] | null;
  status: string;
  createdAt: string;
};

export type StoredZone = {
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

export type StoredAlert = {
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

export type StoredEvidence = {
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

export type PqcCipherMode = 'ML-KEM-768+AES-256-GCM' | 'ML-KEM-1024+AES-256-GCM';

export type PendingPqcKey = {
  keyId: string;
  mode: PqcCipherMode;
  secretKey: Uint8Array;
  fingerprint: string;
  expiresAt: number;
};

export type ActivePqcKey = {
  keyId: string;
  mode: PqcCipherMode;
  aesKey: Buffer;
  fingerprint: string;
  establishedAt: string;
  expiresAt: number;
};

export type StoredAdmin = {
  id: string;
  email: string;
  name: string;
  role: string;
  passwordSalt: string;
  passwordHash: string;
};

