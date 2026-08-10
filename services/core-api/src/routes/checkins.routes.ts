/**
 * src/routes/checkins.routes.ts
 *
 *   GET  /api/checkins                  — list active check-ins
 *   POST /api/checkins                  — create new dead-man's switch
 *   POST /api/checkins/:id/confirm      — user confirms safe
 *   POST /api/checkins/:id/cancel       — user cancels
 *
 * All routes require JWT authentication.
 */

import { Router, type IRouter } from 'express';
import { authMiddleware } from '../middleware/auth.middleware.js';
import {
  getCheckins,
  createCheckin,
  confirmCheckin,
  cancelCheckin,
} from '../controllers/checkins.controller.js';

const router: IRouter = Router();

router.use(authMiddleware);

router.get('/',             getCheckins);
router.post('/',            createCheckin);
router.post('/:id/confirm', confirmCheckin);
router.post('/:id/cancel',  cancelCheckin);

export default router;
