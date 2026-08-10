import type { Response, NextFunction } from 'express';
import Joi from 'joi';
import { AppDataSource } from '../config/data-source.js';
import { Notification, type NotificationType } from '../entities/Notification.js';
import { queueNotification } from '../jobs/queues.js';
import { makeHttpError, requireUserId, parsePagination } from '../types/common/index.js';

// Joi schemas
const createNotificationSchema = Joi.object({
  userId: Joi.string().uuid().required(),
  type: Joi.string().valid('EMAIL', 'SMS', 'PUSH', 'IN_APP').required(),
  title: Joi.string().max(255).required(),
  message: Joi.string().required(),
  metadata: Joi.object().optional(),
}).options({ allowUnknown: false });

/**
 * GET /api/notifications (paginated)
 */
export async function listNotifications(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = requireUserId(req);
    const { page, limit } = req.query;
    const { limit: l, skip, page: p } = parsePagination(page, limit);

    const repo = AppDataSource.getRepository(Notification);
    const [notifications, total] = await repo.findAndCount({
      where: { userId },
      order: { createdAt: 'DESC' },
      skip,
      take: l,
    });

    res.json({
      success: true,
      status: 202,
      data: notifications,
      meta: { total, page: p, limit: l, pages: Math.ceil(total / l) },
    });
  } catch (err) { next(err); }
}

/**
 * POST /api/notifications
 */
export async function createNotification(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { error, value } = createNotificationSchema.validate(req.body, { abortEarly: false });
    if (error) { next(error); return; }

    const { userId, type, title, message, metadata } = value;

    // Enqueue the notification using BullMQ
    await queueNotification(userId, type as NotificationType, title, message, metadata);

    res.status(202).json({ success: true, status: 202,
      message: 'Notification task accepted and queued.',
    });
  } catch (err) { next(err); }
}

/**
 * PATCH /api/notifications/:id/read
 */
export async function readNotification(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const userId = requireUserId(req);
    const repo = AppDataSource.getRepository(Notification);

    const notification = await repo.findOne({ where: { id, userId } });
    if (!notification) {
      next(makeHttpError(404, 'Notification not found.'));
      return;
    }

    notification.isRead = true;
    notification.readAt = new Date();
    await repo.save(notification);

    res.json({
      success: true,
      status: 200,
      data: notification,
    });
  } catch (err) { next(err); }
}
