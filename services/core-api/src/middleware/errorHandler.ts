/**
 * src/middleware/errorHandler.ts
 *
 * Global Express error handler — must be the LAST middleware registered.
 *
 * Error mapping:
 *   Joi ValidationError  → 422 Unprocessable Entity
 *   JWT errors           → 401 Unauthorized
 *   Postgres violations  → mapped HTTP codes
 *   Explicit HTTP errors → err.status
 *   Anything else        → 500 (stack only in dev)
 *
 * Security: stack traces are NEVER sent to clients in production.
 */

import type { Request, Response, NextFunction, ErrorRequestHandler } from 'express';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

interface JoiValidationDetail {
  path: Array<string | number>;
  message: string;
}

interface JoiLikeError extends Error {
  isJoi?: boolean;
  details?: JoiValidationDetail[];
}

interface HttpError extends Error {
  status?: number;
}

interface PostgresError extends Error {
  code?: string;
}

interface PgErrorMapping {
  status: number;
  message: string;
}

const PG_CODE_MAP: Readonly<Record<string, PgErrorMapping>> = {
  '23505': { status: 409, message: 'A record with that value already exists.' },
  '23503': { status: 409, message: 'Referenced record does not exist.' },
  '23502': { status: 422, message: 'A required field is missing.' },
  '22P02': { status: 400, message: 'Invalid data format.' },
};

// Express requires the 4-argument signature for error handlers
// even if `next` is unused — the unused param is intentional.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const errorHandler: ErrorRequestHandler = (
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void => {
  // ── Joi validation error ────────────────────────────────────
  const joiErr = err as JoiLikeError;
  if (joiErr.isJoi === true || joiErr.name === 'ValidationError') {
    const errors: Record<string, string[]> = {};
    if (joiErr.details) {
      for (const d of joiErr.details) {
        const field = d.path.join('.');
        if (!errors[field]) {
          errors[field] = [];
        }
        errors[field].push(d.message);
      }
    }

    res.status(422).json({
      success: false,
      status: 422,
      message: 'Validation failed',
      errors: Object.keys(errors).length > 0 ? errors : null,
    });
    return;
  }

  // ── JWT errors ──────────────────────────────────────────────
  if (
    joiErr.name === 'JsonWebTokenError' ||
    joiErr.name === 'TokenExpiredError'
  ) {
    res.status(401).json({
      success: false,
      status: 401,
      message: joiErr.name === 'TokenExpiredError' ? 'Token expired.' : 'Invalid token.',
      errors: null,
    });
    return;
  }

  // ── PostgreSQL errors ───────────────────────────────────────
  const pgErr = err as PostgresError;
  if (pgErr.code !== undefined && pgErr.code in PG_CODE_MAP) {
    const mapping = PG_CODE_MAP[pgErr.code] as PgErrorMapping;
    res.status(mapping.status).json({ 
      success: false, 
      status: mapping.status,
      message: mapping.message,
      errors: null,
    });
    return;
  }

  // ── Explicit HTTP errors ────────────────────────────────────
  const httpErr = err as HttpError;
  if (httpErr.status !== undefined && httpErr.status < 500) {
    res.status(httpErr.status).json({
      success: false,
      status: httpErr.status,
      message: httpErr.message || 'Bad request.',
      errors: null,
    });
    return;
  }

  // ── Catch-all 500 ───────────────────────────────────────────
  logger.error(err, 'Unhandled exception');
  res.status(500).json({
    success: false,
    status: 500,
    message: 'An internal server error occurred.',
    errors: null,
    ...(env.isDev && { stack: httpErr.stack }),
  });
};
