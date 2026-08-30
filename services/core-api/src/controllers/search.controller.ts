/**
 * src/controllers/search.controller.ts
 *
 * Advanced search and filtering across all entities.
 * Supports both offset and cursor-based pagination.
 */

import type { Response, NextFunction } from 'express';
import { AppDataSource } from '../config/data-source.js';
import { User } from '../entities/User.js';
import { TravelSession } from '../entities/TravelSession.js';
import { RefreshToken } from '../entities/RefreshToken.js';
import { LocationPing } from '../entities/LocationPing.js';
import { Alert } from '../entities/Alert.js';
import { TrustedContact } from '../entities/TrustedContact.js';
import { Notification } from '../entities/Notification.js';
import { parsePagination } from '../types/common/index.js';
import { uuidPattern } from '../types/common/index.js';
import { decryptPingTelemetry } from '../services/location-encryption.service.js';
import {
  parsePaginationCursor,
  applyCursorPagination,
  buildCursorMeta,
} from '../utils/pagination.js';

/**
 * GET /api/search/users
 * Admin search across all users
 */
export async function searchUsers(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { q, suspended, roleId, page, limit, sort, order, cursor, useCursor } = req.query;
    const { limit: l, skip, page: p } = parsePagination(page, limit);

    const query = AppDataSource.getRepository(User).createQueryBuilder('user');

    if (q) {
      query.where('(user.name ILIKE :q OR user.email ILIKE :q)', { q: `%${q}%` });
    }

    if (suspended !== undefined) {
      query.andWhere('user.isSuspended = :suspended', { suspended: suspended === 'true' });
    }

    if (roleId) {
      query.andWhere('user.roleId = :roleId', { roleId });
    }

    const sortField = ['name', 'email', 'createdAt', 'lastActiveAt'].includes(sort)
      ? `user.${sort}`
      : 'user.createdAt';
    const sortOrder = order === 'ASC' ? 'ASC' : 'DESC';

    // Use cursor pagination if requested
    if (useCursor === 'true') {
      const { cursor: c, limit: lim, direction } = parsePaginationCursor(req.query);
      const cursorParams = { cursor: c, limit: lim, direction, orderBy: sortField.replace('user.', '') };
      applyCursorPagination(query, cursorParams, 'id', sortField.replace('user.', ''));
      query.orderBy(sortField, sortOrder).addOrderBy('user.id', sortOrder);

      const results = await query.limit(lim + 1).getMany();
      const meta = buildCursorMeta(results, lim, direction);

      res.json({
        success: true,
        status: 200,
        data: results.slice(0, lim),
        meta,
      });
      return;
    }

    query.orderBy(sortField, sortOrder);

    const [users, total] = await query
      .skip(skip)
      .take(l)
      .getManyAndCount();

    res.json({
      success: true,
      status: 200,
      data: users,
      meta: { total, page: p, limit: l, pages: Math.ceil(total / l) },
    });
  } catch (err) { next(err); }
}

/**
 * GET /api/search/trips
 * Travel sessions with enhanced filtering
 */
export async function searchTrips(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { status, transportMode, page, limit, sort, order, from, to } = req.query;
    const { limit: l, skip, page: p } = parsePagination(page, limit);
    const userId = req.user?.id;

    const query = AppDataSource.getRepository(TravelSession)
      .createQueryBuilder('session')
      .leftJoinAndSelect('session.route', 'route')
      .where('session.userId = :userId', { userId });

    if (status) {
      query.andWhere('session.status = :status', { status });
    }

    if (transportMode) {
      query.andWhere('session.transportMode = :transportMode', { transportMode });
    }

    if (from) {
      query.andWhere('session.startedAt >= :from', { from: new Date(from) });
    }

    if (to) {
      query.andWhere('session.startedAt <= :to', { to: new Date(to) });
    }

    const sortField = ['startedAt', 'expectedEndAt', 'endedAt', 'lastPingAt'].includes(sort)
      ? `session.${sort}`
      : 'session.startedAt';
    const sortOrder = order === 'ASC' ? 'ASC' : 'DESC';

    query.orderBy(sortField, sortOrder);

    const [trips, total] = await query
      .skip(skip)
      .take(l)
      .getManyAndCount();

    res.json({
      success: true,
      status: 200,
      data: trips.map(t => ({
        id: t.id,
        status: t.status,
        transportMode: t.transportMode,
        originAddress: t.route?.originAddress,
        destAddress: t.route?.destAddress,
        startedAt: t.startedAt?.toISOString(),
        endedAt: t.endedAt?.toISOString(),
        escalationLevel: t.escalationLevel,
      })),
      meta: { total, page: p, limit: l, pages: Math.ceil(total / l) },
    });
  } catch (err) { next(err); }
}

/**
 * GET /api/search/devices
 * Refresh tokens / active sessions
 */
export async function searchDevices(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { userId, isRevoked, q, page, limit, sort, order } = req.query;
    const { limit: l, skip, page: p } = parsePagination(page, limit);

    const query = AppDataSource.getRepository(RefreshToken).createQueryBuilder('token');

    if (userId) {
      query.where('token.userId = :userId', { userId });
    }

    if (isRevoked !== undefined) {
      query.andWhere('token.isRevoked = :isRevoked', { isRevoked: isRevoked === 'true' });
    }

    if (q) {
      query.andWhere('(token.deviceInfo ILIKE :q OR token.ipAddress ILIKE :q)', { q: `%${q}%` });
    }

    const sortField = ['createdAt', 'expiresAt', 'lastUsedAt'].includes(sort)
      ? `token.${sort}`
      : 'token.createdAt';
    const sortOrder = order === 'ASC' ? 'ASC' : 'DESC';

    query.orderBy(sortField, sortOrder);

    const [devices, total] = await query
      .skip(skip)
      .take(l)
      .getManyAndCount();

    res.json({
      success: true,
      status: 200,
      data: devices.map(d => ({
        id: d.id,
        deviceInfo: d.deviceInfo,
        ipAddress: d.ipAddress,
        isRevoked: d.isRevoked,
        createdAt: d.createdAt?.toISOString(),
        expiresAt: d.expiresAt?.toISOString(),
      })),
      meta: { total, page: p, limit: l, pages: Math.ceil(total / l) },
    });
  } catch (err) { next(err); }
}

