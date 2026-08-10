/**
 * src/controllers/webhook.controller.ts
 *
 * Admin webhook management API - CRUD, testing, delivery history
 */

import type { Response, NextFunction } from 'express';
import { AppDataSource } from '../config/data-source.js';
import { Webhook, WebhookEvent } from '../entities/Webhook.js';
import { WebhookDelivery } from '../entities/WebhookDelivery.js';
import { makeHttpError, parsePagination } from '../types/common/index.js';
import {
  listWebhooks,
  createWebhook as svcCreateWebhook,
  updateWebhook as svcUpdateWebhook,
  deleteWebhook as svcDeleteWebhook,
  testWebhook as svcTestWebhook,
  getWebhookDeliveries,
  getWebhookStats,
  toggleWebhook as svcToggleWebhook,
  regenerateWebhookSecret,
  WEBHOOK_EVENTS,
} from '../services/webhook.service.js';

// ── Schemas ─────────────────────────────────────────────────────
const createWebhookSchema = {
  name: { type: 'string', minLength: 1, maxLength: 255 },
  url: { type: 'string', minLength: 1, maxLength: 2048 },
  events: { type: 'array', items: { type: 'string' }, minItems: 1 },
  method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'PATCH'], default: 'POST' },
  timeoutSeconds: { type: 'number', min: 5, max: 120, default: 30 },
  maxRetries: { type: 'number', min: 0, max: 10, default: 3 },
  headers: { type: 'object', optional: true },
  signPayload: { type: 'boolean', default: true },
};

const updateWebhookSchema = {
  name: { type: 'string', minLength: 1, maxLength: 255, optional: true },
  url: { type: 'string', minLength: 1, maxLength: 2048, optional: true },
  events: { type: 'array', items: { type: 'string' }, minItems: 1, optional: true },
  isActive: { type: 'boolean', optional: true },
  method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'PATCH'], optional: true },
  timeoutSeconds: { type: 'number', min: 5, max: 120, optional: true },
  maxRetries: { type: 'number', min: 0, max: 10, optional: true },
  headers: { type: 'object', optional: true },
  signPayload: { type: 'boolean', optional: true },
};

// ── Helper ─────────────────────────────────────────────────────
async function logAuditAction(
  adminId: string | null,
  action: string,
  targetId: string | null,
  diff?: any,
  req?: any
): Promise<void> {
  try {
    const auditRepo = AppDataSource.getRepository(AuditLog);
    const log = auditRepo.create({
      adminId,
      action,
      actionTarget: 'Webhook',
      actionTargetId: targetId,
      diff: diff ?? null,
      ipAddress: req?.ip ?? null,
      userAgent: req?.headers['user-agent'] ?? null,
    });
    await auditRepo.save(log);
  } catch (err) {
    // Non-blocking
  }
}

import { AuditLog } from '../entities/AuditLog.js';

// ── GET /api/admin/webhooks/events ─────────────────────────────
// Returns the catalog of available webhook events
export async function getWebhookEvents(_req: any, res: Response): Promise<void> {
  res.json({
    success: true,
    status: 200,
    data: WEBHOOK_EVENTS.map(e => ({
      value: e.value,
      label: e.label,
      category: e.category,
      description: e.description,
    })),
  });
}

// ── GET /api/admin/webhooks/stats ───────────────────────────────
export async function getWebhookStatsHandler(_req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const stats = await getWebhookStats();
    res.json({ success: true, status: 200, data: stats });
  } catch (err) { next(err); }
}

// ── GET /api/admin/webhooks ────────────────────────────────────
export async function listWebhooksHandler(_req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const webhooks = await listWebhooks();
    // Mask secrets in response
    const masked = webhooks.map(w => ({
      ...w,
      secret: w.secret ? `${w.secret.substring(0, 8)}...${w.secret.substring(w.secret.length - 4)}` : null,
    }));
    res.json({ success: true, status: 200, data: masked });
  } catch (err) { next(err); }
}

// ── GET /api/admin/webhooks/:id ────────────────────────────────
export async function getWebhookHandler(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const webhookRepo = AppDataSource.getRepository(Webhook);
    const webhook = await webhookRepo.findOne({ where: { id: req.params.id } });

    if (!webhook) {
      next(makeHttpError(404, 'Webhook not found.'));
      return;
    }

    // Mask secret
    const masked = {
      ...webhook,
      secret: webhook.secret ? `${webhook.secret.substring(0, 8)}...` : null,
    };

    res.json({ success: true, status: 200, data: masked });
  } catch (err) { next(err); }
}

// ── POST /api/admin/webhooks ────────────────────────────────────
export async function createWebhookHandler(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { name, url, events, method, timeoutSeconds, maxRetries, headers, signPayload } = req.body;

    // Validate required fields
    if (!name || !url || !events || !Array.isArray(events) || events.length === 0) {
      next(makeHttpError(400, 'name, url, and events (at least one) are required.'));
      return;
    }

    // Validate URL format
    try {
      new URL(url);
    } catch {
      next(makeHttpError(400, 'Invalid URL format.'));
      return;
    }

    // Validate events
    const validEvents = Object.values(WebhookEvent);
    const invalidEvents = events.filter((e: string) => !validEvents.includes(e as WebhookEvent));
    if (invalidEvents.length > 0) {
      next(makeHttpError(400, `Invalid events: ${invalidEvents.join(', ')}. Valid options: ${validEvents.join(', ')}`));
      return;
    }

    const webhook = await svcCreateWebhook({
      name,
      url,
      events,
      method,
      timeoutSeconds,
      maxRetries,
      headers,
      signPayload,
      createdByAdminId: req.admin?.id || null,
    });

    await logAuditAction(req.admin?.id || null, 'webhook.create', webhook.id, { name, events }, req);

    res.status(201).json({
      success: true,
      status: 201,
      data: {
        ...webhook,
        secret: webhook.secret, // Return full secret only on creation
      },
    });
  } catch (err) { next(err); }
}

