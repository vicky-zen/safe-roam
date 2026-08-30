/**
 * packages/shared/src/types/auth.ts
 *
 * Auth request/response contracts — shared between API and PWA.
 */

import type { ISODateString, UUID } from './common.js';

// ── Register ───────────────────────────────────────────────────

export interface RegisterRequest {
  readonly name:             string;
  readonly email:            string;
  readonly password:         string;
  readonly duressPassword?:  string;
  readonly phone?:           string;
  readonly termsAccepted?:   boolean;
  readonly privacyAccepted?: boolean;
  readonly deviceId?:        string;
  readonly fcmToken?:        string;
  readonly platform?:        'android' | 'ios' | 'web';
  readonly appVersion?:      string;
  readonly deviceModel?:     string;
  readonly osVersion?:       string;
  readonly locale?:          string;
}

export interface RegisterResponseData {
  readonly id:    UUID;
  readonly email: string;
  readonly name:  string;
}

// ── Login ──────────────────────────────────────────────────────

export interface LoginRequest {
  readonly email:        string;
  readonly password:     string;
  readonly deviceId?:    string;
  readonly fcmToken?:    string;
  readonly platform?:    'android' | 'ios' | 'web';
  readonly appVersion?:  string;
  readonly deviceModel?: string;
  readonly osVersion?:   string;
  readonly locale?:      string;
  readonly totpCode?:    string;
}

export interface UserProfile {
  readonly id:    UUID;
  readonly email: string;
  readonly name:  string;
}

export interface LoginResponseData {
  readonly expiresIn:   number;
  readonly user:        UserProfile;
}

// ── Refresh ────────────────────────────────────────────────────

// No request body — reads httpOnly cookie automatically

export interface RefreshResponseData {
  readonly expiresIn:   number;
  readonly user:        UserProfile;
}

// ── JWT payload (decoded) ──────────────────────────────────────

export interface AccessTokenPayload {
  readonly sub:       UUID;
  readonly email:     string;
  readonly name:      string;
  readonly is_duress: boolean;
  readonly iat?:      number;
  readonly exp?:      number;
}

// ── Revoke / password change ───────────────────────────────────

export interface ChangePasswordRequest {
  readonly currentPassword: string;
  readonly newPassword:     string;
  readonly duressPassword?: string;
}

export interface AuthTimestamps {
  readonly createdAt: ISODateString;
  readonly updatedAt: ISODateString;
}
