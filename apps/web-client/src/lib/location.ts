export type LocationFailureReason = 'denied' | 'timeout' | 'unavailable' | 'unsupported';

export type LocationResult =
  | { ok: true; lat: number; lng: number; accuracy?: number }
  | { ok: false; reason: LocationFailureReason };

export function parseFiniteCoord(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function hasFiniteCoords(lat: unknown, lng: unknown): boolean {
  return parseFiniteCoord(lat) !== null && parseFiniteCoord(lng) !== null;
}

export function formatCoords(lat: unknown, lng: unknown): string | null {
  const latNum = parseFiniteCoord(lat);
  const lngNum = parseFiniteCoord(lng);
  if (latNum === null || lngNum === null) return null;
  return `${latNum.toFixed(5)}, ${lngNum.toFixed(5)}`;
}

function mapGeoErrorCode(code: unknown): LocationFailureReason {
  if (code === 1) return 'denied';
  if (code === 3) return 'timeout';
  return 'unavailable';
}

function requestPositionOnce(
  getCurrentPosition: Geolocation['getCurrentPosition'],
  options: PositionOptions
): Promise<LocationResult> {
  return new Promise((resolve) => {
    try {
      getCurrentPosition(
        (position) => {
          const lat = parseFiniteCoord(position?.coords?.latitude);
          const lng = parseFiniteCoord(position?.coords?.longitude);
          if (lat === null || lng === null) {
            resolve({ ok: false, reason: 'unavailable' });
            return;
          }
          const accuracy = parseFiniteCoord(position?.coords?.accuracy);
          resolve({
            ok: true,
            lat,
            lng,
            ...(accuracy !== null ? { accuracy } : {}),
          });
        },
        (error) => {
          resolve({ ok: false, reason: mapGeoErrorCode(error?.code) });
        },
        options
      );
    } catch {
      resolve({ ok: false, reason: 'unavailable' });
    }
  });
}

export const HIGH_ACCURACY_GEO_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  timeout: 6_000,
};

export const FALLBACK_GEO_OPTIONS: PositionOptions = {
  enableHighAccuracy: false,
  timeout: 12_000,
};

export async function getLocationWithRetry(options?: {
  getCurrentPosition?: Geolocation['getCurrentPosition'];
  onRetry?: () => void;
}): Promise<LocationResult> {
  const geoFn =
    options?.getCurrentPosition ??
    (typeof navigator !== 'undefined' && navigator.geolocation?.getCurrentPosition
      ? navigator.geolocation.getCurrentPosition.bind(navigator.geolocation)
      : undefined);

  if (!geoFn) {
    return { ok: false, reason: 'unsupported' };
  }

  const firstAttempt = await requestPositionOnce(geoFn, HIGH_ACCURACY_GEO_OPTIONS);
  if (firstAttempt.ok || firstAttempt.reason === 'denied') {
    return firstAttempt;
  }

  options?.onRetry?.();
  return requestPositionOnce(geoFn, FALLBACK_GEO_OPTIONS);
}

export function formatLocationError(reason: LocationFailureReason): string {
  switch (reason) {
    case 'denied':
      return 'Location access is blocked on this device. Follow the steps below to turn it back on, then try again.';
    case 'timeout':
      return 'Could not get a GPS fix in time, even after trying a wider search. Move near a window or open sky and try again.';
    case 'unsupported':
      return 'This browser does not support location sharing.';
    case 'unavailable':
    default:
      return 'Your location could not be determined right now. Check that Location Services are turned on and try again.';
  }
}
