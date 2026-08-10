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
import { schedulePeriodicJobs } from './jobs/queues.js';
import { emailWorker, notificationWorker, reportWorker, cleanupWorker } from './jobs/workers.js';
import { redisConnection } from './config/redis.js';
import { initSocket } from './config/socket.js';

async function start(): Promise<void> {
  // ── Step 3: Initialize TypeORM DataSource ─────────────────────
  console.log('[db] Connecting to PostgreSQL via TypeORM...');
  await AppDataSource.initialize();
  console.log('[db] ✅  DataSource initialized');
  
  if (env.isDev) {
    console.log('[db]    synchronize:true — tables synced from entities');
  }

  // Start background periodic jobs via BullMQ
  await schedulePeriodicJobs();

  // ── Step 4 & 5: Express app + HTTP server ─────────────────────
  const app    = createApp();
  const server = http.createServer(app);
  initSocket(server);

  await new Promise<void>((resolve) => {
    server.listen(env.PORT, () => {
      console.log('\n[server] ✅  SafeRoam API is running');
      console.log(`[server]    Environment : ${env.NODE_ENV}`);
      console.log(`[server]    Base URL    : http://localhost:${env.PORT}/api`);
      console.log(`[server]    Health      : http://localhost:${env.PORT}/api/health\n`);
      resolve();
    });
  });

  // ── Step 6: Graceful shutdown ──────────────────────────────────
  async function shutdown(signal: NodeJS.Signals): Promise<void> {
    console.log(`\n[server] ${signal} received — shutting down gracefully...`);
    
    // Stop background periodic workers
    await Promise.all([
      emailWorker.close(),
      notificationWorker.close(),
      reportWorker.close(),
      cleanupWorker.close(),
    ]);
    if (redisConnection) {
      await redisConnection.quit();
    }

    server.close(async () => {
      if (AppDataSource.isInitialized) {
        await AppDataSource.destroy();
        console.log('[db] DataSource closed.');
      }
      console.log('[server] Closed. Bye.');
      process.exit(0);
    });
    setTimeout(() => {
      console.error('[server] Forced shutdown after timeout.');
      process.exit(1);
    }, 10_000).unref();
  }

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT',  () => void shutdown('SIGINT'));

  process.on('unhandledRejection', (reason: unknown) => {
    console.error('[server] Unhandled rejection:', reason);
  });
}

start().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error('[server] ❌  Failed to start:', message);
  process.exit(1);
});
