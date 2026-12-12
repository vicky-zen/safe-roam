// Central route barrel - all domain routes under /api

import { Router, type IRouter } from 'express';
import { authLimiter }   from '../middleware/rateLimiter.js';
import healthRouter      from './health.routes.js';
import authRouter        from './auth.routes.js';
import contactsRouter    from './contacts.routes.js';
import sessionsRouter    from './sessions.routes.js';
import checkinsRouter    from './checkins.routes.js';
import zonesRouter       from './zones.routes.js';
import evidenceRouter    from './evidence.routes.js';
import usersRouter        from './users.routes.js';
import alertsRouter       from './alerts.routes.js';
import geocodeRouter     from './geocode.routes.js';
import routingRouter     from './routing.routes.js';
import clientConfigRouter from './client-config.routes.js';

import adminRouter from './admin.routes.js';
import adminEvolutionRouter from './admin-evolution.routes.js';
import adminWebhookRouter from './admin-webhook.routes.js';
import notificationsRouter from './notifications.routes.js';
import searchRouter from './search.routes.js';
import batchRouter from './batch.routes.js';

const router: IRouter = Router();

router.use('/health',   healthRouter);
router.use('/auth',     authLimiter, authRouter);
router.use('/contacts', contactsRouter);
router.use('/sessions', sessionsRouter);
router.use('/checkins', checkinsRouter);
router.use('/zones',    zonesRouter);
router.use('/evidence', evidenceRouter);
router.use('/users',    usersRouter);
router.use('/alerts',   alertsRouter);
router.use('/geocode',  geocodeRouter);
router.use('/routing',  routingRouter);
router.use('/config',   clientConfigRouter);
router.use('/admin',    adminRouter);
router.use('/admin',    adminEvolutionRouter);
router.use('/admin/webhooks', adminWebhookRouter);
router.use('/notifications', notificationsRouter);
router.use('/search',   searchRouter);
router.use('/batch',    batchRouter);

export default router;
