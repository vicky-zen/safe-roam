/**
 * src/services/feature-flags.service.ts
 *
 * Feature flag system for gradual rollouts and A/B testing.
 *
 * Features:
 *   - Boolean flags with user/group targeting
 *   - Percentage-based rollouts
 *   - Time-based activation/deactivation
 *   - Override capability for testing
 *   - Analytics tracking
 */

import { AppDataSource } from '../config/data-source.js';
import { FeatureFlag } from '../entities/FeatureFlag.js';
import { redisConnection, isRedisDisabled } from '../config/redis.js';
import { logger } from '../utils/logger.js';

export interface FlagTarget {
  type: 'all' | 'user_id' | 'user_role' | 'percentage' | 'date_range';
  value?: string | string[] | number;
  startDate?: Date;
  endDate?: Date;
}

export interface FlagMetadata {
  description?: string;
  owner?: string;
  ticket?: string;
  rollbackProcedure?: string;
}

export interface FeatureFlagConfig {
  name: string;
  enabled: boolean;
  defaultValue: boolean;
  target: FlagTarget;
  metadata?: FlagMetadata;
}

/**
 * Cache TTL for feature flags
 */
const FLAG_CACHE_TTL = 60; // 1 minute

/**
 * Get feature flag value for a user
 */
export async function isFeatureEnabled(
  flagName: string,
  userId?: string,
  userRole?: string
): Promise<boolean> {
  // Check cache first
  if (!isRedisDisabled && redisConnection) {
    try {
      const cacheKey = `flag:${flagName}:${userId ?? 'anonymous'}`;
      const cached = await redisConnection.get(cacheKey);

      if (cached !== null) {
        return cached === 'true';
      }
    } catch {
      // Cache miss or error, continue to DB
    }
  }

  // Fetch from database
  const flag = await AppDataSource.getRepository(FeatureFlag).findOne({
    where: { name: flagName },
  });

  if (!flag || !flag.isActive) {
    return false;
  }

  // Evaluate targeting rules
  const enabled = evaluateFlag(flag, userId, userRole);

  // Cache result
  if (!isRedisDisabled && redisConnection) {
    try {
      const cacheKey = `flag:${flagName}:${userId ?? 'anonymous'}`;
      await redisConnection.setex(cacheKey, FLAG_CACHE_TTL, enabled.toString());
    } catch {
      // Non-blocking
    }
  }

  return enabled;
}

/**
 * Evaluate flag targeting rules
 */
function evaluateFlag(
  flag: FeatureFlag,
  userId?: string,
  userRole?: string
): boolean {
  if (!flag.isActive) return false;

  // Check if flag has expired
  if (flag.expiresAt && new Date(flag.expiresAt) < new Date()) {
    return false;
  }

  // Check if flag hasn't activated yet
  if (flag.startsAt && new Date(flag.startsAt) > new Date()) {
    return false;
  }

  // Parse targeting config from JSON metadata
  let target: FlagTarget;
  try {
    target = flag.targetingConfig ? JSON.parse(flag.targetingConfig as string) : { type: 'all' };
  } catch {
    target = { type: 'all' };
  }

  switch (target.type) {
    case 'all':
      return flag.defaultValue;

    case 'user_id':
      if (!userId || !target.value) return flag.defaultValue;
      const allowedUsers = Array.isArray(target.value) ? target.value : [target.value];
      return allowedUsers.includes(userId);

    case 'user_role':
      if (!userRole || !target.value) return flag.defaultValue;
      const allowedRoles = Array.isArray(target.value) ? target.value : [target.value];
      return allowedRoles.includes(userRole);

    case 'percentage':
      // Deterministic rollout based on userId hash
      if (!userId) return flag.defaultValue;
      const hash = hashUserId(userId, flagName);
      const percentageValue = typeof target.value === 'number' ? target.value : 50;
      return (hash % 100) < percentageValue;

    case 'date_range':
      const now = new Date();
      if (target.startDate && now < new Date(target.startDate)) return false;
      if (target.endDate && now > new Date(target.endDate)) return false;
      return flag.defaultValue;

    default:
      return flag.defaultValue;
  }
}

/**
 * Consistent hash for percentage rollouts
 */
function hashUserId(userId: string, flagName: string): number {
  const crypto = require('crypto');
  const hash = crypto.createHash('md5')
    .update(`${flagName}:${userId}`)
    .digest('hex');
  return parseInt(hash.substring(0, 8), 16);
}

// ── Admin Functions ─────────────────────────────────────────────

/**
 * Enable a feature flag
 */
export async function enableFlag(
  flagName: string,
  modifiedBy: string
): Promise<void> {
  await AppDataSource.getRepository(FeatureFlag).update(
    { name: flagName },
    { isActive: true, updatedAt: new Date() }
  );
  await invalidateFlagCache(flagName);
  logger.info(`[feature-flags] Flag '${flagName}' enabled by ${modifiedBy}`);
}

/**
 * Disable a feature flag
 */
