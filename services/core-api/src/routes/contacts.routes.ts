/**
 * src/routes/contacts.routes.ts
 *
 * Trusted contacts routes — ALL endpoints require a valid JWT.
 *
 * Middleware stack per route:
 *   authMiddleware   — verifies the RS256 access cookie and attaches req.user
 *   validateCreate   — Joi validation (POST): priorityLevel 1–5, phone/email format
 *   validateUpdate   — Joi validation (PUT):  priorityLevel 1–5, at least one field
 *
 * Route table:
 *   GET    /api/contacts       → getContacts
 *   POST   /api/contacts       → validateCreate → postContact
 *   PUT    /api/contacts/:id   → validateUpdate → putContact
 *   DELETE /api/contacts/:id   → deleteContact  (TypeORM softRemove)
 */

import { Router, type IRouter } from 'express';
import { authMiddleware } from '../middleware/auth.middleware.js';
import {
  validateCreate,
  validateUpdate,
  validatePriority,
  getContacts,
  postContact,
  putContact,
  deleteContact,
  getContactDetails,
  updatePriorities,
} from '../controllers/contacts.controller.js';

const router: IRouter = Router();

// Apply JWT authentication to every contacts route
router.use(authMiddleware);

router.get('/',         getContacts);
router.post('/',        validateCreate, postContact);
router.put('/priority', validatePriority, updatePriorities);
router.get('/:id',      getContactDetails);
router.put('/:id',      validateUpdate, putContact);
router.delete('/:id',   deleteContact);

export default router;
