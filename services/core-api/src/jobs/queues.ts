import { Queue } from 'bullmq';
import { redisConnection, isRedisDisabled } from '../config/redis.js';
import { logger } from '../utils/logger.js';

// Simple MockQueue class for development without Redis
class MockQueue {
  constructor(public name: string) {}
  
  async add(name: string, data: any, _opts?: any): Promise<any> {
    logger.info(`[mock-queue] Added job '${name}' to '${this.name}' (Redis bypassed):`, data);
    return { id: `mock-job-${Date.now()}` };
  }
}

// Initialize BullMQ Queues (Real or Mock)
export const emailQueue = isRedisDisabled
  ? (new MockQueue('email-queue') as any)
  : new Queue('email-queue', { connection: redisConnection as any });

export const notificationQueue = isRedisDisabled
  ? (new MockQueue('notification-queue') as any)
  : new Queue('notification-queue', { connection: redisConnection as any });

export const reportQueue = isRedisDisabled
  ? (new MockQueue('report-queue') as any)
  : new Queue('report-queue', { connection: redisConnection as any });

export const cleanupQueue = isRedisDisabled
  ? (new MockQueue('cleanup-queue') as any)
  : new Queue('cleanup-queue', { connection: redisConnection as any });

export const alertDeliveryQueue = isRedisDisabled
  ? (new MockQueue('alert-delivery-queue') as any)
  : new Queue('alert-delivery-queue', { connection: redisConnection as any });

export async function queueAlertDeliveryScan(): Promise<void> {
  await alertDeliveryQueue.add('claim-database-alerts', {}, {
    jobId: `alert-scan-${Math.floor(Date.now() / 30_000)}`,
    removeOnComplete: 100,
    removeOnFail: 500,
  });
}

logger.info(`[jobs] BullMQ queues initialized (${isRedisDisabled ? 'Mocked/Bypassed' : 'Active'}).`);

/**
 * Enqueues an email dispatch job
 */
export async function queueEmail(to: string, subject: string, text: string, html?: string): Promise<void> {
  await emailQueue.add('send-email', { to, subject, text, html });
}

/**
 * Enqueues a notification processing job (SMS, Push, In-App)
 */
export async function queueNotification(
  userId: string,
  type: 'EMAIL' | 'SMS' | 'PUSH' | 'IN_APP',
  title: string,
  message: string,
  metadata?: Record<string, any>
): Promise<void> {
  await notificationQueue.add('process-notification', { userId, type, title, message, metadata });
}

/**
 * Enqueues a report generation job
 */
export async function queueReport(userId: string, reportType: 'gdpr_export' | 'analytics'): Promise<void> {
  await reportQueue.add('generate-report', { userId, reportType });
}

/**
 * Schedule periodic maintenance jobs (Cron tasks)
 */
export async function schedulePeriodicJobs(): Promise<void> {
  if (isRedisDisabled) {
    logger.info('[jobs] Bypassing periodic cleanup jobs schedule (Redis disabled).');
    return;
  }

  try {
    // 1. Scan for check-in expiry (every 60 seconds)
    await cleanupQueue.add(
      'checkin-expiry',
      {},
      {
        repeat: { pattern: '*/1 * * * *' },
        jobId: 'checkin-expiry-repeat',
      }
    );

    await alertDeliveryQueue.add('claim-database-alerts', {}, {
      repeat: { pattern: '*/30 * * * * *' },
      jobId: 'alert-delivery-repeat',
    });

    // 2. Scan for travel session expiry (every 5 minutes)
    await cleanupQueue.add(
      'session-expiry',
      {},
      {
        repeat: { pattern: '*/5 * * * *' },
        jobId: 'session-expiry-repeat',
      }
    );

    // 3. Scan for danger zone expiry (every hour)
    await cleanupQueue.add(
      'zone-expiry',
      {},
      {
        repeat: { pattern: '0 * * * *' },
        jobId: 'zone-expiry-repeat',
      }
    );

    // 4. GDPR Location history purge (every 24 hours at midnight)
    await cleanupQueue.add(
      'gdpr-purge',
      {},
      {
        repeat: { pattern: '0 0 * * *' },
        jobId: 'gdpr-purge-repeat',
      }
    );

    logger.info('[jobs] Repeatable cleanup jobs successfully scheduled.');
  } catch (err) {
    logger.error(err, '[jobs] Failed to schedule repeatable cleanup jobs');
  }
}
