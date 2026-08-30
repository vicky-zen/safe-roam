/**
 * src/server.ts
 *
 * SafeRoam API Gateway — server entry point.
 *
 * Boot sequence:
 *   1. Load .env (dotenv — dev only; production uses platform env vars)
 *   2. Validate environment variables (fail-fast)
 *   3. Initialize TypeORM DataSource (no traffic without DB)
 *   4. Create and configure Express app
 *   5. Bind HTTP server to PORT
 *   6. Register graceful SIGTERM / SIGINT shutdown handlers
 *
 * TypeORM synchronize:true in development auto-creates tables.
 * In production, run: pnpm typeorm migration:run
 */

// Step 1: .env must be loaded BEFORE any import reads process.env
import 'dotenv/config';
// TypeORM requires reflect-metadata to be imported at the process root
import 'reflect-metadata';
import { initTracing } from './utils/tracing.js';
initTracing();

import http from 'http';
import { env } from './config/env.js';
import { AppDataSource } from './config/data-source.js';
import { createApp } from './app.js';
import { redisConnection } from './config/redis.js';
import { initSocket } from './config/socket.js';
import { logger } from './utils/logger.js';

async function start(): Promise<void> {
  // ── Step 3: Initialize TypeORM DataSource ─────────────────────
  logger.info('Connecting to PostgreSQL');
  await AppDataSource.initialize();
  logger.info('PostgreSQL data source initialized');
  
  if (env.isDev) {
    logger.warn('Development schema synchronization is enabled');
  }

  // ── Step 4 & 5: Express app + HTTP server ─────────────────────
  const app    = createApp();
  const server = http.createServer(app);
  initSocket(server);

  await new Promise<void>((resolve) => {
    server.listen(env.PORT, () => {
      logger.info({ environment: env.NODE_ENV, port: env.PORT, apiVersion: 'v1' }, 'SafeRoam API is ready');
      resolve();
    });
  });

  // ── Step 6: Graceful shutdown ──────────────────────────────────
  async function shutdown(signal: NodeJS.Signals): Promise<void> {
    logger.info({ signal }, 'Graceful shutdown started');
    
    if (redisConnection) {
      await redisConnection.quit();
    }

    server.close(async () => {
      if (AppDataSource.isInitialized) {
        await AppDataSource.destroy();
        logger.info('PostgreSQL data source closed');
      }
      logger.info('SafeRoam API shutdown complete');
      process.exit(0);
    });
    setTimeout(() => {
      logger.fatal('Forced shutdown after timeout');
      process.exit(1);
    }, 10_000).unref();
  }

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT',  () => void shutdown('SIGINT'));

  process.on('unhandledRejection', (reason: unknown) => {
    logger.error({ reason }, 'Unhandled promise rejection');
  });
}

start().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  logger.fatal({ error: message }, 'SafeRoam API failed to start');
  process.exit(1);
});
