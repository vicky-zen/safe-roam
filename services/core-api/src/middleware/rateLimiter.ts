/**
 * src/middleware/rateLimiter.ts
 *
 * Three-tier express-rate-limit configuration:
 *
 *   defaultLimiter  — global /api/* (100 req / 15 min, env-configurable)
 *   authLimiter     — /api/auth/*  (20 req / 15 min — brute-force protection)
 *   strictLimiter   — /api/auth/login specifically (5 req / 15 min)
 *
 * Architecture §4.2: rate-limiting is a second layer of protection
 * against credential stuffing alongside httpOnly JWT cookies.
 */

import rateLimit, { type RateLimitRequestHandler } from 'express-rate-limit';
import type { Request, Response } from 'express';
import { env } from '../config/env.js';

function rateLimitHandler(_req: Request, res: Response): void {
  const retryAfter = Number(res.getHeader('Retry-After') ?? 60);
  res.status(429).json({
    success: false,
    error: 'Too many requests. Please try again later.',
    retryAfter: Math.ceil(retryAfter),
  });
}

/** 100 requests / 15 min — configurable via env */
export const defaultLimiter: RateLimitRequestHandler = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_MAX,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: rateLimitHandler,
});

/** 20 requests / 15 min — applied to the entire /api/auth router */
export const authLimiter: RateLimitRequestHandler = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: rateLimitHandler,
});

/** 5 requests / 15 min — applied to /api/auth/login specifically */
export const strictLimiter: RateLimitRequestHandler = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: rateLimitHandler,
});

/** 30 requests / 15 min — applied to public tracking endpoints */
export const trackLimiter: RateLimitRequestHandler = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: rateLimitHandler,
});

