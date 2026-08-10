/**
 * src/routes/users.routes.ts
 *
 * User profile and settings routes. All routes require a valid JWT.
 */

import { Router, type IRouter } from 'express';
import { authMiddleware }   from '../middleware/auth.middleware.js';
import {
  getMe,
  updateMe,
  patchMe,
  deleteMe,
  updateFcmToken,
  getDuressStatus,
  getNotificationSettings,
  updateNotificationSettings,
  getEscalationSettings,
  updateEscalationSettings,
  getPrivacySettings,
  updatePrivacySettings,
  listSessions,
  revokeAllSessions,
  purgeLocationHistory,
  exportData,
  changePassword,
  enable2fa,
  verify2fa,
  disable2fa,
  listDevices,
  revokeDeviceOrSession,
} from '../controllers/users.controller.js';

const router: IRouter = Router();

router.use(authMiddleware);

router.get('/me', getMe);
router.put('/me', updateMe);
router.patch('/me', patchMe);
router.delete('/me', deleteMe);
router.put('/fcm-token', updateFcmToken);
router.get('/duress-status', getDuressStatus);
router.get('/notification-settings', getNotificationSettings);
router.put('/notification-settings', updateNotificationSettings);
router.get('/escalation-settings', getEscalationSettings);
router.put('/escalation-settings', updateEscalationSettings);
router.get('/privacy-settings', getPrivacySettings);
router.put('/privacy-settings', updatePrivacySettings);
router.get('/sessions', listSessions);
router.delete('/sessions/:id', revokeDeviceOrSession);
router.post('/sessions/revoke-all', revokeAllSessions);
router.delete('/location-history', purgeLocationHistory);
router.get('/export-data', exportData);

// Account Security
router.post('/change-password', changePassword);
router.post('/enable-2fa', enable2fa);
router.post('/verify-2fa', verify2fa);
router.post('/disable-2fa', disable2fa);

// Devices
router.get('/devices', listDevices);
router.delete('/devices/:id', revokeDeviceOrSession);

export default router;
