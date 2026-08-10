/**
 * src/controllers/contacts.controller.ts
 *
 * Fully typed trusted contacts CRUD using TypedRequest<P, Res, Body, Query>.
 * Zero dynamic req.body['x'] / req.params['id'] access.
 *
 * Business rules enforced here:
 *   - priorityLevel 1–5
 *   - At least one of contactPhone / contactEmail required (Joi .or())
 *   - Max 10 contacts per user
 *   - Soft delete via TypeORM softRemove()
 *   - Ownership scoped to req.user.id on every mutation
 */

import Joi from 'joi';
import { In } from 'typeorm';
import type { Response, NextFunction } from 'express';
import type { TypedRequest } from '../types/common/index.js';
import { makeHttpError, requireUserId } from '../types/common/index.js';

import type {
  CreateContactRequest,
  UpdateContactRequest,
  ContactResponse,
  SuccessResponse,
  EmptyQuery,
  UUIDParams,
  EmptyParams,
  ReorderContactsRequest,
  ReorderContactsResponse,
} from '@saferoam/shared';

import { AppDataSource }  from '../config/data-source.js';
import { TrustedContact } from '../entities/TrustedContact.js';

// ── Joi Schemas (local — Joi is not in the shared package) ─────

const createSchema = Joi.object<CreateContactRequest>({
  contactName: Joi.string().trim().min(2).max(100).required()
    .messages({ 'string.empty': 'Contact name is required.' }),

  contactPhone: Joi.string().pattern(/^\+?[1-9]\d{6,14}$/).optional()
    .messages({ 'string.pattern.base': 'Phone must be a valid E.164 number (e.g. +919876543210).' }),

  contactEmail: Joi.string().email({ tlds: { allow: false } }).max(255).lowercase().trim().optional(),

  notifyVia: Joi.array().items(Joi.string().valid('fcm', 'sms', 'email')).min(1).default(['sms']),

  /**
   * BUSINESS RULE: priorityLevel must be 1–5.
   * 1 = first notified (highest urgency), 5 = last.
   */
  priorityLevel: Joi.number().integer().min(1).max(5).default(1)
    .messages({
      'number.min': 'priorityLevel must be between 1 and 5.',
      'number.max': 'priorityLevel must be between 1 and 5.',
    }),

  activeHoursStart: Joi.string().pattern(/^\d{2}:\d{2}(:\d{2})?$/).optional(),
  activeHoursEnd:   Joi.string().pattern(/^\d{2}:\d{2}(:\d{2})?$/).optional(),
})
  .or('contactPhone', 'contactEmail')
  .messages({ 'object.missing': 'At least one of contactPhone or contactEmail is required.' })
  .options({ allowUnknown: false });

const updateSchema = Joi.object<UpdateContactRequest>({
  contactName:      Joi.string().trim().min(2).max(100),
  contactPhone:     Joi.string().pattern(/^\+?[1-9]\d{6,14}$/).optional(),
  contactEmail:     Joi.string().email({ tlds: { allow: false } }).max(255).lowercase().trim().optional(),
  notifyVia:        Joi.array().items(Joi.string().valid('fcm', 'sms', 'email')).min(1).optional(),
  priorityLevel:    Joi.number().integer().min(1).max(5).optional()
    .messages({
      'number.min': 'priorityLevel must be between 1 and 5.',
      'number.max': 'priorityLevel must be between 1 and 5.',
    }),
  activeHoursStart: Joi.string().pattern(/^\d{2}:\d{2}(:\d{2})?$/).optional(),
  activeHoursEnd:   Joi.string().pattern(/^\d{2}:\d{2}(:\d{2})?$/).optional(),
})
  .min(1)
  .messages({ 'object.min': 'At least one field must be provided for update.' })
  .options({ allowUnknown: false });

// ── Joi middleware factory ─────────────────────────────────────

function validate(schema: Joi.Schema) {
  return (req: Parameters<typeof requireUserId>[0], _res: Response, next: NextFunction): void => {
    const { error, value } = schema.validate(req.body, { abortEarly: false });
    if (error) { next(error); return; }
    req.body = value as Record<string, unknown>;
    next();
  };
}

export const validateCreate = validate(createSchema);
export const validateUpdate = validate(updateSchema);

const prioritySchema = Joi.object<ReorderContactsRequest>({
  orderedIds: Joi.array().items(Joi.string().guid({ version: 'uuidv4' })).min(1).max(10).required()
    .messages({
      'array.min': 'At least one contact ID must be provided.',
      'array.max': 'A maximum of 10 contact IDs can be provided.',
    }),
}).options({ allowUnknown: false });

export const validatePriority = validate(prioritySchema);

interface ContactQuery {
  contactId?: string;
  limit?: string;
  [key: string]: string | string[] | undefined;
}

// ── Repo accessor ──────────────────────────────────────────────

const repo = () => AppDataSource.getRepository(TrustedContact);

// ══════════════════════════════════════════════════════════════
// GET /api/contacts
// ══════════════════════════════════════════════════════════════

