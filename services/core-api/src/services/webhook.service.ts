/**
 * src/services/webhook.service.ts
 *
 * Webhook delivery service for external integrations.
 *
 * Features:
 *   - Async delivery with retries (exponential backoff)
 *   - HMAC signature for payload verification
 *   - Delivery tracking and status updates
 *   - Event queue for reliable delivery
 */

import crypto from 'crypto';
import { redisConnection, isRedisDisabled } from '../config/redis.js';
import { logger } from '../utils/logger.js';

export type WebhookEventType =
  | 'alert.triggered'
  | 'alert.escalated'
  | 'alert.resolved'
  | 'session.started'
  | 'session.ended'
  | 'session.sos'
  | 'user.registered'
  | 'user.suspended'
  | 'zone.reported'
  | 'zone.verified'
  | 'emergency.acknowledged';

export interface WebhookPayload {
  event: WebhookEventType;
  timestamp: string;
  data: Record<string, unknown>;
  signature?: string;
}

export interface WebhookDelivery {
  id: string;
  url: string;
  payload: WebhookPayload;
  attempts: number;
  lastAttemptAt?: Date;
  nextRetryAt?: Date;
  status: 'pending' | 'delivered' | 'failed' | 'retrying';
  responseCode?: number;
  responseBody?: string;
  error?: string;
}

export interface WebhookSubscription {
  id: string;
  userId: string;
  url: string;
  events: WebhookEventType[];
  secret: string;
  isActive: boolean;
  createdAt: Date;
}

// ── Webhook Signature ────────────────────────────────────────

/**
 * Generate HMAC-SHA256 signature for webhook payload
 */
export function signWebhookPayload(
  payload: string,
  secret: string
): string {
  const signature = crypto
    .createHmac('sha256', secret)
    .update(payload, 'utf8')
    .digest('hex');

  return `sha256=${signature}`;
}

/**
 * Verify webhook signature from delivery receipt
 */
export function verifyWebhookSignature(
  payload: string,
  signature: string,
  secret: string
): boolean {
  const expected = signWebhookPayload(payload, secret);

  // Use timing-safe comparison
  try {
    return crypto.timingSafeEqual(
      Buffer.from(signature),
      Buffer.from(expected)
    );
  } catch {
    return false;
  }
}

// ── Webhook Delivery ──────────────────────────────────────────

/**
 * Queue a webhook for delivery
 */
