// Administrative router - protects endpoints with adminAuthMiddleware

import { Router, type IRouter } from 'express';
import rateLimit from 'express-rate-limit';
import { adminAuthMiddleware } from '../middleware/adminAuth.middleware.js';
import { strictLimiter } from '../middleware/rateLimiter.js';
import {
  loginAdmin,
  forgotPasswordAdmin,
  getDashboardStats,
  getDashboardRecentAlerts,
  getDashboardPendingModeration,
  getAdminHealth,
  listUsers,
  suspendUser,
  deleteUser,
  exportUsers,
  getUserDetails,
  getUserJourneys,
  getUserAlerts,
  getUserContacts,
  getUserZoneReports,
  getUserEvidence,
  updateUser,
  listJourneys,
  endJourney,
  listAlertsGlobal,
  resolveAlert,
  listZonesModeration,
  verifyZone,
  deleteZone,
  listActiveEscalations,
  forceEscalate,
  resolveEscalation,
  getAnalyticsOverview,
  listAuditLogs,
  validateAdminLogin,
  validateAdminForgotPassword,
  validateAdminResetPassword,
  validateSuspendUser,
  validateUpdateUser,
  validateResolveAlert,
  validateVerifyZone,
  listRoles,
  createRole,
  updateRole,
  listPermissions,
  createPermission,
  updatePermission,
  getDashboard,
  logoutAdmin,
  getAdminSession,
  resetPasswordAdmin,
  getAnomalyCircuitState,
} from '../controllers/admin.controller.js';

const router: IRouter = Router();

// Public administrative routes
router.post('/login', strictLimiter, validateAdminLogin, loginAdmin);
router.post('/forgot-password', strictLimiter, validateAdminForgotPassword, forgotPasswordAdmin);
router.post('/reset-password', strictLimiter, validateAdminResetPassword, resetPasswordAdmin);

// Apply auth middleware to all subsequent administrative routes
router.use(adminAuthMiddleware);
router.get('/session', getAdminSession);
router.post('/logout', logoutAdmin);

// Admin rate limiter: stricter limits for protected admin endpoints
// 60 requests per minute per admin (configurable)
const adminLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      error: 'Too many requests. Please slow down.',
      retryAfter: 60,
    });
  },
  keyGenerator: (req) => {
    // Use admin ID if available, otherwise IP
    return (req as any).admin?.id || req.ip || 'unknown';
  },
});
router.use(adminLimiter);

// Health check
router.get('/health', getAdminHealth);
router.get('/operations/anomaly-circuit', getAnomalyCircuitState);

// Dashboard
router.get('/dashboard', getDashboard);
router.get('/dashboard/stats', getDashboardStats);
router.get('/dashboard/recent-alerts', getDashboardRecentAlerts);
router.get('/dashboard/pending-moderation', getDashboardPendingModeration);

// Analytics & Audit
router.get('/analytics', getAnalyticsOverview);
router.get('/audit-logs', listAuditLogs);

// Roles & Permissions Management
router.get('/roles', listRoles);
router.post('/roles', createRole);
router.patch('/roles/:id', updateRole);

router.get('/permissions', listPermissions);
router.post('/permissions', createPermission);
router.patch('/permissions/:id', updatePermission);

// Users (export must be declared before :id to prevent parameter conflict)
router.get('/users/export', exportUsers);
router.get('/users', listUsers);
router.get('/users/:id', getUserDetails);
router.get('/users/:id/journeys', getUserJourneys);
router.get('/users/:id/alerts', getUserAlerts);
router.get('/users/:id/contacts', getUserContacts);
router.get('/users/:id/zone-reports', getUserZoneReports);
router.get('/users/:id/evidence', getUserEvidence);
router.put('/users/:id', validateUpdateUser, updateUser);
router.patch('/users/:id', validateUpdateUser, updateUser);
router.put('/users/:id/suspend', validateSuspendUser, suspendUser);
router.delete('/users/:id', deleteUser);

// Journeys
router.get('/journeys', listJourneys);
router.post('/journeys/:id/end', endJourney);

// Alerts
router.get('/alerts', listAlertsGlobal);
router.put('/alerts/:id/resolve', validateResolveAlert, resolveAlert);

// Zones Moderation
router.get('/zones', listZonesModeration);
router.put('/zones/:id/verify', validateVerifyZone, verifyZone);
router.delete('/zones/:id', deleteZone);

// Escalations
router.get('/escalations/active', listActiveEscalations);
router.post('/escalations/:id/escalate', forceEscalate);
router.post('/escalations/:id/resolve', resolveEscalation);

export default router;
