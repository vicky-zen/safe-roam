/**
 * src/controllers/health.controller.ts
 *
 * Comprehensive health check endpoints for Kubernetes/load balancer integration.
 *
 * Provides:
 *   - Liveness probe: Is the process alive?
 *   - Readiness probe: Is the service ready to accept traffic?
 *   - Startup probe: Has initialization completed?
 *   - Detailed diagnostics for monitoring
 */

import type { Request, Response, NextFunction } from 'express';
import { getHeapStatistics } from 'node:v8';
import { AppDataSource } from '../config/data-source.js';
import { env } from '../config/env.js';
import { redisConnection, isRedisDisabled } from '../config/redis.js';
import { getConnectedCount } from '../config/socket.js';
import { logger } from '../utils/logger.js';

// In-memory startup tracking
let startupComplete = false;
const startTime = Date.now();

// Signal startup complete
setTimeout(() => { startupComplete = true; }, 500);

// ── Liveness Probe (Kubernetes) ────────────────────────────────

/**
 * GET /api/health/live
 *
 * Kubernetes liveness probe - checks if process is alive.
 * Should return 200 if application is running, regardless of dependencies.
 */
export async function liveness(
  _req: Request,
  res: Response,
  _next: NextFunction
): Promise<void> {
  res.status(200).json({
    status: 'alive',
    uptime: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  });
}

// ── Readiness Probe (Kubernetes) ───────────────────────────────

/**
 * GET /api/health/ready
 *
 * Kubernetes readiness probe - checks if application has completed startup.
 */
export async function readiness(
  _req: Request,
  res: Response,
  _next: NextFunction
): Promise<void> {
  if (!startupComplete) {
    res.status(503).json({
      status: 'starting',
      ready: false,
      startTime: new Date(startTime).toISOString(),
    });
    return;
  }

  // Check critical dependencies
  const dbReady = await checkDbConnection();
  if (!dbReady) {
    res.status(503).json({
      status: 'unhealthy',
      ready: false,
      reason: 'Database not connected',
    });
    return;
  }

  res.status(200).json({
    status: 'ready',
    ready: true,
    startupTime: Date.now() - startTime,
    timestamp: new Date().toISOString(),
  });
}

// ── Main Health Check ──────────────────────────────────────────

/**
 * GET /api/health
 *
 * Detailed health status with dependency checks.
 */
export async function getHealth(_req: Request, res: Response): Promise<void> {
  const [
    dbCheck,
    redisCheck,
    memoryCheck,
  ] = await Promise.all([
    checkDatabase(),
    checkRedis(),
    checkMemory(),
  ]);

  const allHealthy = [dbCheck, redisCheck, memoryCheck].every(
    c => c.status === 'up' || c.status === 'healthy'
  );

  const body = {
    success: dbCheck.status === 'up',
    status: allHealthy ? 'healthy' : 'degraded',
    timestamp: new Date().toISOString(),
    environment: env.NODE_ENV,
    services: {
      database: dbCheck.status === 'up' ? 'connected' : 'unreachable',
      redis: redisCheck.status === 'up' ? 'connected' :
             redisCheck.status === 'unavailable' ? 'disabled' : 'unreachable',
    },
    appVersion: env.APP_VERSION,
    uptime: Math.floor(process.uptime()),
    checks: { db: dbCheck, redis: redisCheck, memory: memoryCheck },
  };

  res.status(allHealthy ? 200 : 503).json(body);
}

// ── Shallow Health (fast monitoring) ──────────────────────────

/**
 * GET /api/health/shallow
 *
 * Minimal health check for frequent polling.
 * No external dependencies checked.
 */
export async function shallowHealth(
  _req: Request,
  res: Response,
  _next: NextFunction
): Promise<void> {
  res.status(200).send('ok');
}

// ── Detailed Diagnostics ───────────────────────────────────────

/**
 * GET /api/health/detailed
 *
 * Full diagnostic information for monitoring dashboards.
 */
export async function detailedHealth(
  _req: Request,
  res: Response,
  _next: NextFunction
): Promise<void> {
  const diagnostics = {
    process: {
      pid: process.pid,
      uptime: process.uptime(),
      memoryUsage: process.memoryUsage(),
      cpuUsage: process.cpuUsage(),
    },
    memory: {
      heapUsedMb: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
      heapTotalMb: Math.round(process.memoryUsage().heapTotal / 1024 / 1024),
      heapLimitMb: Math.round(getHeapStatistics().heap_size_limit / 1024 / 1024),
      rssMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
      heapUsagePercent: Math.round(
        (process.memoryUsage().heapUsed / getHeapStatistics().heap_size_limit) * 100
      ),
    },
    realtime: {
      connectedSockets: getConnectedCount(),
    },
    environment: env.NODE_ENV,
    startTime: new Date(startTime).toISOString(),
  };

  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    diagnostics,
  });
}

// ── Internal Helpers ──────────────────────────────────────────

async function checkDbConnection(): Promise<boolean> {
  try {
    return AppDataSource.isInitialized;
  } catch {
    return false;
  }
}

async function checkDatabase(): Promise<{
  status: string;
  latencyMs?: number;
  poolActive?: number;
  poolIdle?: number;
  error?: string;
}> {
  try {
    if (!AppDataSource.isInitialized) {
      return { status: 'down', error: 'Not initialized' };
    }

    const start = Date.now();
    await AppDataSource.query('SELECT 1');
    const latencyMs = Date.now() - start;

    return {
      status: 'up',
      latencyMs,
    };
  } catch (err) {
    return {
      status: 'down',
      error: err instanceof Error ? err.message : 'Connection failed',
    };
  }
}

async function checkRedis(): Promise<{
  status: string;
  latencyMs?: number;
  error?: string;
}> {
  if (isRedisDisabled || !redisConnection) {
    return { status: 'unavailable' };
  }

  try {
    const start = Date.now();
    await redisConnection.ping();
    const latencyMs = Date.now() - start;

    return { status: 'up', latencyMs };
  } catch (err) {
    return {
      status: 'down',
      error: err instanceof Error ? err.message : 'Connection failed',
    };
  }
}

function checkMemory(): {
  status: string;
  heapUsedMb: number;
  heapTotalMb: number;
  heapLimitMb: number;
  usagePercent: number;
} {
  const used = process.memoryUsage();
  const heapLimit = getHeapStatistics().heap_size_limit;
  const heapUsedMb = Math.round(used.heapUsed / 1024 / 1024);
  const heapTotalMb = Math.round(used.heapTotal / 1024 / 1024);
  const heapLimitMb = Math.round(heapLimit / 1024 / 1024);
  const usagePercent = Math.round((used.heapUsed / heapLimit) * 100);
  const status = usagePercent > 85 ? 'warning' : 'healthy';

  return { status, heapUsedMb, heapTotalMb, heapLimitMb, usagePercent };
}

export function markStartupComplete(): void {
  startupComplete = true;
  logger.info({ startupMs: Date.now() - startTime }, 'Health subsystem startup complete');
}
