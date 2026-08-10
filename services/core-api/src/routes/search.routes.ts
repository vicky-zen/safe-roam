import { Router, type IRouter } from 'express';
import { authMiddleware } from '../middleware/auth.middleware.js';
import { adminAuthMiddleware } from '../middleware/adminAuth.middleware.js';
import {
  searchUsers,
  searchTrips,
  searchDevices,
  searchLocations,
  globalSearch,
  searchAnalytics,
} from '../controllers/search.controller.js';

const router: IRouter = Router();

// ── User-scoped search (any authenticated user — own data only) ─────────────
router.get('/trips', authMiddleware, searchTrips);

// ── Admin-only search (AdminUser JWT required) ──────────────────────────────
router.get('/users',     adminAuthMiddleware, searchUsers);
router.get('/devices',   adminAuthMiddleware, searchDevices);
router.get('/locations', adminAuthMiddleware, searchLocations);
router.get('/global',    adminAuthMiddleware, globalSearch);
router.get('/analytics', adminAuthMiddleware, searchAnalytics);

export default router;
