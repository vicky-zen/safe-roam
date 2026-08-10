/**
 * src/validators/internal.validator.ts
 *
 * Joi schema for the internal anomaly endpoint payload
 * sent by the Java Anomaly Engine.
 */

import Joi from 'joi';

export const anomalySchema = Joi.object({
  sessionId:   Joi.string().uuid().required(),
  userId:      Joi.string().uuid().required(),
  alertType:   Joi.string()
    .valid(
      'route_deviation',
      'ping_silence',
      'speed_anomaly',
      'late_arrival',
      'battery_critical',
      'checkin_missed'
    )
    .required(),
  severity:      Joi.string().valid('soft', 'medium', 'high', 'critical').required(),
  severityScore: Joi.number().integer().min(1).max(100).required(),
  lastLat:       Joi.number().min(-90).max(90).optional(),
  lastLng:       Joi.number().min(-180).max(180).optional(),
  idempotencyKey: Joi.string().max(128).optional(),
  metadata:      Joi.object().optional(),
}).options({ allowUnknown: false });
