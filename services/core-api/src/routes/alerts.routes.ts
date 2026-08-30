/**
 * src/routes/alerts.routes.ts
 *
 * Route mapping for Alerts center and trusted contact emergency endpoints.
 */

import { Router, type IRouter } from 'express';
import { authMiddleware }   from '../middleware/auth.middleware.js';
import {
  listAlerts,
  getAlertDetails,
  deleteAlert,
  markAlertsRead,
  getEmergencyByToken,
  acknowledgeEmergencyByToken,
  updateManualEmergencyHandoff,
} from '../controllers/alerts.controller.js';

const router: IRouter = Router();

// Public emergency endpoints
router.get('/emergency/:token',             getEmergencyByToken);
router.post('/emergency/:token/acknowledge', acknowledgeEmergencyByToken);

// Protected endpoints (JWT required)
router.use(authMiddleware);

router.get('/',          listAlerts);
router.put('/mark-read', markAlertsRead);
router.post('/:id/manual-handoff', updateManualEmergencyHandoff);
router.get('/:id',       getAlertDetails);
router.delete('/:id',    deleteAlert);

export default router;
