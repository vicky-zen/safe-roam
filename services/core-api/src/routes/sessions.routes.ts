/**
 * src/routes/sessions.routes.ts
 *
 * Travel session routes — all endpoints require a valid JWT.
 *
 *   POST /api/sessions/start         — open a new session
 *   POST /api/sessions/:id/ping      — submit a GPS ping
 *   POST /api/sessions/:id/end       — close session gracefully
 *   POST /api/sessions/:id/sos       — manual SOS trigger
 *   POST /api/sessions/:id/checkin   — "I'm OK" safety check-in
 */

import { Router, type IRouter } from 'express';
import { authMiddleware }   from '../middleware/auth.middleware.js';
import { trackLimiter }      from '../middleware/rateLimiter.js';
import {
  startSession,
  pingSession,
  endSession,
  sosSession,
  checkinSession,
  getActiveSession,
  getActiveEmergency,
  getSessionHistory,
  getSessionDetails,
  getSessionSummary,
  deleteSession,
  snoozeSession,
  getPublicTracking,
  acknowledgePublicTracking,
  statusPublicTracking,
  exchangePublicTrackingGrant,
  batchPingSession,
  createSessionTrackingToken,
} from '../controllers/sessions.controller.js';

const router: IRouter = Router();

// Public tracking endpoints (no JWT required, rate limited)
router.get('/track/:token',             trackLimiter, getPublicTracking);
router.get('/track/:token/grant',       trackLimiter, exchangePublicTrackingGrant);
router.post('/track/:token/acknowledge', trackLimiter, acknowledgePublicTracking);
router.get('/track/:token/status',      trackLimiter, statusPublicTracking);

// Protected endpoints (JWT required)
router.use(authMiddleware);

router.post('/start',             startSession);
router.get('/active',             getActiveSession);
router.get('/active/emergency',   getActiveEmergency);
router.get('/history',            getSessionHistory);
router.get('/:id/details',        getSessionDetails);
router.get('/:id/summary',        getSessionSummary);
router.delete('/:id',             deleteSession);
router.post('/:id/snooze',        snoozeSession);
router.post('/:id/tracking-token', createSessionTrackingToken);
router.post('/:id/ping',          pingSession);
router.post('/:id/pings/batch',   batchPingSession);
router.post('/:id/end',           endSession);
router.post('/:id/sos',           sosSession);
router.post('/:id/checkin',       checkinSession);

export default router;
