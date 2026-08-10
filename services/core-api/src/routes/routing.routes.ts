/**
 * src/routes/routing.routes.ts
 *
 * Routing routes proxying to OSRM. Requires active JWT.
 */

import { Router, type IRouter } from 'express';
import { authMiddleware } from '../middleware/auth.middleware.js';
import { getRoute, validateRouteQuery } from '../controllers/geocode.controller.js';

const router: IRouter = Router();

router.use(authMiddleware);

router.get('/route', validateRouteQuery, getRoute);

export default router;