// ── PATCH /api/admin/webhooks/:id ──────────────────────────────
export async function updateWebhookHandler(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const { name, url, events, isActive, method, timeoutSeconds, maxRetries, headers, signPayload } = req.body;

    // Validate URL if provided
    if (url) {
      try {
        new URL(url);
      } catch {
        next(makeHttpError(400, 'Invalid URL format.'));
        return;
      }
    }

    // Validate events if provided
    if (events) {
      const validEvents = Object.values(WebhookEvent);
      const invalidEvents = events.filter((e: string) => !validEvents.includes(e as WebhookEvent));
      if (invalidEvents.length > 0) {
        next(makeHttpError(400, `Invalid events: ${invalidEvents.join(', ')}`));
        return;
      }
    }

    const webhook = await svcUpdateWebhook(id, {
      name,
      url,
      events,
      isActive,
      method,
      timeoutSeconds,
      maxRetries,
      headers,
      signPayload,
    });

    if (!webhook) {
      next(makeHttpError(404, 'Webhook not found.'));
      return;
    }

    await logAuditAction(req.admin?.id || null, 'webhook.update', id, req.body, req);

    res.json({ success: true, status: 200, data: webhook });
  } catch (err) { next(err); }
}

// ── DELETE /api/admin/webhooks/:id ─────────────────────────────
export async function deleteWebhookHandler(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const deleted = await svcDeleteWebhook(id);

    if (!deleted) {
      next(makeHttpError(404, 'Webhook not found.'));
      return;
    }

    await logAuditAction(req.admin?.id || null, 'webhook.delete', id, null, req);
    res.json({ success: true, status: 200, message: 'Webhook deleted.' });
  } catch (err) { next(err); }
}

// ── POST /api/admin/webhooks/:id/test ──────────────────────────
export async function testWebhookHandler(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const result = await svcTestWebhook(id);

    if (result.error === 'Webhook not found') {
      next(makeHttpError(404, 'Webhook not found.'));
      return;
    }

    await logAuditAction(req.admin?.id || null, 'webhook.test', id, result, req);
    res.json({ success: true, status: 200, data: result });
  } catch (err) { next(err); }
}

// ── POST /api/admin/webhooks/:id/regenerate-secret ─────────────
export async function regenerateSecretHandler(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const webhook = await regenerateWebhookSecret(id);

    if (!webhook) {
      next(makeHttpError(404, 'Webhook not found.'));
      return;
    }

    await logAuditAction(req.admin?.id || null, 'webhook.regenerate_secret', id, null, req);

    res.json({
      success: true,
      status: 200,
      data: {
        ...webhook,
        secret: webhook.secret,
      },
    });
  } catch (err) { next(err); }
}

// ── PATCH /api/admin/webhooks/:id/toggle ───────────────────────
export async function toggleWebhookHandler(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const webhookRepo = AppDataSource.getRepository(Webhook);
    const webhook = await webhookRepo.findOne({ where: { id } });

    if (!webhook) {
      next(makeHttpError(404, 'Webhook not found.'));
      return;
    }

    const updated = await svcToggleWebhook(id, !webhook.isActive);
    if (!updated) {
      next(makeHttpError(404, 'Webhook not found.'));
      return;
    }

    await logAuditAction(
      req.admin?.id || null,
      updated.isActive ? 'webhook.enable' : 'webhook.disable',
      id,
      { isActive: updated.isActive },
      req
    );

    res.json({ success: true, status: 200, data: updated });
  } catch (err) { next(err); }
}

// ── GET /api/admin/webhooks/:id/deliveries ────────────────────
export async function getWebhookDeliveriesHandler(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const { page, limit } = parsePagination(req.query.page, req.query.limit);

    const webhookRepo = AppDataSource.getRepository(Webhook);
    const webhook = await webhookRepo.findOne({ where: { id } });
    if (!webhook) {
      next(makeHttpError(404, 'Webhook not found.'));
      return;
    }

    const { deliveries, total } = await getWebhookDeliveries(id, page, limit);

    res.json({
      success: true,
      status: 200,
      data: deliveries,
      meta: { total, page, limit },
    });
  } catch (err) { next(err); }
}

// ── POST /api/admin/webhooks/:id/disable ───────────────────────
export async function disableWebhookHandler(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const webhookRepo = AppDataSource.getRepository(Webhook);
    const webhook = await webhookRepo.findOne({ where: { id } });

    if (!webhook) {
      next(makeHttpError(404, 'Webhook not found.'));
      return;
    }

    webhook.isActive = false;
    await webhookRepo.save(webhook);

    await logAuditAction(req.admin?.id || null, 'webhook.disable', id, { isActive: false }, req);
    res.json({ success: true, status: 200, message: 'Webhook disabled.', data: webhook });
  } catch (err) { next(err); }
}

// ── POST /api/admin/webhooks/:id/enable ───────────────────────
export async function enableWebhookHandler(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const webhookRepo = AppDataSource.getRepository(Webhook);
    const webhook = await webhookRepo.findOne({ where: { id } });

    if (!webhook) {
      next(makeHttpError(404, 'Webhook not found.'));
      return;
    }

    webhook.isActive = true;
    await webhookRepo.save(webhook);

    await logAuditAction(req.admin?.id || null, 'webhook.enable', id, { isActive: true }, req);
    res.json({ success: true, status: 200, message: 'Webhook enabled.', data: webhook });
  } catch (err) { next(err); }
}