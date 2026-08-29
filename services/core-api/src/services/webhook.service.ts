import { createHmac, randomBytes } from 'crypto';
import { AppDataSource } from '../config/data-source.js';
import { Webhook, WebhookEvent } from '../entities/Webhook.js';
import { DeliveryStatus, WebhookDelivery } from '../entities/WebhookDelivery.js';

export const WEBHOOK_EVENTS = Object.values(WebhookEvent).map((value) => {
  const [category, event] = value.split('.');
  return { value, category, label: `${category} ${event}`.replace(/\b\w/g, (c) => c.toUpperCase()), description: `SafeRoam ${value} event.` };
});

type WebhookInput = Partial<Omit<Webhook, 'id' | 'createdAt' | 'updatedAt' | 'secret'>> & {
  name: string;
  url: string;
  events: WebhookEvent[];
};

function validateDestination(rawUrl: string): void {
  const url = new URL(rawUrl);
  if (url.protocol !== 'https:' && process.env['NODE_ENV'] === 'production') {
    throw Object.assign(new Error('Production webhook URLs must use HTTPS.'), { status: 400 });
  }
  const host = url.hostname.toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.internal')) {
    throw Object.assign(new Error('Private webhook destinations are not allowed.'), { status: 400 });
  }
}

export function listWebhooks(): Promise<Webhook[]> {
  return AppDataSource.getRepository(Webhook).createQueryBuilder('webhook').addSelect('webhook.secret').orderBy('webhook.createdAt', 'DESC').getMany();
}

export async function createWebhook(input: WebhookInput): Promise<Webhook> {
  validateDestination(input.url);
  const repo = AppDataSource.getRepository(Webhook);
  return repo.save(repo.create({ ...input, secret: randomBytes(32).toString('hex') }));
}

export async function updateWebhook(id: string, input: Partial<WebhookInput>): Promise<Webhook | null> {
  if (input.url) validateDestination(input.url);
  const repo = AppDataSource.getRepository(Webhook);
  const webhook = await repo.findOne({ where: { id } });
  if (!webhook) return null;
  Object.assign(webhook, input);
  return repo.save(webhook);
}

export async function deleteWebhook(id: string): Promise<boolean> {
  return (await AppDataSource.getRepository(Webhook).delete({ id })).affected === 1;
}

export async function toggleWebhook(id: string, isActive: boolean): Promise<Webhook | null> {
  return updateWebhook(id, { isActive } as Partial<WebhookInput>);
}

export async function regenerateWebhookSecret(id: string): Promise<Webhook | null> {
  const repo = AppDataSource.getRepository(Webhook);
  const webhook = await repo.createQueryBuilder('webhook').addSelect('webhook.secret').where('webhook.id = :id', { id }).getOne();
  if (!webhook) return null;
  webhook.secret = randomBytes(32).toString('hex');
  return repo.save(webhook);
}

export async function testWebhook(id: string): Promise<{ success: boolean; status?: number; durationMs?: number; error?: string }> {
  const repo = AppDataSource.getRepository(Webhook);
  const webhook = await repo.createQueryBuilder('webhook').addSelect('webhook.secret').where('webhook.id = :id', { id }).getOne();
  if (!webhook) return { success: false, error: 'Webhook not found' };
  const body = JSON.stringify({ event: 'system.test', timestamp: new Date().toISOString(), data: { webhookId: id } });
  const signature = `sha256=${createHmac('sha256', webhook.secret).update(body).digest('hex')}`;
  const started = Date.now();
  try {
    const response = await fetch(webhook.url, {
      method: webhook.method,
      headers: { 'content-type': 'application/json', 'x-saferoam-signature': signature, ...(webhook.headers ?? {}) },
      body: webhook.method === 'GET' ? undefined : body,
      signal: AbortSignal.timeout(webhook.timeoutSeconds * 1_000),
    });
    return { success: response.ok, status: response.status, durationMs: Date.now() - started, error: response.ok ? undefined : `HTTP ${response.status}` };
  } catch (error) {
    return { success: false, durationMs: Date.now() - started, error: error instanceof Error ? error.message : 'Delivery failed' };
  }
}

export async function getWebhookDeliveries(id: string, page: number, limit: number): Promise<{ deliveries: WebhookDelivery[]; total: number }> {
  const [deliveries, total] = await AppDataSource.getRepository(WebhookDelivery).findAndCount({
    where: { webhookId: id }, order: { createdAt: 'DESC' }, skip: (page - 1) * limit, take: limit,
  });
  return { deliveries, total };
}

export async function getWebhookStats(): Promise<{ total: number; active: number; successfulDeliveries: number; failedDeliveries: number }> {
  const webhookRepo = AppDataSource.getRepository(Webhook);
  const deliveryRepo = AppDataSource.getRepository(WebhookDelivery);
  const [total, active, successfulDeliveries, failedDeliveries] = await Promise.all([
    webhookRepo.count(), webhookRepo.count({ where: { isActive: true } }),
    deliveryRepo.count({ where: { status: DeliveryStatus.SUCCESS } }),
    deliveryRepo.count({ where: { status: DeliveryStatus.FAILED } }),
  ]);
  return { total, active, successfulDeliveries, failedDeliveries };
}

export function signWebhookPayload(payload: string, secret: string): string {
  return `sha256=${createHmac('sha256', secret).update(payload).digest('hex')}`;
}

export function verifyWebhookSignature(payload: string, signature: string, secret: string): boolean {
  return signWebhookPayload(payload, secret) === signature;
}
