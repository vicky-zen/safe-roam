/**
 * packages/shared/src/types/session.ts
 *
 * Travel session request/response contracts.
 */

import type { ISODateString, UUID } from './common.js';

export type TransportMode = 'car' | 'walking' | 'public_transit' | 'cycling' | 'rideshare';
export type SessionStatus  = 'active' | 'completed' | 'sos' | 'cancelled' | 'expired';

// ── Start ──────────────────────────────────────────────────────

export interface StartSessionRequest {
  readonly originLat:          number;
  readonly originLng:          number;
  readonly originAddress?:     string;
  readonly destLat:            number;
  readonly destLng:            number;
  readonly destAddress?:       string;
  readonly transportMode?:     TransportMode;
  readonly expectedDurationS?: number;
  readonly distanceMeters?:    number;
  readonly routePolyline?:     string;
  readonly metadata?:          Record<string, unknown>;
}

export interface StartSessionResponse {
  readonly sessionId:     UUID;
  readonly routeId:       UUID;
  readonly status:        SessionStatus;
  readonly shareToken:    string;
  readonly startedAt:     ISODateString;
  readonly expectedEndAt: ISODateString | null;
  readonly transportMode: TransportMode;
}

// ── Ping ──────────────────────────────────────────────────────

export interface PingRequest {
  readonly lat:      number;
  readonly lng:      number;
  readonly speed?:   number;
  readonly accuracy?: number;
  readonly heading?: number;
  readonly metadata?: Record<string, unknown>;
}

export interface PingResponse {
  readonly pingId:    number;
  readonly sessionId: UUID;
  readonly lat:       string;
  readonly lng:       string;
  readonly pingedAt:  ISODateString;
}

export interface BatchedPingItem {
  readonly idempotencyKey: string;
  readonly capturedAt: ISODateString;
  readonly ping: PingRequest;
}

export interface BatchedPingRequest {
  readonly batchId: string;
  readonly pings: readonly BatchedPingItem[];
}

export interface BatchedPingResponse {
  readonly batchId: string;
  readonly accepted: readonly PingResponse[];
}

// ── End ───────────────────────────────────────────────────────

export interface EndSessionResponse {
  readonly sessionId: UUID;
  readonly status:    'completed';
  readonly endedAt:   ISODateString;
}

// ── SOS ───────────────────────────────────────────────────────

export interface SosRequest {
  readonly message?: string;
}

export interface SosResponse {
  readonly alertId:     UUID;
  readonly sessionId:   UUID;
  readonly status:      'sos';
  readonly triggeredAt: ISODateString;
}

// ── Check-in ──────────────────────────────────────────────────

export interface SessionCheckinResponse {
  readonly sessionId: UUID;
  readonly status:    SessionStatus;
}

// ── Session ID param ──────────────────────────────────────────

export interface SessionIdParams {
  readonly id: UUID;
  readonly [key: string]: string;
}

// ── Session list query (Journey History) ──────────────────────

export interface SessionListQuery {
  readonly page?:   string;
  readonly limit?:  string;
  readonly status?: string;
  readonly [key: string]: string | string[] | undefined;
}

// ── Session list item (Journey History card) ───────────────────

export interface SessionListItem {
  readonly id:            UUID;
  readonly status:        SessionStatus;
  readonly transportMode: TransportMode;
  readonly originAddress: string | null;
  readonly destAddress:   string | null;
  readonly startedAt:     ISODateString;
  readonly endedAt:       ISODateString | null;
  readonly pingCount:     number;
  readonly hasAlert:      boolean;
  readonly shareToken:    string | null;
}

// ── Session detail (Journey Details screen) ────────────────────

export interface SessionDetailResponse {
  readonly id:              UUID;
  readonly status:          SessionStatus;
  readonly transportMode:   TransportMode;
  readonly shareToken:      string | null;
  readonly escalationLevel: number;
  readonly sosTriggered:    boolean;
  readonly sosTriggeredAt:  ISODateString | null;
  readonly startedAt:       ISODateString;
  readonly endedAt:         ISODateString | null;
  readonly lastPingAt:      ISODateString | null;
  readonly expectedEndAt:   ISODateString | null;
  readonly route: {
    readonly originLat:      string;
    readonly originLng:      string;
    readonly originAddress:  string | null;
    readonly destLat:        string;
    readonly destLng:        string;
    readonly destAddress:    string | null;
    readonly distanceMeters: number | null;
    readonly routePolyline:  string | null;
  } | null;
}

// ── Session active (Home Dashboard) ──────────────────────────

export interface ActiveSessionSummary {
  readonly sessionId:       UUID;
  readonly status:          SessionStatus;
  readonly transportMode:   TransportMode;
  readonly shareToken:      string | null;
  readonly startedAt:       ISODateString;
  readonly expectedEndAt:   ISODateString | null;
  readonly lastPingAt:      ISODateString | null;
  readonly escalationLevel: number;
  readonly destAddress:     string | null;
}

// ── Active emergency (Active Emergency screen) ─────────────────

export interface ActiveEmergencyResponse {
  readonly sessionId:       UUID;
  readonly alertId:         UUID;
  readonly alertType:       string;
  readonly severity:        string;
  readonly escalationLevel: number;
  readonly triggeredAt:     ISODateString;
  readonly lastLat:         string | null;
  readonly lastLng:         string | null;
}

// ── Snooze (Journey Alert Warning) ───────────────────────────

export interface SnoozeRequest {
  readonly durationMinutes: number;  // 1–30
}

export interface SnoozeResponse {
  readonly sessionId:    UUID;
  readonly snoozedUntil: ISODateString;
}

// ── Public tracking token routes ─────────────────────────────

export interface TrackingTokenParams {
  readonly token: string;
  readonly [key: string]: string;
}

export interface TrackingPageResponse {
  readonly sessionId:     UUID;
  readonly userName:      string;
  readonly status:        SessionStatus;
  readonly lastLat:       string | null;
  readonly lastLng:       string | null;
  readonly lastPingAt:    ISODateString | null;
  readonly destAddress:   string | null;
  readonly hasAlert:      boolean;
  readonly shareToken:    string;
}

export interface TrackingAcknowledgeRequest {
  readonly contactName?: string;
}

export interface TrackingAcknowledgeResponse {
  readonly acknowledged: boolean;
  readonly recordedAt:   ISODateString;
}

export interface TrackingStatusResponse {
  readonly sessionId:     UUID;
  readonly status:        SessionStatus;
  readonly userName:      string;
  readonly originAddress: string | null;
  readonly destAddress:   string | null;
  readonly startedAt:     ISODateString;
  readonly endedAt:       ISODateString | null;
  readonly durationS:     number | null;
  readonly distanceMeters: number | null;
  readonly hasAnomaly:    boolean;
}
