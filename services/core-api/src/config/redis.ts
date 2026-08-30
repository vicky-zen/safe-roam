import Redis, { type RedisOptions } from 'ioredis';
import { logger } from '../utils/logger.js';
import { env } from './env.js';

const REDIS_HOST = process.env['REDIS_HOST'] || '127.0.0.1';
const REDIS_PORT = parseInt(process.env['REDIS_PORT'] || '6379', 10);
const REDIS_PASSWORD = process.env['REDIS_PASSWORD'] || undefined;

export const redisConfig: RedisOptions = {
  host: REDIS_HOST,
  port: REDIS_PORT,
  password: REDIS_PASSWORD,
  maxRetriesPerRequest: null, // REQUIRED by BullMQ
};

// Auto-detect and support dev environments where Redis is not running
export const isRedisDisabled =
  (env.NODE_ENV !== 'production' && process.env['DISABLE_REDIS'] === 'true') ||
  (process.env['NODE_ENV'] === 'development' && !process.env['REDIS_HOST']);

export function createRedisConnection(): Redis | null {
  if (isRedisDisabled) {
    logger.warn('[redis] Redis connection is BYPASSED in development mode.');
    return null;
  }

  const connection = env.REDIS_URL
    ? new Redis(env.REDIS_URL, { maxRetriesPerRequest: null })
    : new Redis(redisConfig);

  connection.on('connect', () => {
    logger.info(`[redis] Connected to Redis at ${REDIS_HOST}:${REDIS_PORT}`);
  });

  connection.on('error', (err) => {
    logger.error(err, '[redis] Redis connection error');
  });

  return connection;
}

// Shared connection instance
export const redisConnection = createRedisConnection();
