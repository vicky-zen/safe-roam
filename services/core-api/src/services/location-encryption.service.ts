import type { LocationPing } from '../entities/LocationPing.js';
import type { Route } from '../entities/Route.js';
import type { Alert } from '../entities/Alert.js';
import { decryptJson, encryptJson, type EncryptedEnvelope } from './encryption.service.js';

export interface PrivatePingTelemetry {
  lat: number;
  lng: number;
  speed: number | null;
  accuracy: number | null;
  heading: number | null;
  metadata: Record<string, unknown> | null;
}

export interface PrivateRouteTelemetry {
  originLat: number;
  originLng: number;
  originAddress: string | null;
  destLat: number;
  destLng: number;
  destAddress: string | null;
  routePolyline: string | null;
}

export const encryptPingTelemetry = (value: PrivatePingTelemetry): EncryptedEnvelope => encryptJson(value);
export const encryptRouteTelemetry = (value: PrivateRouteTelemetry): EncryptedEnvelope => encryptJson(value);
export type PrivateAlertLocation = { lat: number; lng: number };
export const encryptAlertLocation = (value: PrivateAlertLocation): EncryptedEnvelope => encryptJson(value);

export function decryptAlertLocation(alert: Alert): PrivateAlertLocation | null {
  if (alert.encryptedLocation) return decryptJson<PrivateAlertLocation>(alert.encryptedLocation);
  if (alert.lastLat == null || alert.lastLng == null) return null;
  return { lat: Number(alert.lastLat), lng: Number(alert.lastLng) };
}

export function decryptPingTelemetry(ping: LocationPing): PrivatePingTelemetry {
  if (ping.encryptedLocation) {
    return decryptJson<PrivatePingTelemetry>(ping.encryptedLocation);
  }
  if (ping.lat == null || ping.lng == null) throw new Error(`Location ping ${ping.id} has no decryptable coordinates.`);
  return {
    lat: Number(ping.lat),
    lng: Number(ping.lng),
    speed: ping.speed == null ? null : Number(ping.speed),
    accuracy: ping.accuracy == null ? null : Number(ping.accuracy),
    heading: ping.heading == null ? null : Number(ping.heading),
    metadata: ping.metadata,
  };
}

export function decryptRouteTelemetry(route: Route): PrivateRouteTelemetry {
  if (route.encryptedEndpoints) {
    return decryptJson<PrivateRouteTelemetry>(route.encryptedEndpoints);
  }
  if (route.originLat == null || route.originLng == null || route.destLat == null || route.destLng == null) {
    throw new Error(`Route ${route.id} has no decryptable endpoints.`);
  }
  return {
    originLat: Number(route.originLat),
    originLng: Number(route.originLng),
    originAddress: route.originAddress,
    destLat: Number(route.destLat),
    destLng: Number(route.destLng),
    destAddress: route.destAddress,
    routePolyline: route.routePolyline,
  };
}
