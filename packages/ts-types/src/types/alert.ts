/**
 * packages/shared/src/types/alert.ts
 */

import type { ISODateString, UUID } from './common.js';

export type AlertType =
  | 'route_deviation'
  | 'ping_silence'
  | 'speed_anomaly'
  | 'late_arrival'
  | 'manual_sos'
  | 'shake_sos'
  | 'duress_login'
  | 'battery_critical'
  | 'checkin_missed';

export type AlertSeverity = 'soft' | 'medium' | 'high' | 'critical';
export type AlertStatus =
  | 'pending'
  | 'escalating'
  | 'resolved'
  | 'false_positive'
  | 'manual_handoff_requested'
  | 'manual_handoff_confirmed'
  | 'emergency_services_called';

// ── Internal anomaly ingest (Java → Node.js) ─────────────────────

export interface AnomalyRequest {
  readonly sessionId:       UUID;
  readonly userId:          UUID;
  readonly alertType:       AlertType;
  readonly severity:        AlertSeverity;
  readonly severityScore:   number;
  readonly lastLat?:        number;
  readonly lastLng?:        number;
  readonly idempotencyKey?: string;
  readonly metadata?:       Record<string, unknown>;
}

export interface AnomalyResponse {
  readonly alertId:          UUID;
  readonly sessionId:        UUID;
  readonly alertType:        AlertType;
  readonly severity:         AlertSeverity;
  readonly severityScore:    number;
  readonly escalationLevel:  number;
  readonly triggeredAt:      ISODateString;
}

// ── Alert list & detail responses ──────────────────────────────

export interface AlertResponse {
  readonly id:                 UUID;
  readonly sessionId:          UUID | null;
  readonly alertType:          AlertType;
  readonly severity:           AlertSeverity;
  readonly severityScore:      number;
  readonly status:             AlertStatus;
  readonly isRead:             boolean;
  readonly readAt:             ISODateString | null;
  readonly sosMessage:         string | null;
  readonly lastLat:            string | null;
  readonly lastLng:            string | null;
  readonly resolvedAt:         ISODateString | null;
  readonly resolutionNote:     string | null;
  readonly anomalyTriggeredAt: ISODateString;
  readonly createdAt:          ISODateString;
}

// ── Alert list query (Alert Center filters) ─────────────────────

export interface AlertListQuery {
  readonly page?:       string;
  readonly limit?:      string;
  readonly status?:     string;
  readonly type?:       string;
  readonly contactId?:  string;
  readonly unread?:     string;  // 'true' | 'false'
  readonly [key: string]: string | string[] | undefined;
}

// ── Mark read ───────────────────────────────────────────────

export interface MarkReadRequest {
  /** alertIds to mark read. If empty/absent, marks ALL unread for the user. */
  readonly alertIds?: UUID[];
}

export interface MarkReadResponse {
  readonly markedCount: number;
}

// ── Test alert ───────────────────────────────────────────────

export interface TestAlertRequest {
  readonly contactId: UUID;
}

export interface TestAlertResponse {
  readonly contactId:  UUID;
  readonly sentVia:    string[];
  readonly sentAt:     ISODateString;
}

// ── Emergency token page (public — no JWT) ──────────────────────

export interface EmergencyAlertResponse {
  readonly alertId:        UUID;
  readonly userName:       string;
  readonly alertType:      AlertType;
  readonly severity:       AlertSeverity;
  readonly triggeredAt:    ISODateString;
  readonly lastLat:        string | null;
  readonly lastLng:        string | null;
  readonly escalationLevel: number;
  readonly sessionId:      UUID | null;
  readonly shareToken:     string | null;
}

export interface EmergencyAcknowledgeRequest {
  readonly contactName?: string;
  readonly outcome:      'acknowledged' | 'called_emergency';
}

export interface EmergencyAcknowledgeResponse {
  readonly acknowledged: boolean;
  readonly recordedAt:   ISODateString;
}

// ── Token param for emergency routes ───────────────────────────

export interface AlertTokenParams {
  readonly token: string;
  readonly [key: string]: string;
}
