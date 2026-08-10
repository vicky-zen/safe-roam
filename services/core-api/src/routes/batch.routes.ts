// src/routes/batch.routes.ts

import { Router } from 'express';
import { authMiddleware } from '../middleware/auth.middleware.js';
import {
  batchDeleteAlerts,
  batchUpdateAlertsStatus,
  batchMarkAlertsRead,
  batchDeleteNotifications,
  batchDeleteContacts,
  batchUpdateSessions,
  batchDeleteSessions,
  batchExportData,
} from '../controllers/batch.controller.js';

const router = Router();

// All batch operations require authentication
router.use(authMiddleware);

// ── Alerts ─────────────────────────────────────────────────────
router.delete('/alerts',          batchDeleteAlerts);
router.patch('/alerts/status',    batchUpdateAlertsStatus);
router.patch('/alerts/read',      batchMarkAlertsRead);

// ── Notifications ────────────────────────────────────────────────
router.delete('/notifications',   batchDeleteNotifications);

// ── Contacts ──────────────────────────────────────────────────────
router.delete('/contacts',         batchDeleteContacts);

// ── Sessions ─────────────────────────────────────────────────────
router.patch('/sessions',         batchUpdateSessions);
router.delete('/sessions',        batchDeleteSessions);

// ── Export ───────────────────────────────────────────────────────
router.post('/export',            batchExportData);

export default router;