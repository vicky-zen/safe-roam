import crypto from 'node:crypto';
import { Redis, type RedisOptions } from 'ioredis';
import { ServiceUnavailableError } from './errors.js';
import {
  SlidingWindowRateLimiter,
  type RateLimiter,
  type RateLimitResult,
} from './resilience.js';

export type RedisOutageMode = 'local_fallback' | 'fail_open' | 'fail_closed';

export interface RedisScriptExecutor {
  eval(script: string, numkeys: number, ...args: Array<string | number>): Promise<unknown>;
  del(...keys: string[]): Promise<number>;
  ping(): Promise<string>;
  quit(): Promise<string>;
  disconnect(): void;
}

export interface RedisGuardStats {
  readonly mode: RedisOutageMode;
  readonly redisHealthy: boolean;
  readonly redisErrorsTotal: number;
  readonly degradedOperationsTotal: number;
  readonly lastError: string | null;
}

export interface LockoutCheckResult {
  readonly locked: boolean;
  readonly retryAfterSec: number;
  readonly lockedUntilMs: number;
  readonly degraded?: boolean;
}

export interface LockoutFailureResult {
  readonly attemptCount: number;
  readonly locked: boolean;
  readonly lockedUntilMs: number;
  readonly degraded?: boolean;
}

export interface LoginLockoutStore {
  check(key: string): Promise<LockoutCheckResult>;
  recordFailure(
    key: string,
    maxAttempts: number,
    windowMs: number,
    lockoutMs: number
  ): Promise<LockoutFailureResult>;
  clear(key: string): Promise<void>;
  getStats?(): RedisGuardStats;
}

export interface RedisClientFactoryOptions {
  readonly connectionName?: string;
  readonly connectTimeoutMs?: number;
  readonly commandTimeoutMs?: number;
  readonly lazyConnect?: boolean;
  readonly onError?: (err: Error) => void;
}

export function resolveRedisOutageMode(
  raw: string | undefined = process.env.REDIS_OUTAGE_MODE
): RedisOutageMode {
  const normalized = (raw ?? 'local_fallback').trim().toLowerCase();
  if (normalized === 'local_fallback' || normalized === 'fail_open' || normalized === 'fail_closed') {
    return normalized;
  }
  throw new Error(
    `Invalid REDIS_OUTAGE_MODE "${raw}". Expected one of: local_fallback, fail_open, fail_closed.`
  );
}

/**
 * Parses and validates a Redis URL (`redis://` or `rediss://`) and returns an ioredis client
 * tuned to fail fast during outages (`enableOfflineQueue: false`, short timeouts) so API
 * routes and SOS requests never hang behind an unreachable cache.
 */
export function createRedisClient(
  url: string,
  options: RedisClientFactoryOptions = {}
): Redis {
  const trimmed = url.trim();
  if (!trimmed) {
    throw new Error('REDIS_URL cannot be empty.');
  }
  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'redis:' && parsed.protocol !== 'rediss:') {
    throw new Error(`Unsupported REDIS_URL protocol "${parsed.protocol}". Expected redis:// or rediss://.`);
  }

  const parseTimeoutMs = (raw: string | undefined, fallback: number): number => {
    if (!raw || !raw.trim()) return fallback;
    const parsedMs = Number.parseInt(raw.trim(), 10);
    return Number.isFinite(parsedMs) && parsedMs > 0 ? parsedMs : fallback;
  };

  const redisOpts: RedisOptions = {
    connectionName: options.connectionName ?? 'saferoam',
    connectTimeout: options.connectTimeoutMs ?? parseTimeoutMs(process.env.REDIS_CONNECT_TIMEOUT_MS, 1500),
    commandTimeout: options.commandTimeoutMs ?? parseTimeoutMs(process.env.REDIS_COMMAND_TIMEOUT_MS, 750),
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    lazyConnect: options.lazyConnect ?? false,
    retryStrategy: (times: number) => Math.min(2000, 100 * 2 ** Math.min(times, 5)),
    ...(parsed.protocol === 'rediss:' ? { tls: {} } : {}),
  };

  const client = new Redis(trimmed, redisOpts);
  let lastErrorLogAt = 0;
  client.on('error', (err) => {
    const now = Date.now();
    if (now - lastErrorLogAt >= 5000) {
      lastErrorLogAt = now;
      options.onError?.(err);
    }
  });
  return client;
}

export async function closeRedisClient(client: Pick<RedisScriptExecutor, 'quit' | 'disconnect'>): Promise<void> {
  try {
    await Promise.race([
      client.quit(),
      new Promise<never>((_, reject) => {
        const timer = setTimeout(() => reject(new Error('Redis quit timeout')), 1000);
        timer.unref?.();
      }),
    ]);
  } catch {
    client.disconnect();
  }
}

