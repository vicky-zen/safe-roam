/**
 * src/routes/geocode.routes.ts
 *
 * Geocoding routes proxying to Nominatim. Requires active JWT.
 */

import { Router, type IRouter } from 'express';
import { authMiddleware } from '../middleware/auth.middleware.js';
import {
  searchAddress,
  reverseGeocode,
  getNearbyServices,
  validateSearchQuery,
  validateReverseQuery,
} from '../controllers/geocode.controller.js';

const router: IRouter = Router();

router.use(authMiddleware);

router.get('/search',  validateSearchQuery, searchAddress);
router.get('/reverse', validateReverseQuery, reverseGeocode);
router.get('/nearby', validateReverseQuery, getNearbyServices);

export default router;
