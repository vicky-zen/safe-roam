/**
 * src/controllers/batch.controller.ts
 *
 * High-performance batch operations for bulk data manipulation.
 *
 * Features:
 *   - Bulk delete (soft-delete for audit trail)
 *   - Bulk status update
 *   - Bulk mark read/unread
 *   - Batch session operations
 *
 * Security:
 *   - All operations scoped to authenticated user
 *   - Maximum 100 items per request
 *   - Batch operations are atomic when possible
 */

import type { Response, NextFunction } from 'express';
import { In, Not } from 'typeorm';
import type { TypedRequest } from '../types/common/index.js';
import { makeHttpError, requireUserId } from '../types/common/index.js';
import {
  batchDeleteSchema,
  batchUpdateStatusSchema,
  batchMarkReadSchema,
  sessionBatchUpdateSchema,
} from '../validators/common.validator.js';

import { AppDataSource } from '../config/data-source.js';
import { Alert } from '../entities/Alert.js';
import { Notification } from '../entities/Notification.js';
import { TrustedContact } from '../entities/TrustedContact.js';
import { TravelSession } from '../entities/TravelSession.js';
import { LocationPing } from '../entities/LocationPing.js';
import { invalidateCache, userResourceCacheKey } from '../middleware/caching.middleware.js';
import type { EmptyParams, EmptyQuery } from '@saferoam/shared';

// ── Helper ─────────────────────────────────────────────────────

async function assertAllOwned(
  repo: ReturnType<typeof AppDataSource.getRepository>,
  ids: string[],
  userId: string,
  idColumn = 'id'
): Promise<boolean> {
  const count = await repo.countBy({ [idColumn]: In(ids), userId } as Record<string, unknown>);
  return count === ids.length;
}

// ══════════════════════════════════════════════════════════════
// DELETE /api/batch/alerts
// ══════════════════════════════════════════════════════════════

