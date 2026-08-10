/**
 * src/routes/zones.routes.ts
 *
 *   GET  /api/zones     — active zones (paginated)
 *   POST /api/zones     — report a new zone
 *
 * Rate limiting:
 *   GET  — defaultLimiter (100 req/15 min) from barrel
 *   POST — zonesReportLimiter (5 req/60 min per IP) enforced inline
 *          to prevent coordinated zone-spam attacks
 *
 * Authentication:
 *   Both routes require JWT.  GET could be opened to public later,
 *   but requiring auth prevents automated zone scraping.
 */

import { Router, type IRouter } from 'express';
import rateLimit from 'express-rate-limit';
import { authMiddleware } from '../middleware/auth.middleware.js';
import {
  getZones,
  reportZone,
  getZoneDetails,
  voteZone,
  flagZone,
  getNearbyZones,
  validateVoteZone,
  validateFlagZone,
  validateNearbyQuery,
} from '../controllers/zones.controller.js';

/** 5 zone reports per hour per IP */
const zonesReportLimiter = rateLimit({
  windowMs:    60 * 60 * 1_000,  // 1 hour
  max:         5,
  standardHeaders: true,
  legacyHeaders:   false,
  message: {
    success: false,
    error:   'Too many zone reports. Maximum 5 per hour. Please try again later.',
  },
});

const router: IRouter = Router();

router.use(authMiddleware);

router.get('/',          getZones);
router.post('/',         zonesReportLimiter, reportZone);
router.get('/nearby',    validateNearbyQuery, getNearbyZones);
router.get('/:id',       getZoneDetails);
router.post('/:id/vote', validateVoteZone, voteZone);
router.post('/:id/flag', validateFlagZone, flagZone);

export default router;