export async function disableFlag(
  flagName: string,
  modifiedBy: string
): Promise<void> {
  await AppDataSource.getRepository(FeatureFlag).update(
    { name: flagName },
    { isActive: false, updatedAt: new Date() }
  );
  await invalidateFlagCache(flagName);
  logger.info(`[feature-flags] Flag '${flagName}' disabled by ${modifiedBy}`);
}

/**
 * Update flag targeting configuration
 */
export async function updateFlagConfig(
  flagName: string,
  config: Partial<FeatureFlagConfig>,
  modifiedBy: string
): Promise<void> {
  const repo = AppDataSource.getRepository(FeatureFlag);

  const updateData: Partial<FeatureFlag> = {
    updatedAt: new Date(),
  };

  if (config.enabled !== undefined) {
    updateData.isActive = config.enabled;
  }
  if (config.defaultValue !== undefined) {
    updateData.defaultValue = config.defaultValue;
  }
  if (config.target) {
    updateData.targetingConfig = JSON.stringify(config.target) as any;
  }
  if (config.metadata) {
    updateData.metadata = JSON.stringify(config.metadata) as any;
  }

  await repo.update({ name: flagName }, updateData as any);
  await invalidateFlagCache(flagName);

  logger.info(`[feature-flags] Flag '${flagName}' updated by ${modifiedBy}`, config);
}

/**
 * Create a new feature flag
 */
export async function createFlag(
  config: FeatureFlagConfig
): Promise<FeatureFlag> {
  const repo = AppDataSource.getRepository(FeatureFlag);

  const flag = repo.create({
    name: config.name,
    isActive: config.enabled,
    defaultValue: config.defaultValue,
    targetingConfig: JSON.stringify(config.target),
    metadata: config.metadata ? JSON.stringify(config.metadata) : null,
    expiresAt: config.target.endDate,
    startsAt: config.target.startDate,
  });

  const saved = await repo.save(flag);
  logger.info(`[feature-flags] Flag '${config.name}' created`);
  return saved;
}

/**
 * List all feature flags
 */
export async function listFlags(): Promise<FeatureFlag[]> {
  return AppDataSource.getRepository(FeatureFlag).find({
    order: { name: 'ASC' },
  });
}

/**
 * Get flag by name
 */
export async function getFlag(flagName: string): Promise<FeatureFlag | null> {
  return AppDataSource.getRepository(FeatureFlag).findOne({
    where: { name: flagName },
  });
}

/**
 * Track flag evaluation (for analytics)
 */
export async function trackFlagEvaluation(
  flagName: string,
  userId: string | undefined,
  enabled: boolean
): Promise<void> {
  if (isRedisDisabled || !redisConnection) return;

  try {
    const date = new Date().toISOString().split('T')[0];
    const key = `flag:analytics:${flagName}:${date}`;

    await redisConnection.hincrby(key, enabled ? 'enabled' : 'disabled', 1);
    await redisConnection.expire(key, 90 * 24 * 60 * 60); // 90 day retention
  } catch {
    // Non-blocking
  }
}

/**
 * Get flag analytics
 */
export async function getFlagAnalytics(
  flagName: string,
  days: number = 7
): Promise<{ date: string; enabled: number; disabled: number }[]> {
  if (isRedisDisabled || !redisConnection) return [];

  try {
    const results: { date: string; enabled: number; disabled: number }[] = [];
    const now = new Date();

    for (let i = 0; i < days; i++) {
      const date = new Date(now.getTime() - i * 24 * 60 * 60 * 1000)
        .toISOString().split('T')[0];
      const key = `flag:analytics:${flagName}:${date}`;

      const data = await redisConnection.hgetall(key);
      results.push({
        date,
        enabled: parseInt(data.enabled || '0', 10),
        disabled: parseInt(data.disabled || '0', 10),
      });
    }

    return results.reverse();
  } catch {
    return [];
  }
}

/**
 * Invalidate flag cache
 */
async function invalidateFlagCache(flagName: string): Promise<void> {
  if (isRedisDisabled || !redisConnection) return;

  try {
    // Delete all cache variants for this flag
    const keys = await redisConnection.keys(`flag:${flagName}:*`);
    if (keys.length > 0) {
      await redisConnection.del(...keys);
    }
  } catch {
    // Non-blocking
  }
}

// ── Express Middleware ──────────────────────────────────────────

import type { Request, Response, NextFunction } from 'express';

/**
 * Express middleware to inject feature flags into request
 * Makes flags available as req.featureFlags.isEnabled('flag-name')
 */
export function featureFlagsMiddleware() {
  return async (req: Request, res: Response, next: NextFunction) => {
    const userId = (req as any).user?.id;
    const userRole = (req as any).user?.role;

    (req as any).featureFlags = {
      isEnabled: (flagName: string) => isFeatureEnabled(flagName, userId, userRole),
      track: (flagName: string, enabled: boolean) =>
        trackFlagEvaluation(flagName, userId, enabled),
    };

    next();
  };
}