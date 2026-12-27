import type { Session } from '../types/app';

export const EMERGENCY_SESSION_DURATION_S = 1800;
export const EMERGENCY_LOCATION_TIMEOUT_MS = 3_000;
export const EMERGENCY_SESSION_START_TIMEOUT_MS = 8_000;

export interface EmergencyLocationResult {
  lat: number;
  lng: number;
}

export interface EmergencySessionStartResponse {
  sessionId: string;
  shareToken?: string | null;
  offlineSosToken?: string | null;
  offlineSosTokenExpiresAt?: string | null;
}

export interface ResolveIdleSosSessionDeps {
  getBestEffortLocation: () => Promise<EmergencyLocationResult | null>;
  startEmergencySession: (
    payload: {
      originLat?: number;
      originLng?: number;
      destAddress: string;
      expectedDurationS: number;
      metadata: { clientPlatform: 'ios_pwa' | 'web' };
    },
    signal: AbortSignal
  ) => Promise<EmergencySessionStartResponse>;
  fetchActiveSession: () => Promise<Session | null>;
  clientPlatform: 'ios_pwa' | 'web';
  isConflictError: (reason: unknown) => boolean;
  locationTimeoutMs?: number;
  sessionStartTimeoutMs?: number;
}

export type ResolveIdleSosSessionResult =
  | {
      ok: true;
      session: Pick<
        Session,
        'sessionId' | 'lastLat' | 'lastLng' | 'offlineSosToken' | 'offlineSosTokenExpiresAt'
      >;
      location: EmergencyLocationResult | null;
      reusedExisting: boolean;
    }
  | {
      ok: false;
      reason: unknown;
      timedOut: boolean;
    };

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, onTimeout?: () => void): Promise<{ timedOut: false; value: T } | { timedOut: true }> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      onTimeout?.();
      resolve({ timedOut: true });
    }, timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve({ timedOut: false, value });
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

export function getBestEffortBrowserLocation(
  timeoutMs = EMERGENCY_LOCATION_TIMEOUT_MS
): Promise<EmergencyLocationResult | null> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve(null);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords;
        if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
          resolve({ lat: latitude, lng: longitude });
        } else {
          resolve(null);
        }
      },
      () => resolve(null),
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: timeoutMs }
    );
  });
}

/**
 * Resolves an active session for an emergency SOS triggered when idle:
 * - Best-effort location fetch bounded by a short timeout (missing/slow location never blocks SOS).
 * - Creates an emergency session (1800s duration) bounded by a timeout via AbortController.
 * - If session creation returns 409 Conflict (already active), fetches the active session instead.
 */
export async function resolveIdleSosSession(
  deps: ResolveIdleSosSessionDeps
): Promise<ResolveIdleSosSessionResult> {
  const locationTimeoutMs = deps.locationTimeoutMs ?? EMERGENCY_LOCATION_TIMEOUT_MS;
  const sessionStartTimeoutMs = deps.sessionStartTimeoutMs ?? EMERGENCY_SESSION_START_TIMEOUT_MS;

  let location: EmergencyLocationResult | null = null;
  try {
    const locOutcome = await withTimeout(deps.getBestEffortLocation(), locationTimeoutMs);
    if (!locOutcome.timedOut && locOutcome.value) {
      const { lat, lng } = locOutcome.value;
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        location = { lat, lng };
      }
    }
  } catch {
    location = null;
  }

  const payload: {
    originLat?: number;
    originLng?: number;
    destAddress: string;
    expectedDurationS: number;
    metadata: { clientPlatform: 'ios_pwa' | 'web' };
  } = {
    destAddress: 'Emergency SOS',
    expectedDurationS: EMERGENCY_SESSION_DURATION_S,
    metadata: { clientPlatform: deps.clientPlatform },
  };
  if (location) {
    payload.originLat = location.lat;
    payload.originLng = location.lng;
  }

  const controller = new AbortController();
  try {
    const startOutcome = await withTimeout(
      deps.startEmergencySession(payload, controller.signal),
      sessionStartTimeoutMs,
      () => controller.abort()
    );
    if (startOutcome.timedOut) {
      return {
        ok: false,
        reason: new Error('Emergency session creation timed out.'),
        timedOut: true,
      };
    }
    const created = startOutcome.value;
    return {
      ok: true,
      session: {
        sessionId: created.sessionId,
        lastLat: location ? String(location.lat) : null,
        lastLng: location ? String(location.lng) : null,
        offlineSosToken: created.offlineSosToken ?? null,
        offlineSosTokenExpiresAt: created.offlineSosTokenExpiresAt ?? null,
      },
      location,
      reusedExisting: false,
    };
  } catch (reason) {
    if (deps.isConflictError(reason)) {
      try {
        const existing = await deps.fetchActiveSession();
        if (existing?.sessionId) {
          return {
            ok: true,
            session: {
              sessionId: existing.sessionId,
              lastLat: existing.lastLat ?? (location ? String(location.lat) : null),
              lastLng: existing.lastLng ?? (location ? String(location.lng) : null),
              offlineSosToken: existing.offlineSosToken ?? null,
              offlineSosTokenExpiresAt: existing.offlineSosTokenExpiresAt ?? null,
            },
            location,
            reusedExisting: true,
          };
        }
      } catch (fetchErr) {
        return { ok: false, reason: fetchErr, timedOut: false };
      }
    }
    return { ok: false, reason, timedOut: false };
  }
}
