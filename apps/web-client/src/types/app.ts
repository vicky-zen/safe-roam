export type View = 'home' | 'journeys' | 'contacts' | 'checkins' | 'zones' | 'alerts' | 'tools' | 'settings';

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

export type UserSessionItem = {
  jti: string;
  deviceLabel: string;
  ipAddress: string | null;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  isCurrent: boolean;
};

export type User = {
  id: string;
  name: string;
  email: string;
  phone?: string;
  role?: 'user' | 'admin';
  hasDuressPassword?: boolean;
  mfaEnabled?: boolean;
  mfaEnrollmentRequired?: boolean;
  mfaRecoveryCodesRemaining?: number;
  emailVerified?: boolean;
  emailVerifiedAt?: string | null;
  phoneVerified?: boolean;
  phoneVerifiedAt?: string | null;
  notificationPreferences?: NotificationPreferences;
  privacyPreferences?: PrivacyPreferences;
  deletionScheduledFor?: string | null;
};

export type Session = {
  id?: string;
  sessionId: string;
  status: string;
  startedAt: string;
  expectedEndAt: string | null;
  destAddress?: string | null;
  lastPingAt?: string | null;
  pingCount?: number;
  lastLat?: string | null;
  lastLng?: string | null;
  offlineSosToken?: string | null;
  offlineSosTokenExpiresAt?: string | null;
};

export type Contact = {
  id: string;
  contactName: string;
  contactPhone: string | null;
  contactEmail: string | null;
  priorityLevel: number;
};

export type AlertDelivery = {
  id: string;
  contactName: string;
  channel: 'sms' | 'email' | 'push';
  destination: string;
  provider: string;
  status: 'queued' | 'retrying' | 'sent' | 'delivered' | 'failed' | 'bounced';
  attempts: number;
  maxAttempts: number;
  providerMessageId: string | null;
  failureReason: string | null;
  fallbackFromDeliveryId: string | null;
  sentAt: string | null;
  deliveredAt: string | null;
};

export type DeliverySummary = {
  totalDeliveries: number;
  totalContacts: number;
  deliveredContacts: number;
  sentContacts: number;
  pendingContacts: number;
  failedContacts: number;
  overallStatus: 'not_dispatched' | 'retrying' | 'sent' | 'delivered' | 'partially_delivered' | 'failed';
};

export type Alert = {
  id: string;
  alertType: string;
  severity: string;
  status: string;
  createdAt: string;
  isRead?: boolean;
  lastLat?: string | null;
  lastLng?: string | null;
  responseToken?: string;
  deliveries?: AlertDelivery[];
  deliverySummary?: DeliverySummary;
};

export type Evidence = {
  id: string;
  type: string;
  title: string | null;
  content: string | null;
  mimeType?: string | null;
  fileSizeBytes?: number | null;
  sha256Checksum?: string | null;
  originalFilename?: string | null;
  hasFile?: boolean;
  cipherMode?: string | null;
  pqcKeyId?: string | null;
  pqcVerified?: boolean;
  createdAt: string;
};

export type Checkin = {
  id: string;
  deadline: string;
  message: string | null;
  contactIds: string[] | null;
  status: string;
  createdAt: string;
};

export type Zone = {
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

export type TrackingPage = {
  sessionId?: string;
  userName?: string;
  status: 'active' | 'completed' | string;
  endedAt?: string | null;
  lastLat?: string | null;
  lastLng?: string | null;
  lastPingAt?: string | null;
  destAddress?: string | null;
  hasAlert: boolean;
};

export type EmergencyPage = {
  alertId: string;
  userName: string;
  alertType: string;
  severity: string;
  triggeredAt: string;
  lastLat: string | null;
  lastLng: string | null;
  sessionId: string | null;
};

export type ConfigOption<T extends string | number> = { value: T; label: string };

export type ClientConfig = {
  market: { countryCode: string; countryName: string; defaultPhonePrefix: string; emergencyNumber: string };
  journeyDurations: ConfigOption<number>[];
  transportModes: ConfigOption<string>[];
  snoozeDurations: ConfigOption<number>[];
  zoneCategories: ConfigOption<string>[];
  fakeCallDelays: ConfigOption<number>[];
  fakeCallCallerName: string;
};
