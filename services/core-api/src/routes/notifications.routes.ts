import { Router, type IRouter } from 'express';
import { authMiddleware } from '../middleware/auth.middleware.js';
import {
  listNotifications,
  createNotification,
  readNotification,
} from '../controllers/notifications.controller.js';

const router: IRouter = Router();

// Secure notifications behind JWT auth
router.use(authMiddleware);

router.get('/', listNotifications);
router.post('/', createNotification);
router.patch('/:id/read', readNotification);

export default router;
