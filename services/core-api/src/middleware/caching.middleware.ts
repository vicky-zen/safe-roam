/**
 * src/middleware/caching.middleware.ts
 *
 * Redis-powered response caching middleware.
 * Reduces database load for frequently accessed, rarely changing data.
 *
 * Cache strategy:
 *   - Short TTL (5min): user profiles, session counts, zone data
 *   - Medium TTL (15min): historical analytics, aggregated stats
 *   - Long TTL (1hr): system settings, feature flags
 */

import type { Request, Response, NextFunction } from 'express';
import { redisConnection, isRedisDisabled } from '../config/redis.js';
import crypto from 'crypto';
import { logger } from '../utils/logger.js';

export interface CacheOptions {
  ttlSeconds: number;
  keyPrefix: string;
  varyBy?: string[]; // Query params that affect cache key
}

const DEFAULT_TTL = 300; // 5 minutes

/**
 * Generate a stable cache key from request details
 */
function buildCacheKey(req: Request, prefix: string, varyBy?: string[]): string {
  const parts = [prefix, req.path];

  if (varyBy && varyBy.length > 0) {
    const queryParts: string[] = [];
    for (const key of varyBy) {
      const value = req.query[key];
      if (value !== undefined) {
        queryParts.push(`${key}=${value}`);
      }
    }
    if (queryParts.length > 0) {
      parts.push(`?${queryParts.join('&')}`);
    }
  }

  return parts.join('');
}

/**
 * Invalidate cache keys matching a pattern
 */
export async function invalidateCache(pattern: string): Promise<void> {
  if (isRedisDisabled || !redisConnection) return;

  try {
    const keys = await redisConnection.keys(pattern);
    if (keys.length > 0) {
      await redisConnection.del(...keys);
    }
  } catch (err) {
    // Log but don't fail the request
    logger.error(err, 'Cache invalidation failed');
  }
}

/**
 * Cache middleware factory - caches successful GET responses
 */
export function cacheMiddleware(options: Partial<CacheOptions> = {}) {
  const { ttlSeconds = DEFAULT_TTL, keyPrefix, varyBy } = options;

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    // Only cache GET requests
    if (req.method !== 'GET') {
      next();
      return;
    }

    // Skip if Redis is disabled
    if (isRedisDisabled || !redisConnection) {
      next();
      return;
    }

    const cacheKey = buildCacheKey(req, keyPrefix || `api:${req.path}`, varyBy);

    try {
      const connection = redisConnection;
      if (!connection) { next(); return; }
      const cached = await connection.get(cacheKey);

      if (cached) {
        // Return cached response with cache hit header
        res.setHeader('X-Cache', 'HIT');
        res.setHeader('Cache-Control', `private, max-age=${ttlSeconds}`);
        res.json(JSON.parse(cached));
        return;
      }

      // Capture the original json method
      const originalJson = res.json.bind(res);

      // Override json to also cache the response
      res.json = ((body: unknown) => {
        // Only cache successful responses
        if (res.statusCode >= 200 && res.statusCode < 300) {
          connection.setex(cacheKey, ttlSeconds, JSON.stringify(body)).catch(() => {
            // Async cache write, don't block response
          });
        }
        return originalJson(body);
      }) as typeof res.json;

      res.setHeader('X-Cache', 'MISS');
      next();
    } catch (err) {
      // Cache miss or error - proceed without cache
      next();
    }
  };
}

/**
 * User-specific cache middleware
 */
export function userCacheMiddleware(ttlSeconds = DEFAULT_TTL) {
  return cacheMiddleware({
    ttlSeconds,
    keyPrefix: 'api:user',
    varyBy: ['page', 'limit', 'status'],
  });
}

/**
 * Public data cache middleware (shared across users)
 */
export function publicCacheMiddleware(ttlSeconds = 900) {
  return cacheMiddleware({
    ttlSeconds,
    keyPrefix: 'api:public',
    varyBy: ['page', 'limit'],
  });
}

/**
 * Smart cache key for user-specific resources
 */
export function userResourceCacheKey(userId: string, resource: string, ...args: string[]): string {
  const parts = ['api:user', userId, resource, ...args];
  return parts.join(':');
}
