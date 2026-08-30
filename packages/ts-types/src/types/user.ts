/**
 * packages/shared/src/types/user.ts
 *
 * User profile, settings, and session management contracts.
 */

import type { ISODateString, UUID } from './common.js';

// ── User profile ────────────────────────────────────────────────

export interface UserProfileResponse {
  readonly id:              UUID;
  readonly name:            string;
  readonly email:           string;
  readonly phone:           string | null;
  readonly avatarUrl:       string | null;
  readonly phoneVerified:   boolean;
  readonly emailVerified:   boolean;
  readonly shakeSOSEnabled: boolean;
  readonly fcmToken:        string | null;
  readonly createdAt:       ISODateString;
}

export interface UpdateProfileRequest {
  readonly name?:            string;
  readonly phone?:           string;
  readonly avatarUrl?:       string;
  readonly shakeSOSEnabled?: boolean;
}

export interface UpdateFcmTokenRequest {
  readonly fcmToken: string | null;
}

// ── Notification settings ───────────────────────────────────────

export interface NotificationSettingsResponse {
  readonly notifyJourneyStart:  boolean;
  readonly notifyJourneyEnd:    boolean;
  readonly notifyBatteryLow:    boolean;
  readonly notifyViaSms:        boolean;
  readonly notifyViaEmail:      boolean;
  readonly quietHoursEnabled:   boolean;
  readonly quietHoursStart:     string | null;
  readonly quietHoursEnd:       string | null;
}

export interface UpdateNotificationSettingsRequest {
  readonly notifyJourneyStart?:  boolean;
  readonly notifyJourneyEnd?:    boolean;
  readonly notifyBatteryLow?:    boolean;
  readonly notifyViaSms?:        boolean;
  readonly notifyViaEmail?:      boolean;
  readonly quietHoursEnabled?:   boolean;
  readonly quietHoursStart?:     string | null;
  readonly quietHoursEnd?:       string | null;
}

// ── Escalation settings ─────────────────────────────────────────

export interface EscalationSettingsResponse {
  readonly escalationLevel1TimeoutS: number | null;
  readonly escalationLevel2TimeoutS: number | null;
  readonly escalationLevel3TimeoutS: number | null;
}

export interface UpdateEscalationSettingsRequest {
  readonly escalationLevel1TimeoutS?: number | null;
  readonly escalationLevel2TimeoutS?: number | null;
  readonly escalationLevel3TimeoutS?: number | null;
}

// ── Privacy settings ────────────────────────────────────────────

export interface PrivacySettingsResponse {
  readonly privacyAnonymousReports: boolean;
  readonly locationRetentionDays:   number;
  readonly storeLocationHistory:    boolean;
}

export interface UpdatePrivacySettingsRequest {
  readonly privacyAnonymousReports?: boolean;
  readonly locationRetentionDays?:   number;
  readonly storeLocationHistory?:    boolean;
}

// ── Active sessions (Security Settings) ────────────────────────

export interface ActiveSessionResponse {
  readonly id:         UUID;
  readonly deviceInfo: string | null;
  readonly ipAddress:  string | null;
  readonly createdAt:  ISODateString;
  readonly expiresAt:  ISODateString;
  readonly isCurrent:  boolean;
}

// ── Duress status ───────────────────────────────────────────────

export interface DuressStatusResponse {
  readonly configured: boolean;
}

// ── Duress password management ──────────────────────────────────

export interface UpdateDuressPasswordRequest {
  readonly currentPassword:   string;
  readonly newDuressPassword: string;
}

export interface RemoveDuressPasswordRequest {
  readonly currentPassword: string;
}
