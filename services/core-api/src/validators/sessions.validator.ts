/**
 * src/validators/sessions.validator.ts
 *
 * Joi schemas for Travel Sessions and Location Pings.
 * Hardened with Joi schemas that permit nulls for optional parameters to prevent
 * Kotlin Serialization validation failures.
 */

import Joi from 'joi';

// ── Session start ──────────────────────────────────────────────

export const startSessionSchema = Joi.object({
  /** Origin point */
  originLat:       Joi.number().min(-90).max(90).required(),
  originLng:       Joi.number().min(-180).max(180).required(),
  originAddress:   Joi.string().trim().max(500).optional().allow(null),

  /** Destination */
  destLat:         Joi.number().min(-90).max(90).required(),
  destLng:         Joi.number().min(-180).max(180).required(),
  destAddress:     Joi.string().trim().max(500).optional().allow(null),

  transportMode:   Joi.string()
    .valid('car', 'walking', 'public_transit', 'cycling', 'rideshare')
    .optional().allow(null).default('car'),

  expectedDurationS: Joi.number().integer().min(1).max(86400).optional().allow(null),
  distanceMeters:    Joi.number().integer().min(1).optional().allow(null),
  routePolyline:     Joi.string().max(100_000).optional().allow(null),

  /** Client metadata: OS, PWA version, battery %, network type */
  metadata:        Joi.object().optional().allow(null),
}).options({ allowUnknown: false });

// ── Ping ──────────────────────────────────────────────────────

export const pingSchema = Joi.object({
  lat:      Joi.number().min(-90).max(90).required(),
  lng:      Joi.number().min(-180).max(180).required(),
  speed:    Joi.number().min(0).max(500).optional().allow(null),   // m/s
  accuracy: Joi.number().min(0).max(10000).optional().allow(null), // metres
  heading:  Joi.number().min(0).max(360).optional().allow(null),
  metadata: Joi.object().optional().allow(null),
}).options({ allowUnknown: false });

export const batchedPingSchema = Joi.object({
  batchId: Joi.string().trim().min(8).max(200).required(),
  pings: Joi.array().items(Joi.object({
    idempotencyKey: Joi.string().trim().min(8).max(200).required(),
    capturedAt: Joi.date().iso().required(),
    ping: pingSchema.required(),
  }).options({ allowUnknown: false })).min(1).max(100).required(),
}).options({ allowUnknown: false });

// ── SOS ───────────────────────────────────────────────────────

export const sosSchema = Joi.object({
  message: Joi.string().trim().max(500).optional().allow(null),
}).options({ allowUnknown: false });

export const snoozeSchema = Joi.object({
  durationMinutes: Joi.number().integer().valid(15, 30, 60).required(),
}).options({ allowUnknown: false });
