/**
 * src/routes/internal.routes.ts
 *
 * Internal machine-to-machine routes — NOT under /api.
 * Mounted at /internal in app.ts.
 *
 * Security layers:
 *   1. hmacMiddleware — HMAC-SHA256 signature + clock-skew check
 *   2. defaultLimiter — still rate-limited to prevent abuse
 *
 * The Java Anomaly Engine is the only authorised caller.
 * No human-facing endpoints should ever be added here.
 *
 *   POST /internal/anomaly  — ingest anomaly event from Java engine
 */

import { Router, type IRouter } from 'express';
import { hmacMiddleware }  from '../middleware/hmac.middleware.js';
import { getActiveSessionContexts, receiveAnomaly } from '../controllers/internal.controller.js';

const router: IRouter = Router();

// HMAC auth on every internal route
router.use(hmacMiddleware);

router.post('/anomaly', receiveAnomaly);
router.get('/sessions/active', getActiveSessionContexts);

export default router;
