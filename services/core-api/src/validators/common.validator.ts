/**
 * src/validators/common.validator.ts
 *
 * Shared Joi schemas for batch operations and common patterns.
 * DRY up validation across controllers.
 */

import Joi from 'joi';
import { uuidPattern } from '../types/common/index.js';

// ── UUID Array ──────────────────────────────────────────────────

export const uuidArraySchema = Joi.array()
  .items(Joi.string().pattern(uuidPattern).required())
  .min(1)
  .max(100)
  .messages({
    'array.min': 'At least one ID is required.',
    'array.max': 'Maximum 100 items allowed per request.',
  });

// ── Batch Delete ─────────────────────────────────────────────────

export const batchDeleteSchema = Joi.object({
  ids: uuidArraySchema,
}).options({ allowUnknown: false });

// ── Batch Update Status ─────────────────────────────────────────

export const batchUpdateStatusSchema = Joi.object({
  ids: uuidArraySchema,
  status: Joi.string().valid(
    'pending', 'escalating', 'resolved',
    'false_positive', 'manual_handoff_requested', 'manual_handoff_confirmed', 'emergency_services_called'
  ).required(),
}).options({ allowUnknown: false });

// ── Batch Mark Read ──────────────────────────────────────────────

export const batchMarkReadSchema = Joi.object({
  ids: uuidArraySchema.optional(),
  markAll: Joi.boolean().default(false),
}).options({ allowUnknown: false });

// ── Search/Filter ─────────────────────────────────────────────────

export const searchQuerySchema = Joi.object({
  q: Joi.string().min(1).max(200).trim(),
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
  sort: Joi.string().valid('createdAt', 'updatedAt', 'name', 'email').default('createdAt'),
  order: Joi.string().valid('ASC', 'DESC').default('DESC'),
}).options({ allowUnknown: false });

// ── Date Range ────────────────────────────────────────────────────

export const dateRangeSchema = Joi.object({
  from: Joi.date().iso().required(),
  to: Joi.date().iso().required(),
}).custom((value, helpers) => {
  if (value.to <= value.from) {
    return helpers.error('dateRange.invalid');
  }
  return value;
}).messages({
  'dateRange.invalid': 'End date must be after start date.',
});

// ── Geo Bounding Box ──────────────────────────────────────────────

export const boundingBoxSchema = Joi.object({
  northLat: Joi.number().min(-90).max(90).required(),
  southLat: Joi.number().min(-90).max(90).required(),
  eastLng: Joi.number().min(-180).max(180).required(),
  westLng: Joi.number().min(-180).max(180).required(),
}).custom((value, helpers) => {
  if (value.northLat <= value.southLat || value.eastLng <= value.westLng) {
    return helpers.error('bbox.invalid');
  }
  return value;
}).messages({
  'bbox.invalid': 'Invalid bounding box coordinates.',
});

// ── Pagination ────────────────────────────────────────────────────

export const paginationSchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
}).options({ allowUnknown: false });

// ── Cursor Pagination ─────────────────────────────────────────────

export const cursorPaginationSchema = Joi.object({
  cursor: Joi.string().optional(),
  limit: Joi.number().integer().min(1).max(100).default(20),
  direction: Joi.string().valid('ASC', 'DESC').default('DESC'),
}).options({ allowUnknown: false });

// ── Bulk Contact Assignment ──────────────────────────────────────

export const bulkAssignContactsSchema = Joi.object({
  userIds: uuidArraySchema,
  contactIds: uuidArraySchema,
}).options({ allowUnknown: false });

// ── Session Batch Update ─────────────────────────────────────────

export const sessionBatchUpdateSchema = Joi.object({
  ids: uuidArraySchema,
  expectedDurationS: Joi.number().integer().min(60).max(86400).optional(),
  transportMode: Joi.string().valid('car', 'walk', 'transit', 'bike', 'run').optional(),
}).options({ allowUnknown: false }).min(2);
