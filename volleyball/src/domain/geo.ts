import { COURTS, type CourtId } from './types';

export interface Coords {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_M = 6_371_000;

function toRad(value: number): number {
  return (value * Math.PI) / 180;
}

/** 两点球面距离（米），Haversine。 */
export function haversineMeters(a: Coords, b: Coords): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '--';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function courtCoords(court: CourtId): Coords {
  const found = COURTS.find((item) => item.id === court) ?? COURTS[0]!;
  return { lat: found.lat, lng: found.lng };
}

export function distanceToCourt(court: CourtId, from: Coords): number {
  return haversineMeters(from, courtCoords(court));
}

export function nearestCourt(from: Coords): CourtId {
  const first = COURTS[0]!;
  let best: CourtId = first.id;
  let bestDistance = distanceToCourt(first.id, from);
  for (const court of COURTS) {
    const distance = distanceToCourt(court.id, from);
    if (distance < bestDistance) {
      best = court.id;
      bestDistance = distance;
    }
  }
  return best;
}