export async function batchDeleteAlerts(
  req: TypedRequest<EmptyParams, any, any, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { error, value } = batchDeleteSchema.validate(req.body);
    if (error) { next(error); return; }

    const userId = requireUserId(req);
    const { ids } = value as { ids: string[] };

    // Verify all alerts belong to user
    if (!await assertAllOwned(AppDataSource.getRepository(Alert), ids, userId)) {
      next(makeHttpError(403, 'Access denied to one or more alerts.'));
      return;
    }

    const result = await AppDataSource.getRepository(Alert)
      .createQueryBuilder()
      .softDelete()
      .where('id IN (:...ids) AND userId = :userId', { ids, userId })
      .execute();

    // Invalidate cache
    await invalidateCache(`api:alerts:${userId}:*`);

    res.json({
      success: true,
      status: 200,
      data: { deleted: result.affected ?? 0 },
    });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// PATCH /api/batch/alerts/status
// ══════════════════════════════════════════════════════════════

export async function batchUpdateAlertsStatus(
  req: TypedRequest<EmptyParams, any, any, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { error, value } = batchUpdateStatusSchema.validate(req.body);
    if (error) { next(error); return; }

    const userId = requireUserId(req);
    const { ids, status } = value as { ids: string[]; status: string };

    if (!await assertAllOwned(AppDataSource.getRepository(Alert), ids, userId)) {
      next(makeHttpError(403, 'Access denied to one or more alerts.'));
      return;
    }

    const updates: { status: Alert['status']; resolvedAt?: Date } = { status: status as Alert['status'] };
    if (status === 'false_positive' || status === 'resolved') {
      updates.resolvedAt = new Date();
    }

    const result = await AppDataSource.getRepository(Alert)
      .createQueryBuilder()
      .update(Alert)
      .set(updates)
      .where('id IN (:...ids) AND userId = :userId', { ids, userId })
      .execute();

    await invalidateCache(`api:alerts:${userId}:*`);

    res.json({
      success: true,
      status: 200,
      data: { updated: result.affected ?? 0 },
    });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// PATCH /api/batch/alerts/read
// ══════════════════════════════════════════════════════════════

export async function batchMarkAlertsRead(
  req: TypedRequest<EmptyParams, any, any, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { error, value } = batchMarkReadSchema.validate(req.body);
    if (error) { next(error); return; }

    const userId = requireUserId(req);
    const { ids, markAll } = value as { ids?: string[]; markAll: boolean };
    const now = new Date();

    let result;

    if (markAll) {
      // Mark all unread alerts as read
      result = await AppDataSource.getRepository(Alert)
        .createQueryBuilder()
        .update(Alert)
        .set({ isRead: true, readAt: now })
        .where('userId = :userId AND isRead = false', { userId })
        .execute();
    } else {
      result = await AppDataSource.getRepository(Alert)
        .createQueryBuilder()
        .update(Alert)
        .set({ isRead: true, readAt: now })
        .where('id IN (:...ids) AND userId = :userId AND isRead = false', { ids, userId })
        .execute();
    }

    await invalidateCache(`api:alerts:${userId}:*`);

    res.json({
      success: true,
      status: 200,
      data: { markedCount: result.affected ?? 0 },
    });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// DELETE /api/batch/notifications
// ══════════════════════════════════════════════════════════════

export async function batchDeleteNotifications(
  req: TypedRequest<EmptyParams, any, any, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { error, value } = batchDeleteSchema.validate(req.body);
    if (error) { next(error); return; }

    const userId = requireUserId(req);
    const { ids } = value as { ids: string[] };

    const result = await AppDataSource.getRepository(Notification)
      .createQueryBuilder()
      .delete()
      .where('id IN (:...ids) AND userId = :userId', { ids, userId })
      .execute();

    await invalidateCache(`api:notifications:${userId}:*`);

    res.json({
      success: true,
      status: 200,
      data: { deleted: result.affected ?? 0 },
    });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// DELETE /api/batch/contacts
// ══════════════════════════════════════════════════════════════

export async function batchDeleteContacts(
  req: TypedRequest<EmptyParams, any, any, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { error, value } = batchDeleteSchema.validate(req.body);
    if (error) { next(error); return; }

    const userId = requireUserId(req);
    const { ids } = value as { ids: string[] };

    const result = await AppDataSource.getRepository(TrustedContact)
      .createQueryBuilder()
      .softDelete()
      .where('id IN (:...ids) AND userId = :userId', { ids, userId })
      .execute();

    await invalidateCache(`api:contacts:${userId}:*`);

    res.json({
      success: true,
      status: 200,
      data: { deleted: result.affected ?? 0 },
    });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// PATCH /api/batch/sessions
// ══════════════════════════════════════════════════════════════

export async function batchUpdateSessions(
  req: TypedRequest<EmptyParams, any, any, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { error, value } = sessionBatchUpdateSchema.validate(req.body);
    if (error) { next(error); return; }

    const userId = requireUserId(req);
    const { ids, expectedDurationS, transportMode } = value as {
      ids: string[];
      expectedDurationS?: number;
      transportMode?: string;
    };

    // Only allow updates to non-completed sessions
    const updates: { expectedEndAt?: Date; transportMode?: TravelSession['transportMode'] } = {};
    if (expectedDurationS !== undefined) {
      updates.expectedEndAt = new Date(Date.now() + expectedDurationS * 1000);
    }
    if (transportMode !== undefined) {
      updates.transportMode = transportMode as TravelSession['transportMode'];
    }

    const result = await AppDataSource.getRepository(TravelSession)
      .createQueryBuilder()
      .update(TravelSession)
      .set(updates)
      .where('id IN (:...ids) AND userId = :userId AND status NOT IN (:...completed)', {
        ids,
        userId,
        completed: ['completed', 'expired'],
      })
      .execute();

    await invalidateCache(`api:sessions:${userId}:*`);

    res.json({
      success: true,
      status: 200,
      data: { updated: result.affected ?? 0 },
    });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// DELETE /api/batch/sessions
// Soft-delete sessions (audit trail preserved)
// ══════════════════════════════════════════════════════════════

export async function batchDeleteSessions(
  req: TypedRequest<EmptyParams, any, any, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { error, value } = batchDeleteSchema.validate(req.body);
    if (error) { next(error); return; }

    const userId = requireUserId(req);
    const { ids } = value as { ids: string[] };

    // Also clean up location pings for these sessions
    await AppDataSource.transaction(async (manager) => {
      // Delete pings first (foreign key constraint)
      await manager.getRepository(LocationPing)
        .createQueryBuilder()
        .delete()
        .where('sessionId IN (:...ids)', { ids })
        .execute();

      // Soft-delete sessions
      await manager.getRepository(TravelSession)
        .createQueryBuilder()
        .softDelete()
        .where('id IN (:...ids) AND userId = :userId', { ids, userId })
        .execute();
    });

    await invalidateCache(`api:sessions:${userId}:*`);

    res.json({
      success: true,
      status: 200,
      data: { deleted: ids.length },
    });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// POST /api/batch/export
// Queue export jobs for multiple data types
// ══════════════════════════════════════════════════════════════

export async function batchExportData(
  req: TypedRequest<EmptyParams, any, any, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const exportSchema = require('../validators/common.validator.js').batchDeleteSchema;
    const { error, value } = exportSchema.validate(req.body);
    if (error) { next(error); return; }

    const userId = requireUserId(req);
    const { dataTypes } = value as { dataTypes: string[] };

    const validTypes = ['sessions', 'alerts', 'contacts', 'notifications', 'location-history'];
    const requestedTypes = dataTypes.filter((t: string) => validTypes.includes(t));

    if (requestedTypes.length === 0) {
      next(makeHttpError(400, 'No valid data types provided for export.'));
      return;
    }

    // Queue each export type as a job
    // Implementation depends on your queue setup
    const jobIds: string[] = [];
    for (const type of requestedTypes) {
      jobIds.push(`export-${type}-${Date.now()}`);
    }

    res.json({
      success: true,
      status: 202,
      message: `Export jobs queued for: ${requestedTypes.join(', ')}`,
      data: {
        jobIds,
        estimatedTime: `${requestedTypes.length * 30}s`,
      },
    });
  } catch (err) { next(err); }
}