export function hashRedisIdentifier(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey).digest('hex').slice(0, 32);
}

// Atomic Redis sliding-window rate-limit script (Redis 5/6/7 compatible).
// KEYS[1]: sorted-set key
// ARGV[1]: nowMs, ARGV[2]: windowMs, ARGV[3]: limit, ARGV[4]: unique member ID
// Returns: { allowed (0|1), remaining, resetAtMs }
export const SLIDING_WINDOW_RATE_LIMIT_LUA = `
local key = KEYS[1]
local now_ms = tonumber(ARGV[1])
local window_ms = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]

redis.call('ZREMRANGEBYSCORE', key, '-inf', now_ms - window_ms)
local count = redis.call('ZCARD', key)

if count >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local oldest_ms = now_ms
  if #oldest >= 2 then
    oldest_ms = tonumber(oldest[2])
  end
  local reset_at = oldest_ms + window_ms
  local ttl_ms = math.max(1, reset_at - now_ms)
  redis.call('PEXPIRE', key, ttl_ms)
  return {0, 0, reset_at}
end

redis.call('ZADD', key, now_ms, member)
redis.call('PEXPIRE', key, window_ms)
local remaining = math.max(0, limit - (count + 1))
return {1, remaining, now_ms + window_ms}
`.trim();

// Atomic Redis sliding-window login failure & lockout recording script.
// KEYS[1]: failure sorted-set key, KEYS[2]: lockout timestamp key
// ARGV[1]: nowMs, ARGV[2]: windowMs, ARGV[3]: maxAttempts, ARGV[4]: lockoutMs, ARGV[5]: unique member ID
// Returns: { attemptCount, locked (0|1), lockedUntilMs }
export const SLIDING_WINDOW_LOCKOUT_RECORD_LUA = `
local fail_key = KEYS[1]
local lock_key = KEYS[2]
local now_ms = tonumber(ARGV[1])
local window_ms = tonumber(ARGV[2])
local max_attempts = tonumber(ARGV[3])
local lockout_ms = tonumber(ARGV[4])
local member = ARGV[5]

redis.call('ZREMRANGEBYSCORE', fail_key, '-inf', now_ms - window_ms)
redis.call('ZADD', fail_key, now_ms, member)
redis.call('PEXPIRE', fail_key, window_ms)

local count = redis.call('ZCARD', fail_key)
if count >= max_attempts then
  local locked_until = now_ms + lockout_ms
  redis.call('SET', lock_key, tostring(locked_until), 'PX', lockout_ms)
  return {count, 1, locked_until}
end

return {count, 0, 0}
`.trim();

// Atomic Redis lockout check script that cleans stale lock keys automatically.
// KEYS[1]: lockout timestamp key
// ARGV[1]: nowMs
// Returns: { locked (0|1), lockedUntilMs }
export const SLIDING_WINDOW_LOCKOUT_CHECK_LUA = `
local lock_key = KEYS[1]
local now_ms = tonumber(ARGV[1])
local raw = redis.call('GET', lock_key)
if not raw then
  return {0, 0}
end
local locked_until = tonumber(raw)
if locked_until and locked_until > now_ms then
  return {1, locked_until}
end
redis.call('DEL', lock_key)
return {0, 0}
`.trim();

export interface RedisSlidingWindowRateLimiterOptions {
  readonly prefix?: string;
  readonly now?: () => number;
  readonly outageMode?: RedisOutageMode;
  readonly fallbackLimiter?: RateLimiter;
  readonly onDegraded?: (err: unknown, mode: RedisOutageMode) => void;
}

export class RedisSlidingWindowRateLimiter implements RateLimiter {
  private readonly prefix: string;
  private readonly now: () => number;
  private readonly outageMode: RedisOutageMode;
  private readonly fallbackLimiter: RateLimiter;
  private readonly onDegraded?: (err: unknown, mode: RedisOutageMode) => void;

  private redisHealthy = true;
  private redisErrorsTotal = 0;
  private degradedOperationsTotal = 0;
  private lastError: string | null = null;
  private seq = 0;

  constructor(
    private readonly redis: RedisScriptExecutor,
    private readonly limit: number,
    private readonly windowMs: number,
    options: RedisSlidingWindowRateLimiterOptions = {}
  ) {
    this.prefix = options.prefix ?? 'sr:rl:';
    this.now = options.now ?? (() => Date.now());
    this.outageMode = options.outageMode ?? 'local_fallback';
    this.fallbackLimiter =
      options.fallbackLimiter ?? new SlidingWindowRateLimiter(limit, windowMs, this.now);
    this.onDegraded = options.onDegraded;
  }

