/**
 * src/validators/auth.validator.ts
 *
 * Joi schemas for all auth request bodies.
 * Validated in the controller before any DB interaction.
 *
 * Security: `unknown fields rejected` (stripUnknown: false, allowUnknown: false)
 * matching Architecture Mandate §4 — Joi validates as-declared only.
 */

import Joi from 'joi';
import type { RegisterRequest, LoginRequest } from '@saferoam/shared';

// ── Reusable field schemas ─────────────────────────────────────

const emailSchema = Joi.string().email({ tlds: { allow: false } }).max(255).lowercase().trim();

const passwordSchema = Joi.string()
  .min(8)
  .max(72) // bcrypt silently truncates at 72 bytes — enforce the limit
  .pattern(/[A-Z]/, 'uppercase letter')
  .pattern(/[0-9]/, 'number')
  .messages({
    'string.pattern.name': '{{#label}} must contain at least one {{#name}}',
    'string.min': 'Password must be at least 8 characters',
    'string.max': 'Password must not exceed 72 characters',
  });

// ── Register ──────────────────────────────────────────────────

export const registerSchema = Joi.object<RegisterRequest>({
  name: Joi.string().trim().min(2).max(100).required(),
  email: emailSchema.required(),
  phone: Joi.string()
    .pattern(/^\+?[1-9]\d{6,14}$/)
    .optional()
    .messages({ 'string.pattern.base': 'Phone must be a valid E.164 number (e.g. +919876543210)' }),
  password: passwordSchema.required(),
  duressPassword: passwordSchema
    .optional()
    .disallow(Joi.ref('password'))
    .messages({
      'any.invalid': 'Duress password must be different from your main password',
    }),
  termsAccepted: Joi.boolean().valid(true).required()
    .messages({ 'any.only': 'You must accept the Terms and Conditions to register.' }),
  privacyAccepted: Joi.boolean().valid(true).required()
    .messages({ 'any.only': 'You must accept the Privacy Policy to register.' }),
  deviceId: Joi.string().max(64).optional(),
  fcmToken: Joi.string().max(512).optional(),
  platform: Joi.string().valid('android', 'ios', 'web').optional(),
  appVersion: Joi.string().max(32).optional(),
  deviceModel: Joi.string().max(64).optional(),
  osVersion: Joi.string().max(32).optional(),
  locale: Joi.string().pattern(/^[a-z]{2}-[A-Z]{2}$/).optional(),
}).options({ allowUnknown: false });

// ── Login ─────────────────────────────────────────────────────

export const loginSchema = Joi.object<LoginRequest>({
  email: Joi.alternatives().try(
    emailSchema,
    Joi.string().pattern(/^\+?[1-9]\d{6,14}$/).trim()
  ).required(),
  password: Joi.string().max(128).required(), // no pattern checks on login — that's the DB's job
  deviceId: Joi.string()
    .max(64)
    .optional()
    .messages({ 'string.max': '"deviceId" must be ≤ 64 characters' }),
  fcmToken: Joi.string()
    .max(512)
    .optional()
    .messages({ 'string.max': '"fcmToken" must be ≤ 512 characters' }),
  platform: Joi.string()
    .valid('android', 'ios', 'web')
    .optional()
    .messages({ 'any.only': '"platform" must be one of [android, ios, web]' }),
  appVersion: Joi.string()
    .max(32)
    .optional(),
  deviceModel: Joi.string()
    .max(64)
    .optional(),
  osVersion: Joi.string()
    .max(32)
    .optional(),
  locale: Joi.string()
    .pattern(/^[a-z]{2}-[A-Z]{2}$/) // e.g. en‑IN
    .optional()
    .messages({ 'string.pattern.base': '"locale" must be in the form xx-YY' }),
  totpCode: Joi.string().length(6).pattern(/^\d+$/).optional(),
}).options({ allowUnknown: false });

// ── OTP and Password Reset ────────────────────────────────────

const phoneSchema = Joi.string()
  .pattern(/^\+?[1-9]\d{6,14}$/)
  .required()
  .messages({ 'string.pattern.base': 'Phone must be a valid E.164 number (e.g. +919876543210)' });

export const sendOtpSchema = Joi.object({
  phone: phoneSchema,
}).options({ allowUnknown: false });

export const verifyOtpSchema = Joi.object({
  phone: phoneSchema,
  code: Joi.string().length(6).pattern(/^\d+$/).required().messages({
    'string.pattern.base': 'OTP code must contain digits only',
    'string.length': 'OTP code must be exactly 6 digits',
  }),
}).options({ allowUnknown: false });

export const resendOtpSchema = Joi.object({
  phone: phoneSchema,
}).options({ allowUnknown: false });

export const forgotPasswordSchema = Joi.object({
  email: emailSchema.required(),
}).options({ allowUnknown: false });

export const resetPasswordSchema = Joi.object({
  token: Joi.string().required(),
  password: passwordSchema.required(),
}).options({ allowUnknown: false });
