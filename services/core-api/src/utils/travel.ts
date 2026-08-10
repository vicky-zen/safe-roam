/**
 * Calculations for telemetry, geofences, and safety speeds.
 */

export interface LocationTime {
  lat: number;
  lng: number;
  time: Date;
}

/**
 * Calculates the Haversine distance in kilometers between two points.
 */
export function getDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371; // Earth's radius in km
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) *
    Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c;
}

/**
 * Heuristic checks to verify if a user's location jumps imply physically impossible travel.
 * Threshold defaults to 1000 km/h (commercial jet speed).
 */
export function checkImpossibleTravel(
  ping1: LocationTime,
  ping2: LocationTime,
  speedLimitKmh = 1000
): { impossible: boolean; speedKmh: number; distanceKm: number } {
  const distanceKm = getDistanceKm(ping1.lat, ping1.lng, ping2.lat, ping2.lng);
  const timeDiffMs = Math.abs(ping2.time.getTime() - ping1.time.getTime());

  if (timeDiffMs === 0) {
    const isAnomalous = distanceKm > 0.05; // 50m discrepancy at the exact same millisecond
    return {
      impossible: isAnomalous,
      speedKmh: isAnomalous ? Infinity : 0,
      distanceKm
    };
  }

  const hours = timeDiffMs / 1000 / 3600;
  const speedKmh = distanceKm / hours;

  return {
    impossible: speedKmh > speedLimitKmh,
    speedKmh,
    distanceKm
  };
}