  public async consume(key: string): Promise<RateLimitResult> {
    const nowMs = this.now();
    const hashed = hashRedisIdentifier(key);
    const redisKey = `${this.prefix}${hashed}`;
    this.seq = (this.seq + 1) % 1_000_000;
    const member = `${nowMs}:${this.seq}:${crypto.randomBytes(4).toString('hex')}`;

    try {
      const raw = (await this.redis.eval(
        SLIDING_WINDOW_RATE_LIMIT_LUA,
        1,
        redisKey,
        nowMs,
        this.windowMs,
        this.limit,
        member
      )) as [number | string, number | string, number | string];

      this.redisHealthy = true;
      this.lastError = null;
      return {
        allowed: Number(raw[0]) === 1,
        remaining: Math.max(0, Number(raw[1])),
        resetAtMs: Number(raw[2]),
        degraded: false,
      };
    } catch (err) {
      this.redisHealthy = false;
      this.redisErrorsTotal += 1;
      this.degradedOperationsTotal += 1;
      this.lastError = err instanceof Error ? err.message : String(err);
      this.onDegraded?.(err, this.outageMode);

      if (this.outageMode === 'fail_closed') {
        throw new ServiceUnavailableError('Rate limiting service temporarily unavailable.');
      }
      if (this.outageMode === 'fail_open') {
        return {
          allowed: true,
          remaining: this.limit,
          resetAtMs: nowMs + this.windowMs,
          degraded: true,
        };
      }
      const fallback = await this.fallbackLimiter.consume(hashed);
      return { ...fallback, degraded: true };
    }
  }

  public getStats(): RedisGuardStats {
    return {
      mode: this.outageMode,
      redisHealthy: this.redisHealthy,
      redisErrorsTotal: this.redisErrorsTotal,
      degradedOperationsTotal: this.degradedOperationsTotal,
      lastError: this.lastError,
    };
  }
}

interface MemoryLockoutEntry {
  failures: number[];
  lockedUntilMs: number;
}

export class MemoryLoginLockoutStore implements LoginLockoutStore {
  private readonly entries = new Map<string, MemoryLockoutEntry>();
  private readonly now: () => number;

  constructor(now: () => number = () => Date.now()) {
    this.now = now;
  }

  public async check(key: string): Promise<LockoutCheckResult> {
    const nowMs = this.now();
    const entry = this.entries.get(key);
    if (!entry) {
      return { locked: false, retryAfterSec: 0, lockedUntilMs: 0 };
    }
    if (entry.lockedUntilMs > nowMs) {
      return {
        locked: true,
        retryAfterSec: Math.max(1, Math.ceil((entry.lockedUntilMs - nowMs) / 1000)),
        lockedUntilMs: entry.lockedUntilMs,
      };
    }
    entry.lockedUntilMs = 0;
    if (entry.failures.length === 0) {
      this.entries.delete(key);
    }
    return { locked: false, retryAfterSec: 0, lockedUntilMs: 0 };
  }

  public async recordFailure(
    key: string,
    maxAttempts: number,
    windowMs: number,
    lockoutMs: number
  ): Promise<LockoutFailureResult> {
    const nowMs = this.now();
    const entry = this.entries.get(key) ?? { failures: [], lockedUntilMs: 0 };
    const cutoff = nowMs - windowMs;
    entry.failures = entry.failures.filter((ts) => ts > cutoff);
    entry.failures.push(nowMs);

    let locked = false;
    if (entry.failures.length >= maxAttempts) {
      entry.lockedUntilMs = nowMs + lockoutMs;
      locked = true;
    }
    this.entries.set(key, entry);

    return {
      attemptCount: entry.failures.length,
      locked,
      lockedUntilMs: locked ? entry.lockedUntilMs : 0,
    };
  }

  public async clear(key: string): Promise<void> {
    this.entries.delete(key);
  }
}

export interface RedisLoginLockoutStoreOptions {
  readonly prefix?: string;
  readonly now?: () => number;
  readonly outageMode?: RedisOutageMode;
  readonly fallbackStore?: LoginLockoutStore;
  readonly onDegraded?: (err: unknown, mode: RedisOutageMode) => void;
}

export class RedisLoginLockoutStore implements LoginLockoutStore {
  private readonly prefix: string;
  private readonly now: () => number;
  private readonly outageMode: RedisOutageMode;
  private readonly fallbackStore: LoginLockoutStore;
  private readonly onDegraded?: (err: unknown, mode: RedisOutageMode) => void;