/**
 * GET /api/search/locations
 * Location pings with geospatial & time filtering
 */
export async function searchLocations(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { sessionId, userId, startTime, endTime, page, limit, sort, order } = req.query;
    const { limit: l, skip, page: p } = parsePagination(page, limit);

    const query = AppDataSource.getRepository(LocationPing).createQueryBuilder('ping');

    if (sessionId) {
      query.where('ping.sessionId = :sessionId', { sessionId });
    }

    if (userId) {
      const sessions = await AppDataSource.getRepository(TravelSession).find({
        where: { userId },
        select: { id: true },
      });
      const sessionIds = sessions.map((s) => s.id);
      if (sessionIds.length > 0) {
        query.andWhere('ping.sessionId IN (:...sessionIds)', { sessionIds });
      } else {
        query.andWhere('1 = 0');
      }
    }

    if (startTime) {
      query.andWhere('ping.pingedAt >= :startTime', { startTime });
    }

    if (endTime) {
      query.andWhere('ping.pingedAt <= :endTime', { endTime });
    }

    const sortField = 'ping.pingedAt';
    const sortOrder = order === 'ASC' ? 'ASC' : 'DESC';

    query.orderBy(sortField, sortOrder);

    const [pings, total] = await query
      .skip(skip)
      .take(l)
      .getManyAndCount();

    res.json({
      success: true,
      status: 200,
      data: pings.map((ping) => ({
        id: ping.id,
        sessionId: ping.sessionId,
        ...decryptPingTelemetry(ping),
        pingedAt: ping.pingedAt,
      })),
      meta: { total, page: p, limit: l, pages: Math.ceil(total / l) },
    });
  } catch (err) { next(err); }
}

/**
 * GET /api/search/global
 * Cross-entity search
 */
export async function globalSearch(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { q, type } = req.query;
    const limit = Math.min(parseInt(req.query.limit as string ?? '10', 10), 50);

    if (!q || q.length < 2) {
      res.json({
        success: true,
        status: 200,
        data: { alerts: [], sessions: [], contacts: [] },
      });
      return;
    }

    const searchPattern = `%${q}%`;
    const results: Record<string, unknown[]> = {};

    if (!type || type === 'alerts') {
      const alerts = await AppDataSource.getRepository(Alert)
        .createQueryBuilder('alert')
        .where('(alert.sosMessage ILIKE :q OR alert.resolutionNote ILIKE :q)', { q: searchPattern })
        .limit(limit)
        .getMany();
      results.alerts = alerts;
    }

    if (!type || type === 'trips' || !type) {
      const sessions = await AppDataSource.getRepository(TravelSession)
        .createQueryBuilder('session')
        .leftJoin('session.route', 'route')
        .where('(route.originAddress ILIKE :q OR route.destAddress ILIKE :q)', { q: searchPattern })
        .limit(limit)
        .getMany();
      results.sessions = sessions;
    }

    if (!type || type === 'contacts') {
      const contacts = await AppDataSource.getRepository(TrustedContact)
        .createQueryBuilder('contact')
        .where('(contact.name ILIKE :q OR contact.contactEmail ILIKE :q)', { q: searchPattern })
        .limit(limit)
        .getMany();
      results.contacts = contacts;
    }

    res.json({
      success: true,
      status: 200,
      data: results,
      meta: { query: q, searchedAt: new Date().toISOString() },
    });
  } catch (err) { next(err); }
}

/**
 * GET /api/search/analytics
 * Aggregated user statistics
 */
export async function searchAnalytics(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user?.id;
    const { from, to } = req.query;

    const fromDate = from ? new Date(from as string) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const toDate = to ? new Date(to as string) : new Date();

    const whereClause = userId ? 'session.userId = :userId' : '1=1';
    const params = userId ? { userId, from: fromDate, to: toDate } : { from: fromDate, to: toDate };

    const [
      sessionStats,
      alertStats,
    ] = await Promise.all([
      AppDataSource.getRepository(TravelSession)
        .createQueryBuilder('session')
        .select('session.status', 'status')
        .addSelect('COUNT(*)', 'count')
        .addSelect('AVG(EXTRACT(EPOCH FROM (COALESCE(endedAt, CURRENT_TIMESTAMP) - startedAt)))', 'avgDurationS')
        .where(whereClause)
        .andWhere('session.startedAt BETWEEN :from AND :to', { from: fromDate, to: toDate })
        .groupBy('session.status')
        .getRawMany(),

      AppDataSource.getRepository(Alert)
        .createQueryBuilder('alert')
        .select('alert.alertType', 'type')
        .addSelect('alert.severity', 'severity')
        .addSelect('COUNT(*)', 'count')
        .where(userId ? 'alert.userId = :userId' : '1=1')
        .andWhere('alert.createdAt BETWEEN :from AND :to', { from: fromDate, to: toDate })
        .groupBy('alert.alertType')
        .addGroupBy('alert.severity')
        .getRawMany(),
    ]);

    res.json({
      success: true,
      status: 200,
      data: {
        period: { from: fromDate.toISOString(), to: toDate.toISOString() },
        sessions: sessionStats,
        alerts: alertStats,
      },
    });
  } catch (err) { next(err); }
}