export async function queueWebhook(
  subscription: WebhookSubscription,
  event: WebhookEventType,
  data: Record<string, unknown>
): Promise<void> {
  if (!subscription.isActive) {
    logger.debug(`[webhook] Skipping inactive subscription ${subscription.id}`);
    return;
  }

  const payload: WebhookPayload = {
    event,
    timestamp: new Date().toISOString(),
    data,
  };

  // Sign payload
  const payloadString = JSON.stringify(payload);
  const signature = signWebhookPayload(payloadString, subscription.secret);

  // Store in Redis queue
  if (!isRedisDisabled && redisConnection) {
    const delivery: WebhookDelivery = {
      id: `${subscription.id}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      url: subscription.url,
      payload: { ...payload, signature },
      attempts: 0,
      status: 'pending',
    };

    // Add to delivery queue
    await redisConnection.lpush('webhook:queue', JSON.stringify(delivery));

    logger.info(`[webhook] Queued ${event} for ${subscription.url}`);
  }
}

/**
 * Deliver a single webhook (called by worker)
 */
export async function deliverWebhook(
  delivery: WebhookDelivery
): Promise<{ success: boolean; responseCode?: number; error?: string }> {
  const maxAttempts = 5;
  const startTime = Date.now();

  try {
    // Generate signature with delivery secret
    const payloadString = JSON.stringify(delivery.payload);
    const signature = signWebhookPayload(payloadString, 'webhook-signing-secret');

    const response = await fetch(delivery.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Signature': signature,
        'X-Webhook-Event': delivery.payload.event,
        'X-Webhook-Delivery-Id': delivery.id,
        'User-Agent': 'SafeRoam-Webhook/1.0',
      },
      body: payloadString,
      signal: AbortSignal.timeout(10000), // 10s timeout
    });

    const responseBody = await response.text().catch(() => '');

    if (response.ok) {
      logger.info(`[webhook] Delivered ${delivery.id} to ${delivery.url} (${response.status})`);
      return { success: true, responseCode: response.status };
    }

    // Check if should retry
    if (delivery.attempts < maxAttempts && isRetryableStatus(response.status)) {
      const nextRetry = calculateNextRetry(delivery.attempts);
      delivery.attempts += 1;
      delivery.lastAttemptAt = new Date();
      delivery.nextRetryAt = nextRetry;
      delivery.status = 'retrying';
      delivery.responseCode = response.status;
      delivery.responseBody = responseBody.substring(0, 500);

      // Re-queue for retry
      await redisConnection?.lpush('webhook:queue', JSON.stringify(delivery));

      return { success: false, responseCode: response.status, error: 'Will retry' };
    }

    // Permanent failure
    delivery.status = 'failed';
    delivery.responseCode = response.status;
    delivery.responseBody = responseBody.substring(0, 500);

    await recordDeliveryFailure(delivery);
    logger.warn(`[webhook] Delivery ${delivery.id} failed permanently: ${response.status}`);

    return { success: false, responseCode: response.status, error: 'Max retries exceeded' };
  } catch (err) {
    const error = err instanceof Error ? err.message : 'Unknown error';
    logger.error(`[webhook] Delivery ${delivery.id} failed: ${error}`);

    // Check if should retry on network errors
    if (delivery.attempts < maxAttempts) {
      const nextRetry = calculateNextRetry(delivery.attempts);
      delivery.attempts += 1;
      delivery.lastAttemptAt = new Date();
      delivery.nextRetryAt = nextRetry;
      delivery.status = 'retrying';

      await redisConnection?.lpush('webhook:queue', JSON.stringify(delivery));
      return { success: false, error };
    }

    delivery.status = 'failed';
    delivery.error = error;

    await recordDeliveryFailure(delivery);

    return { success: false, error };
  }
}

// ── Retry Logic ────────────────────────────────────────────────

/**
 * Calculate next retry time using exponential backoff
 */
function calculateNextRetry(attempt: number): Date {
  // Exponential backoff: 1min, 5min, 15min, 1hr, 4hr
  const delays = [60, 300, 900, 3600, 14400];
  const delaySeconds = delays[Math.min(attempt, delays.length - 1)];
  return new Date(Date.now() + delaySeconds * 1000);
}

/**
 * Check if HTTP status is retryable
 */
function isRetryableStatus(status: number): boolean {
  // Retry on server errors and rate limiting
  return status >= 500 || status === 429;
}

/**
 * Record delivery failure for monitoring
 */
async function recordDeliveryFailure(delivery: WebhookDelivery): Promise<void> {
  if (isRedisDisabled || !redisConnection) return;

  try {
    // Store in failed deliveries hash for retry analysis
    const key = `webhook:failed:${delivery.id}`;
    await redisConnection.hset(key, {
      url: delivery.url,
      event: delivery.payload.event,
      attempts: delivery.attempts.toString(),
      error: delivery.error || '',
      failedAt: new Date().toISOString(),
    });
    await redisConnection.expire(key, 604800); // 7 day retention
  } catch {
    // Non-blocking
  }
}

// ── Webhook Processing Worker ─────────────────────────────────

/**
 * Start webhook delivery worker (call from worker process)
 */
export async function startWebhookWorker(): Promise<void> {
  if (isRedisDisabled || !redisConnection) {
    logger.warn('[webhook] Worker not started - Redis unavailable');
    return;
  }

  logger.info('[webhook] Starting webhook delivery worker');

  // Process queue every 10 seconds
  const processQueue = async () => {
    if (!redisConnection) return;
    try {
      // Get batch of pending deliveries
      const deliveries = await redisConnection.lrange('webhook:queue', 0, 9);

      if (deliveries.length === 0) return;

      // Remove from queue
      await redisConnection.ltrim('webhook:queue', deliveries.length, -1);

      // Process deliveries
      for (const deliveryJson of deliveries) {
        const delivery: WebhookDelivery = JSON.parse(deliveryJson);

        // Skip if not yet time to retry
        if (delivery.nextRetryAt && new Date(delivery.nextRetryAt) > new Date()) {
          await redisConnection.lpush('webhook:queue', deliveryJson);
          continue;
        }

        await deliverWebhook(delivery);
      }
    } catch (err) {
      logger.error(`[webhook] Worker error: ${err}`);
    }
  };

  // Run every 10 seconds
  setInterval(processQueue, 10_000);

  // Also process immediately
  await processQueue();
}

// ── Webhook Subscription Management ─────────────────────────

import { AppDataSource } from '../config/data-source.js';
import { SystemSetting } from '../entities/SystemSetting.js';

/**
 * Get or create webhook subscriptions for a user
 */
export async function getUserWebhooks(userId: string): Promise<WebhookSubscription[]> {
  // In production, this would query a webhooks table
  // For now, return from SystemSetting or empty
  return [];
}

/**
 * Register a new webhook subscription
 */
export async function registerWebhook(
  userId: string,
  url: string,
  events: WebhookEventType[]
): Promise<WebhookSubscription> {
  const secret = crypto.randomBytes(32).toString('hex');

  const subscription: WebhookSubscription = {
    id: `wh_${crypto.randomBytes(12).toString('hex')}`,
    userId,
    url,
    events,
    secret,
    isActive: true,
    createdAt: new Date(),
  };

  // In production, save to database
  logger.info(`[webhook] Registered webhook for user ${userId}: ${url}`);

  return subscription;
}

/**
 * Delete a webhook subscription
 */
export async function deleteWebhook(
  userId: string,
  webhookId: string
): Promise<void> {
  // In production, remove from database
  logger.info(`[webhook] Deleted webhook ${webhookId} for user ${userId}`);
}

// ── Test/Debug Webhook ────────────────────────────────────────

/**
 * Send a test webhook to verify configuration
 */
export async function testWebhook(
  url: string,
  secret: string
): Promise<{ success: boolean; latencyMs: number; error?: string }> {
  const payload: WebhookPayload = {
    event: 'alert.triggered', // Test event
    timestamp: new Date().toISOString(),
    data: {
      test: true,
      message: 'This is a test webhook from SafeRoam',
    },
  };

  const payloadString = JSON.stringify(payload);
  const signature = signWebhookPayload(payloadString, secret);
  const startTime = Date.now();

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Signature': signature,
        'X-Webhook-Event': 'test',
        'User-Agent': 'SafeRoam-Webhook/1.0',
      },
      body: payloadString,
      signal: AbortSignal.timeout(10000),
    });

    const latencyMs = Date.now() - startTime;

    if (response.ok) {
      return { success: true, latencyMs };
    }

    return {
      success: false,
      latencyMs,
      error: `HTTP ${response.status}`,
    };
  } catch (err) {
    return {
      success: false,
      latencyMs: Date.now() - startTime,
      error: err instanceof Error ? err.message : 'Connection failed',
    };
  }
}