  private redisHealthy = true;
  private redisErrorsTotal = 0;
  private degradedOperationsTotal = 0;
  private lastError: string | null = null;
  private seq = 0;

  constructor(
    private readonly redis: RedisScriptExecutor,
    options: RedisLoginLockoutStoreOptions = {}
  ) {
    this.prefix = options.prefix ?? 'sr:lockout:';
    this.now = options.now ?? (() => Date.now());
    this.outageMode = options.outageMode ?? 'local_fallback';
    this.fallbackStore = options.fallbackStore ?? new MemoryLoginLockoutStore(this.now);
    this.onDegraded = options.onDegraded;
  }

  private keys(rawKey: string): { hashed: string; failKey: string; lockKey: string } {
    const hashed = hashRedisIdentifier(rawKey);
    return {
      hashed,
      failKey: `${this.prefix}fail:${hashed}`,
      lockKey: `${this.prefix}lock:${hashed}`,
    };
  }

  private recordDegraded(err: unknown): void {
    this.redisHealthy = false;
    this.redisErrorsTotal += 1;
    this.degradedOperationsTotal += 1;
    this.lastError = err instanceof Error ? err.message : String(err);
    this.onDegraded?.(err, this.outageMode);
  }

  public async check(key: string): Promise<LockoutCheckResult> {
    const nowMs = this.now();
    const { hashed, lockKey } = this.keys(key);
    try {
      const raw = (await this.redis.eval(
        SLIDING_WINDOW_LOCKOUT_CHECK_LUA,
        1,
        lockKey,
        nowMs
      )) as [number | string, number | string];

      this.redisHealthy = true;
      this.lastError = null;
      const locked = Number(raw[0]) === 1;
      const lockedUntilMs = locked ? Number(raw[1]) : 0;
      return {
        locked,
        retryAfterSec: locked ? Math.max(1, Math.ceil((lockedUntilMs - nowMs) / 1000)) : 0,
        lockedUntilMs,
        degraded: false,
      };
    } catch (err) {
      this.recordDegraded(err);
      if (this.outageMode === 'fail_closed') {
        throw new ServiceUnavailableError('Authentication lockout service temporarily unavailable.');
      }
      if (this.outageMode === 'fail_open') {
        return { locked: false, retryAfterSec: 0, lockedUntilMs: 0, degraded: true };
      }
      const fallback = await this.fallbackStore.check(hashed);
      return { ...fallback, degraded: true };
    }
  }

  public async recordFailure(
    key: string,
    maxAttempts: number,
    windowMs: number,
    lockoutMs: number
  ): Promise<LockoutFailureResult> {
    const nowMs = this.now();
    const { hashed, failKey, lockKey } = this.keys(key);
    this.seq = (this.seq + 1) % 1_000_000;
    const member = `${nowMs}:${this.seq}:${crypto.randomBytes(4).toString('hex')}`;

    try {
      const raw = (await this.redis.eval(
        SLIDING_WINDOW_LOCKOUT_RECORD_LUA,
        2,
        failKey,
        lockKey,
        nowMs,
        windowMs,
        maxAttempts,
        lockoutMs,
        member
      )) as [number | string, number | string, number | string];

      this.redisHealthy = true;
      this.lastError = null;
      return {
        attemptCount: Number(raw[0]),
        locked: Number(raw[1]) === 1,
        lockedUntilMs: Number(raw[2]),
        degraded: false,
      };
    } catch (err) {
      this.recordDegraded(err);
      if (this.outageMode === 'fail_closed') {
        throw new ServiceUnavailableError('Authentication lockout service temporarily unavailable.');
      }
      if (this.outageMode === 'fail_open') {
        return { attemptCount: 1, locked: false, lockedUntilMs: 0, degraded: true };
      }
      const fallback = await this.fallbackStore.recordFailure(
        hashed,
        maxAttempts,
        windowMs,
        lockoutMs
      );
      return { ...fallback, degraded: true };
    }
  }

  public async clear(key: string): Promise<void> {
    const { hashed, failKey, lockKey } = this.keys(key);
    try {
      await this.redis.del(failKey, lockKey);
      this.redisHealthy = true;
      this.lastError = null;
      await this.fallbackStore.clear(hashed);
    } catch (err) {
      this.recordDegraded(err);
      if (this.outageMode === 'local_fallback') {
        await this.fallbackStore.clear(hashed);
      }
    }
  }

  public getStats(): RedisGuardStats {
    return {
      mode: this.outageMode,
      redisHealthy: this.redisHealthy,
      redisErrorsTotal: this.redisErrorsTotal,
      degradedOperationsTotal: this.degradedOperationsTotal,
      lastError: this.lastError,
    };
  }
}
