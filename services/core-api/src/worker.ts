import 'dotenv/config';
import 'reflect-metadata';
import { Worker } from 'bullmq';
import { AppDataSource } from './config/data-source.js';
import { isRedisDisabled, redisConfig, redisConnection } from './config/redis.js';
import { schedulePeriodicJobs } from './jobs/queues.js';
import './jobs/workers.js';
import { processAlertQueueBatch } from './services/alert-queue.service.js';
import { logger } from './utils/logger.js';

async function startWorker(): Promise<void> {
  await AppDataSource.initialize();
  await schedulePeriodicJobs();
  if (isRedisDisabled) throw new Error('The production worker requires Redis.');
  const worker = new Worker('alert-delivery-queue', () => processAlertQueueBatch(), { connection: redisConfig });
  const reconciliation = setInterval(() => void processAlertQueueBatch().catch((error) => logger.error(error, 'Alert queue reconciliation failed')), 30_000);
  await worker.waitUntilReady();
  logger.info('SafeRoam worker is ready');
  const shutdown = async (): Promise<void> => {
    clearInterval(reconciliation);
    await worker.close();
    if (redisConnection) await redisConnection.quit();
    if (AppDataSource.isInitialized) await AppDataSource.destroy();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());
}

startWorker().catch((error) => { logger.fatal(error, 'Worker startup failed'); process.exit(1); });
