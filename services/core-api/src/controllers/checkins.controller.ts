/**
 * src/controllers/checkins.controller.ts
 *
 * Fully typed scheduled check-ins — dead-man's switch.
 * TypedRequest<P, Res, Body, Query> on every handler.
 */

import type { Response, NextFunction } from 'express';
import { In } from 'typeorm';
import type { TypedRequest } from '../types/common/index.js';
import { makeHttpError, requireUserId, parsePagination } from '../types/common/index.js';

import type {
  CreateCheckinRequest,
  CheckinResponse,
  CheckinActionResponse,
  SuccessResponse,
  PaginatedResponse,
  EmptyParams,
  EmptyQuery,
  UUIDParams,
  CheckinListQuery,
} from '@saferoam/shared';

import { AppDataSource }    from '../config/data-source.js';
import { ScheduledCheckin } from '../entities/ScheduledCheckin.js';
import { TrustedContact }   from '../entities/TrustedContact.js';
import { createCheckinSchema } from '../validators/auxiliary.validator.js';

const repo = () => AppDataSource.getRepository(ScheduledCheckin);

// ── GET /api/checkins ──────────────────────────────────────────

export async function getCheckins(
  req: TypedRequest<EmptyParams, PaginatedResponse<CheckinResponse>, Record<never, never>, CheckinListQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId   = requireUserId(req);
    const { page, limit, status } = req.query;
    const { page: p, limit: l, skip } = parsePagination(page, limit, 50);

    const whereClause: any = { userId };
    if (status) {
      whereClause.status = status;
    }

    const [checkins, total] = await repo().findAndCount({
      where: whereClause,
      order: { deadline: 'ASC' },
      take: l,
      skip,
    });

    const body: PaginatedResponse<CheckinResponse> = {
      success: true,
      status: 200,
      data: checkins as unknown as CheckinResponse[],
      meta: { total, page: p, limit: l, pages: Math.ceil(total / l) },
    };
    res.json(body);
  } catch (err) { next(err); }
}

// ── POST /api/checkins ─────────────────────────────────────────

export async function createCheckin(
  req: TypedRequest<EmptyParams, SuccessResponse<CheckinResponse>, CreateCheckinRequest, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { error, value } = createCheckinSchema.validate(req.body, { abortEarly: false });
    if (error) { next(error); return; }

    const userId = requireUserId(req);
    const { deadline, message, contactIds } = value as CreateCheckinRequest;

    // Edge case: deadline must be in the future (Joi validates, but double-check)
    if (new Date(deadline) <= new Date()) {
      next(makeHttpError(422, 'Deadline must be in the future.'));
      return;
    }

    // Validate that all contactIds belong to the user
    if (contactIds && contactIds.length > 0) {
      const contactRepo = AppDataSource.getRepository(TrustedContact);
      const userContactsCount = await contactRepo.count({
        where: {
          userId,
          id: In(contactIds),
        },
      });
      if (userContactsCount !== contactIds.length) {
        next(makeHttpError(422, 'One or more contact IDs are invalid or do not belong to you.'));
        return;
      }
    }

    const r       = repo();
    const checkin = r.create({
      userId,
      deadline:   new Date(deadline),
      message:    message    ?? null,
      contactIds: contactIds ?? null,
      status:     'pending',
    });
    const saved = await r.save(checkin);
    res.status(201).json({ success: true, status: 201, data: saved } satisfies SuccessResponse<ScheduledCheckin>);
  } catch (err) { next(err); }
}

// ── POST /api/checkins/:id/confirm ─────────────────────────────

export async function confirmCheckin(
  req: TypedRequest<UUIDParams, SuccessResponse<CheckinActionResponse>, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);
    const { id } = req.params;   // ← typed UUIDParams

    const r       = repo();
    const checkin = await r.findOne({ where: { id, userId } });
    if (!checkin) { next(makeHttpError(404, 'Check-in not found.')); return; }

    if (checkin.status !== 'pending' && checkin.status !== 'reminded') {
      next(makeHttpError(409, `Cannot confirm a check-in with status '${checkin.status}'.`));
      return;
    }

    await r.update({ id }, { status: 'confirmed', confirmedAt: new Date() });

    const body: SuccessResponse<CheckinActionResponse> = {
      success: true,
      status: 200,
      data:    { checkinId: id, status: 'confirmed' },
    };
    res.json(body);
  } catch (err) { next(err); }
}

// ── POST /api/checkins/:id/cancel ──────────────────────────────

export async function cancelCheckin(
  req: TypedRequest<UUIDParams, SuccessResponse<CheckinActionResponse>, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);
    const { id } = req.params;   // ← typed UUIDParams

    const r       = repo();
    const checkin = await r.findOne({ where: { id, userId } });
    if (!checkin) { next(makeHttpError(404, 'Check-in not found.')); return; }

    if (checkin.status === 'confirmed' || checkin.status === 'cancelled') {
      next(makeHttpError(409, `Cannot cancel a check-in with status '${checkin.status}'.`));
      return;
    }

    await r.update({ id }, { status: 'cancelled' });

    const body: SuccessResponse<CheckinActionResponse> = {
      success: true,
      status: 200,
      data:    { checkinId: id, status: 'cancelled' },
    };
    res.json(body);
  } catch (err) { next(err); }
}