export async function getContacts(
  req: TypedRequest<EmptyParams, SuccessResponse<ContactResponse[]>, Record<never, never>, ContactQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId   = requireUserId(req);
    const { contactId, limit } = req.query;

    const where: any = { userId };
    if (contactId) {
      where.id = contactId;
    }

    const findOptions: any = {
      where,
      order: { priorityLevel: 'ASC', createdAt: 'ASC' },
    };

    if (limit) {
      const parsedLimit = parseInt(limit, 10);
      if (!isNaN(parsedLimit)) {
        findOptions.take = parsedLimit;
      }
    }

    const contacts = await repo().find(findOptions);
    res.json({ success: true,
      status: 200, data: contacts } satisfies SuccessResponse<TrustedContact[]>);
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// GET /api/contacts/:id
// ══════════════════════════════════════════════════════════════

export async function getContactDetails(
  req: TypedRequest<UUIDParams, SuccessResponse<ContactResponse>, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);
    const { id } = req.params;
    const contact = await repo().findOne({ where: { id, userId } });
    if (!contact) {
      next(makeHttpError(404, 'Contact not found or does not belong to you.'));
      return;
    }
    res.json({ success: true,
      status: 200, data: contact } satisfies SuccessResponse<TrustedContact>);
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// PUT /api/contacts/priority
// ══════════════════════════════════════════════════════════════

export async function updatePriorities(
  req: TypedRequest<EmptyParams, SuccessResponse<ReorderContactsResponse>, ReorderContactsRequest, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);
    const { orderedIds } = req.body;

    const count = await AppDataSource.transaction(async (manager) => {
      // Fetch contacts belonging to the user that match these IDs
      const contacts = await manager.find(TrustedContact, {
        where: { userId, id: In(orderedIds) },
      });

      // Verify all orderedIds are valid user contacts
      if (contacts.length !== orderedIds.length) {
        throw makeHttpError(404, 'One or more contacts not found or do not belong to you.');
      }

      // Update priority levels sequentially based on order in orderedIds
      for (const contact of contacts) {
        const index = orderedIds.indexOf(contact.id);
        contact.priorityLevel = index + 1;
        await manager.save(TrustedContact, contact);
      }

      return contacts.length;
    });

    res.json({
      success: true,
      status: 201,
      data: { reordered: count },
    } satisfies SuccessResponse<ReorderContactsResponse>);
  } catch (err) {
    next(err);
  }
}

// ══════════════════════════════════════════════════════════════
// POST /api/contacts
// ══════════════════════════════════════════════════════════════

export async function postContact(
  req: TypedRequest<EmptyParams, SuccessResponse<ContactResponse>, CreateContactRequest, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);
    const r      = repo();

    // Max-10 guard
    const count = await r.countBy({ userId });
    if (count >= 10) {
      next(makeHttpError(422, 'Maximum of 10 trusted contacts per account.'));
      return;
    }

    const {
      contactName,
      contactPhone,
      contactEmail,
      notifyVia,
      priorityLevel,
      activeHoursStart,
      activeHoursEnd,
    } = req.body as CreateContactRequest;

    const contact = r.create({
      userId,
      contactName,
      contactPhone:     contactPhone     ?? null,
      contactEmail:     contactEmail     ?? null,
      notifyVia:        notifyVia        ?? ['sms'],
      priorityLevel:    priorityLevel    ?? 1,
      activeHoursStart: activeHoursStart ?? null,
      activeHoursEnd:   activeHoursEnd   ?? null,
    });
    const saved = await r.save(contact);

    res.status(201).json({ success: true, status: 201, data: saved } satisfies SuccessResponse<TrustedContact>);
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// PUT /api/contacts/:id
// ══════════════════════════════════════════════════════════════

export async function putContact(
  req: TypedRequest<UUIDParams, SuccessResponse<ContactResponse>, UpdateContactRequest, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId    = requireUserId(req);
    const { id }    = req.params;   // ← typed UUIDParams, no bracket access
    const r         = repo();

    const contact = await r.findOne({ where: { id, userId } });
    if (!contact) {
      next(makeHttpError(404, 'Contact not found or does not belong to you.'));
      return;
    }

    const {
      contactName,
      contactPhone,
      contactEmail,
      notifyVia,
      priorityLevel,
      activeHoursStart,
      activeHoursEnd,
    } = req.body as UpdateContactRequest;

    const updated = await AppDataSource.transaction(async (manager) => {
      if (contactName      !== undefined) contact.contactName      = contactName;
      if (contactPhone     !== undefined) contact.contactPhone     = contactPhone;
      if (contactEmail     !== undefined) contact.contactEmail     = contactEmail;
      if (notifyVia        !== undefined) contact.notifyVia        = notifyVia as string[];
      if (activeHoursStart !== undefined) contact.activeHoursStart = activeHoursStart;
      if (activeHoursEnd   !== undefined) contact.activeHoursEnd   = activeHoursEnd;

      if (priorityLevel !== undefined) {
        contact.priorityLevel = priorityLevel;

        // Fetch all contacts for this user (excluding soft-removed ones)
        const allContacts = await manager.find(TrustedContact, {
          where: { userId },
          order: { priorityLevel: 'ASC', createdAt: 'ASC' },
        });

        // Filter out the current contact instance
        const filtered = allContacts.filter(c => c.id !== contact.id);

        // Insert at target position based on new priorityLevel
        const targetIndex = Math.min(filtered.length, Math.max(0, priorityLevel - 1));
        filtered.splice(targetIndex, 0, contact);

        // Save all with rebalanced sequential priorities (1 to N)
        for (let i = 0; i < filtered.length; i++) {
          filtered[i].priorityLevel = i + 1;
          await manager.save(TrustedContact, filtered[i]);
        }

        return contact;
      } else {
        return await manager.save(TrustedContact, contact);
      }
    });

    res.json({ success: true,
      status: 200, data: updated } satisfies SuccessResponse<TrustedContact>);
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// DELETE /api/contacts/:id
// ══════════════════════════════════════════════════════════════

export async function deleteContact(
  req: TypedRequest<UUIDParams, void, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);
    const { id } = req.params;  // ← typed, no bracket access

    const r       = repo();
    const contact = await r.findOne({ where: { id, userId } });

    if (!contact) {
      next(makeHttpError(404, 'Contact not found or does not belong to you.'));
      return;
    }

    // TypeORM softRemove — sets deletedAt, row kept for audit
    await r.softRemove(contact);
    res.status(204).send();
  } catch (err) { next(err); }
}
