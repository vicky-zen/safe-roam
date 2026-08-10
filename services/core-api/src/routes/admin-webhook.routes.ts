/**
 * src/routes/admin-webhook.routes.ts
 *
 * Admin webhook management routes under /api/admin/webhooks/*
 */

import { Router, type IRouter } from 'express';
import { adminAuthMiddleware } from '../middleware/adminAuth.middleware.js';
import rateLimit from 'express-rate-limit';
import {
  getWebhookEvents,
  getWebhookStatsHandler,
  listWebhooksHandler,
  getWebhookHandler,
  createWebhookHandler,
  updateWebhookHandler,
  deleteWebhookHandler,
  testWebhookHandler,
  regenerateSecretHandler,
  toggleWebhookHandler,
  getWebhookDeliveriesHandler,
  disableWebhookHandler,
  enableWebhookHandler,
} from '../controllers/webhook.controller.js';

const router: IRouter = Router();

// Webhook admin limiter: 30 per minute
const webhookLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      error: 'Too many webhook requests.',
      retryAfter: 60,
    });
  },
});

// Apply auth to all webhooks routes
router.use(adminAuthMiddleware);
router.use(webhookLimiter);

// ── Event Catalog & Stats ──────────────────────────────────────
router.get('/events', getWebhookEvents);
router.get('/stats', getWebhookStatsHandler);

// ── CRUD ────────────────────────────────────────────────────────
router.get('/', listWebhooksHandler);
router.get('/:id', getWebhookHandler);
router.post('/', createWebhookHandler);
router.patch('/:id', updateWebhookHandler);
router.delete('/:id', deleteWebhookHandler);

// ── Actions ─────────────────────────────────────────────────────
router.post('/:id/test', testWebhookHandler);
router.post('/:id/regenerate-secret', regenerateSecretHandler);
router.patch('/:id/toggle', toggleWebhookHandler);
router.post('/:id/disable', disableWebhookHandler);
router.post('/:id/enable', enableWebhookHandler);

// ── Delivery History ──────────────────────────────────────────
router.get('/:id/deliveries', getWebhookDeliveriesHandler);

export default router;