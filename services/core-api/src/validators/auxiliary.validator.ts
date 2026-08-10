/**
 * src/validators/auxiliary.validator.ts
 *
 * Bundled auxiliary validators for check-ins, safety zones, and evidence logs.
 * Hardened with Joi schemas that permit nulls for optional parameters to prevent
 * Kotlin Serialization validation failures.
 */

import Joi from 'joi';

// ── Scheduled check-ins ─────────────────────────────────────────

export const createCheckinSchema = Joi.object({
  deadline:   Joi.date().iso().greater('now').required()
    .messages({ 'date.greater': 'deadline must be a future date/time.' }),
  message:    Joi.string().trim().max(500).optional().allow(null),
  contactIds: Joi.array().items(Joi.string().uuid()).optional().allow(null),
}).options({ allowUnknown: false });

// ── Unsafe zones ────────────────────────────────────────────────

export const createZoneSchema = Joi.object({
  lat:          Joi.number().min(-90).max(90).required(),
  lng:          Joi.number().min(-180).max(180).required(),
  radiusMeters: Joi.number().integer().min(10).max(5000).optional().allow(null).default(100),
  title:        Joi.string().trim().max(100).optional().allow(null),
  description:  Joi.string().trim().max(1000).optional().allow(null),
  category:     Joi.string()
    .valid('theft', 'assault', 'harassment', 'poor_lighting', 'isolated_area', 'other')
    .optional().allow(null).default('other'),
  isAnonymous:  Joi.boolean().optional().allow(null).default(true),
  incidentTime: Joi.date().iso().max('now').optional().allow(null),
  photoUrl:     Joi.string().uri().max(2048).optional().allow(null),
}).options({ allowUnknown: false });

// ── Evidence journal ────────────────────────────────────────────

export const createEvidenceSchema = Joi.object({
  type:      Joi.string().valid('text', 'photo', 'audio', 'video').required(),
  sessionId: Joi.string().uuid().optional().allow(null),
  title:     Joi.string().trim().max(100).optional().allow(null),
  content:   Joi.string().max(10_000).when('type', {
    is:        'text',
    then:      Joi.required(),
    otherwise: Joi.optional().allow(null),
  }),
  fileUrl:       Joi.string().uri().max(2048).optional().allow(null),
  fileSizeBytes: Joi.number().integer().min(0).optional().allow(null),
  mimeType:      Joi.string().max(50).optional().allow(null),
  encryptionIv:  Joi.string().max(255).optional().allow(null),
  encryptionKeyId: Joi.string().max(255).optional().allow(null),
}).options({ allowUnknown: false });
