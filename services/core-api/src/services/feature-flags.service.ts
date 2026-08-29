import { createHash } from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { AppDataSource } from '../config/data-source.js';
import { FeatureFlag } from '../entities/FeatureFlag.js';
import { redisConnection } from '../config/redis.js';
import { logger } from '../utils/logger.js';

export interface FeatureFlagConfig {
  name: string;
  enabled: boolean;
  defaultValue: boolean;
  target: { type: 'all' | 'user_id' | 'percentage'; value?: string | string[] | number };
  metadata?: { description?: string; countries?: string[] };
}

const TTL_SECONDS = 60;
function rolloutBucket(key: string, userId: string): number {
  return Number.parseInt(createHash('sha256').update(`${key}:${userId}`).digest('hex').slice(0, 8), 16) % 100;
}
function evaluate(flag: FeatureFlag, userId?: string, country?: string): boolean {
  if (!flag.isEnabled) return false;
  if (userId && flag.targetedUserIds?.includes(userId)) return true;
  if (country && flag.targetedCountries?.length && !flag.targetedCountries.includes(country)) return false;
  if (flag.percentageRollout >= 100) return true;
  return !!userId && flag.percentageRollout > 0 && rolloutBucket(flag.key, userId) < flag.percentageRollout;
}
export async function isFeatureEnabled(flagName: string, userId?: string, country?: string): Promise<boolean> {
  const cacheKey = `flag:${flagName}:${userId ?? 'anonymous'}:${country ?? 'unknown'}`;
  const cached = await redisConnection?.get(cacheKey).catch(() => null);
  if (cached !== null && cached !== undefined) return cached === 'true';
  const flag = await AppDataSource.getRepository(FeatureFlag).findOne({ where: { key: flagName } });
  const enabled = flag ? evaluate(flag, userId, country) : false;
  await redisConnection?.setex(cacheKey, TTL_SECONDS, String(enabled)).catch(() => undefined);
  return enabled;
}
async function invalidate(key: string): Promise<void> {
  const keys = await redisConnection?.keys(`flag:${key}:*`).catch(() => []) ?? [];
  if (keys.length) await redisConnection?.del(...keys);
}
export async function enableFlag(key: string, modifiedBy: string): Promise<void> {
  await AppDataSource.getRepository(FeatureFlag).update({ key }, { isEnabled: true });
  await invalidate(key); logger.info({ key, modifiedBy }, 'Feature flag enabled');
}
export async function disableFlag(key: string, modifiedBy: string): Promise<void> {
  await AppDataSource.getRepository(FeatureFlag).update({ key }, { isEnabled: false });
  await invalidate(key); logger.info({ key, modifiedBy }, 'Feature flag disabled');
}
export async function updateFlagConfig(key: string, config: Partial<FeatureFlagConfig>, modifiedBy: string): Promise<void> {
  const update: Partial<Pick<FeatureFlag, 'isEnabled' | 'percentageRollout' | 'targetedUserIds' | 'targetedCountries' | 'description'>> = {};
  if (config.enabled !== undefined) update.isEnabled = config.enabled;
  if (config.target?.type === 'percentage' && typeof config.target.value === 'number') update.percentageRollout = Math.max(0, Math.min(100, config.target.value));
  if (config.target?.type === 'user_id') update.targetedUserIds = Array.isArray(config.target.value) ? config.target.value.map(String) : config.target.value ? [String(config.target.value)] : [];
  if (config.metadata?.countries) update.targetedCountries = config.metadata.countries;
  if (config.metadata?.description !== undefined) update.description = config.metadata.description;
  await AppDataSource.getRepository(FeatureFlag).update({ key }, update);
  await invalidate(key); logger.info({ key, modifiedBy }, 'Feature flag updated');
}
export async function createFlag(config: FeatureFlagConfig): Promise<FeatureFlag> {
  const value = config.target.value;
  const repo = AppDataSource.getRepository(FeatureFlag);
  return repo.save(repo.create({
    key: config.name, description: config.metadata?.description ?? null, isEnabled: config.enabled,
    percentageRollout: config.target.type === 'percentage' && typeof value === 'number' ? value : config.defaultValue ? 100 : 0,
    targetedUserIds: config.target.type === 'user_id' ? (Array.isArray(value) ? value : value ? [String(value)] : []) : null,
    targetedCountries: config.metadata?.countries ?? null,
  }));
}
export function listFlags(): Promise<FeatureFlag[]> { return AppDataSource.getRepository(FeatureFlag).find({ order: { key: 'ASC' } }); }
export function getFlag(key: string): Promise<FeatureFlag | null> { return AppDataSource.getRepository(FeatureFlag).findOne({ where: { key } }); }
export async function trackFlagEvaluation(key: string, _userId: string | undefined, enabled: boolean): Promise<void> {
  const date = new Date().toISOString().slice(0, 10);
  await redisConnection?.hincrby(`flag:analytics:${key}:${date}`, enabled ? 'enabled' : 'disabled', 1).catch(() => undefined);
}
export async function getFlagAnalytics(key: string, days = 7): Promise<Array<{ date: string; enabled: number; disabled: number }>> {
  if (!redisConnection) return [];
  const rows: Array<{ date: string; enabled: number; disabled: number }> = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = new Date(Date.now() - offset * 86_400_000).toISOString().slice(0, 10);
    const values = await redisConnection.hgetall(`flag:analytics:${key}:${date}`);
    rows.push({ date, enabled: Number(values['enabled'] ?? 0), disabled: Number(values['disabled'] ?? 0) });
  }
  return rows;
}
export function featureFlagsMiddleware() {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const identity = (req as Request & { user?: { id?: string; country?: string } }).user;
    (req as Request & { featureFlags?: unknown }).featureFlags = {
      isEnabled: (key: string) => isFeatureEnabled(key, identity?.id, identity?.country),
      track: (key: string, enabled: boolean) => trackFlagEvaluation(key, identity?.id, enabled),
    };
    next();
  };
}
