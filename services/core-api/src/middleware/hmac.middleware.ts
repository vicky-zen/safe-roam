/**
 * src/middleware/hmac.middleware.ts
 *
 * HMAC-SHA256 request authentication for internal machine-to-machine routes.
 *
 * Used exclusively by: POST /internal/anomaly
 * Called by: Java Anomaly Engine (Spring Boot service)
 *
 * Protocol:
 *   The Java service must include two headers with every request:
 *
 *     x-internal-timestamp  — Unix epoch seconds (string)
 *     x-internal-signature  — HMAC-SHA256 hex digest
 *
 *   Signature computation (Java side):
 *     message = `${timestamp}\n${method}\n${path}\n${rawBody}`
 *     signature = HMAC-SHA256(message, INTERNAL_HMAC_SECRET)
 *
 *   Verification (Node.js side):
 *     1. Reject if timestamp is more than CLOCK_SKEW_S seconds old
 *        (prevents replay attacks).
 *     2. Recompute the expected signature using the shared secret.
 *     3. Compare with timingSafeEqual — prevents timing side-channels
 *        on the HMAC comparison itself.
 *
 * Clock skew tolerance: 30 seconds (both directions).
 *
 * IMPORTANT: INTERNAL_HMAC_SECRET must be at least 32 characters,
 * stored in the .env file, and NEVER committed to version control.
 */

import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { env } from '../config/env.js';
import { redisConnection } from '../config/redis.js';

const CLOCK_SKEW_S   = 30;  // maximum allowed age of a request in seconds
const HEADER_TS      = 'x-internal-timestamp';
const HEADER_SIG     = 'x-internal-signature';
const localReplayCache = new Map<string, number>();

function httpError(status: number, message: string): Error & { status: number } {
  return Object.assign(new Error(message), { status });
}

export async function hmacMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const secret = env.INTERNAL_HMAC_SECRET;
    if (!secret) {
      // Misconfiguration — fail loudly in dev, silently accept nothing in prod
      next(httpError(500, 'INTERNAL_HMAC_SECRET is not configured.'));
      return;
    }

    // ── Extract headers ─────────────────────────────────────────
    const tsHeader  = req.headers[HEADER_TS];
    const sigHeader = req.headers[HEADER_SIG];

    if (typeof tsHeader !== 'string' || typeof sigHeader !== 'string') {
      next(httpError(401, `Missing required headers: ${HEADER_TS}, ${HEADER_SIG}`));
      return;
    }

    // ── Clock skew check ────────────────────────────────────────
    const ts  = parseInt(tsHeader, 10);
    const now = Math.floor(Date.now() / 1_000);

    if (isNaN(ts) || Math.abs(now - ts) > CLOCK_SKEW_S) {
      next(httpError(401, `Request timestamp is outside the ±${CLOCK_SKEW_S}s window. Possible replay attack.`));
      return;
    }

    // ── Recompute expected signature ────────────────────────────
    //
    const rawBody = (req as Request & { rawBody?: Buffer }).rawBody?.toString('utf8') ?? '';
    const path = req.originalUrl.split('?')[0] ?? req.path;
    const message = `${tsHeader}\n${req.method.toUpperCase()}\n${path}\n${rawBody}`;

    const expected = crypto
      .createHmac('sha256', secret)
      .update(message)
      .digest('hex');

    // ── Constant-time comparison ────────────────────────────────
    // timingSafeEqual requires equal-length Buffers.
    const expectedBuf = Buffer.from(expected, 'hex');
    const receivedBuf = Buffer.from(sigHeader, 'hex');

    if (
      expectedBuf.length !== receivedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, receivedBuf)
    ) {
      next(httpError(401, 'HMAC signature verification failed.'));
      return;
    }

    const replayKey = `hmac:replay:${tsHeader}:${sigHeader}`;
    if (redisConnection) {
      const accepted = await redisConnection.set(replayKey, '1', 'EX', CLOCK_SKEW_S * 2, 'NX');
      if (accepted !== 'OK') {
        next(httpError(401, 'Replayed HMAC signature.'));
        return;
      }
    } else {
      const expiresAt = localReplayCache.get(replayKey);
      if (expiresAt && expiresAt > Date.now()) {
        next(httpError(401, 'Replayed HMAC signature.'));
        return;
      }
      localReplayCache.set(replayKey, Date.now() + CLOCK_SKEW_S * 2_000);
      for (const [key, expiry] of localReplayCache) {
        if (expiry <= Date.now()) localReplayCache.delete(key);
      }
    }

    next();
  } catch (err) {
    next(err);
  }
}
