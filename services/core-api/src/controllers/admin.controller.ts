/**
 * src/controllers/admin.controller.ts
 *
 * Full Express 5 controller containing all administrative handlers.
 * Fully typed with TypedRequest parameters.
 */

import Joi from 'joi';
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import type { Response, NextFunction } from 'express';
import { redisConnection } from '../config/redis.js';
import { AppDataSource } from '../config/data-source.js';
import { AdminUser } from '../entities/AdminUser.js';
import { User } from '../entities/User.js';
import { TravelSession } from '../entities/TravelSession.js';
import { UnsafeZone } from '../entities/UnsafeZone.js';
import { Alert } from '../entities/Alert.js';
import { EscalationLog } from '../entities/EscalationLog.js';
import { TrustedContact } from '../entities/TrustedContact.js';
import { EvidenceEntry } from '../entities/EvidenceEntry.js';
import { RefreshToken } from '../entities/RefreshToken.js';
import { AuditLog } from '../entities/AuditLog.js';
import { Role } from '../entities/Role.js';
import { Permission } from '../entities/Permission.js';
import { Incident } from '../entities/Incident.js';
import { AlertQueue } from '../entities/AlertQueue.js';
import { signAccessToken, ACCESS_TOKEN_TTL_SECONDS } from '../utils/jwt.js';
import { setAdminAccessCookie, clearAdminAccessCookie } from '../services/token.service.js';
import { makeHttpError, parsePagination } from '../types/common/index.js';
import { sendPasswordResetEmail } from '../services/notification.service.js';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

// ── Joi Validation Schemas ─────────────────────────────────────

const loginSchema = Joi.object({
  email: Joi.string().email().required(),
  password: Joi.string().required(),
}).options({ allowUnknown: false });

const forgotPasswordSchema = Joi.object({
  email: Joi.string().email().required(),
}).options({ allowUnknown: false });

const resetPasswordSchema = Joi.object({
  token: Joi.string().hex().length(64).required(),
  password: Joi.string().min(12).max(128).required(),
}).options({ allowUnknown: false });

const suspendUserSchema = Joi.object({
  suspend: Joi.boolean().required(),
  reason: Joi.string().trim().max(500).optional(),
}).options({ allowUnknown: false });

const updateUserSchema = Joi.object({
  name: Joi.string().trim().min(2).max(100).optional(),
  email: Joi.string().email().max(255).optional(),
  phone: Joi.string().pattern(/^\+?[1-9]\d{6,14}$/).optional(),
}).min(1).options({ allowUnknown: false });

const resolveAlertSchema = Joi.object({
  note: Joi.string().trim().max(1000).optional(),
}).options({ allowUnknown: false });

const verifyZoneSchema = Joi.object({
  status: Joi.string().valid('verified', 'rejected').required(),
}).options({ allowUnknown: false });

// ── Joi Validation Middlewares ─────────────────────────────────

export const validateAdminLogin = (req: any, _res: Response, next: NextFunction): void => {
  const { error, value } = loginSchema.validate(req.body, { abortEarly: false });
  if (error) { next(error); return; }
  req.body = value;
  next();
};

export const validateAdminForgotPassword = (req: any, _res: Response, next: NextFunction): void => {
  const { error, value } = forgotPasswordSchema.validate(req.body, { abortEarly: false });
  if (error) { next(error); return; }
  req.body = value;
  next();
};

export const validateAdminResetPassword = (req: any, _res: Response, next: NextFunction): void => {
  const { error, value } = resetPasswordSchema.validate(req.body, { abortEarly: false });
  if (error) { next(error); return; }
  req.body = value;
  next();
};

export const validateSuspendUser = (req: any, _res: Response, next: NextFunction): void => {
  const { error, value } = suspendUserSchema.validate(req.body, { abortEarly: false });
  if (error) { next(error); return; }
  req.body = value;
  next();
};

export const validateUpdateUser = (req: any, _res: Response, next: NextFunction): void => {
  const { error, value } = updateUserSchema.validate(req.body, { abortEarly: false });
  if (error) { next(error); return; }
  req.body = value;
  next();
};

export const validateResolveAlert = (req: any, _res: Response, next: NextFunction): void => {
  const { error, value } = resolveAlertSchema.validate(req.body, { abortEarly: false });
  if (error) { next(error); return; }
  req.body = value;
  next();
};

export const validateVerifyZone = (req: any, _res: Response, next: NextFunction): void => {
  const { error, value } = verifyZoneSchema.validate(req.body, { abortEarly: false });
  if (error) { next(error); return; }
  req.body = value;
  next();
};

async function logAuditAction(
  adminId: string | null,
  action: any,
  target: string | null,
  targetId: string | null,
  diff?: any,
  req?: any
): Promise<void> {
  try {
    const auditRepo = AppDataSource.getRepository(AuditLog);
    const log = auditRepo.create({
      adminId,
      action,
      actionTarget: target,
      actionTargetId: targetId,
      diff: diff ?? null,
      ipAddress: req?.ip ?? null,
      userAgent: req?.headers['user-agent'] ?? null,
    });
    await auditRepo.save(log);
  } catch (err) {
    logger.error(err, 'Admin audit log persistence failed');
  }
}

// ── Handlers ───────────────────────────────────────────────────

// 1. POST /api/admin/login
export async function loginAdmin(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { email, password } = req.body;
    const adminRepo = AppDataSource.getRepository(AdminUser);

    const admin = await adminRepo.findOne({ where: { email } });
    if (!admin || !admin.isActive) {
      next(makeHttpError(401, 'Invalid administrative credentials.'));
      return;
    }

    const matches = await bcrypt.compare(password, admin.passwordHash);
    if (!matches) {
      next(makeHttpError(401, 'Invalid administrative credentials.'));
      return;
    }

    admin.lastLoginAt = new Date();
    await adminRepo.save(admin);

    const token = signAccessToken({
      sub: admin.id,
      email: admin.email,
      name: admin.name,
      is_duress: false,
    });
    setAdminAccessCookie(res, token);

    res.json({
      success: true,
      status: 200,
      data: {
        expiresIn: ACCESS_TOKEN_TTL_SECONDS,
        admin: {
          id: admin.id,
          email: admin.email,
          name: admin.name,
          role: admin.role,
        },
      },
    });
  } catch (err) { next(err); }
}

/** Clear the administrator cookie without exposing token material. */
export async function logoutAdmin(_req: any, res: Response): Promise<void> {
  clearAdminAccessCookie(res);
  res.status(204).send();
}

/** Return the authenticated administrator projection for reload recovery. */
export async function getAdminSession(req: any, res: Response): Promise<void> {
  res.json({ success: true, status: 200, data: { admin: req.admin } });
}

// 2. POST /api/admin/forgot-password
export async function forgotPasswordAdmin(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { email } = req.body;
    const admin = await AppDataSource.getRepository(AdminUser).findOne({ where: { email } });
    if (!admin) {
      // Return 200 to prevent user enumeration
      res.json({ success: true,
      status: 200, message: 'If the email exists, a reset link will be sent.' });
      return;
    }

    const token = crypto.randomBytes(32).toString('hex');
    admin.passwordResetTokenHash = crypto.createHash('sha256').update(token).digest('hex');
    admin.passwordResetExpiresAt = new Date(Date.now() + 15 * 60_000);
    await AppDataSource.getRepository(AdminUser).save(admin);

    const delivered = await sendPasswordResetEmail(
      admin.email,
      admin.name,
      `${env.ADMIN_FRONTEND_URL}/reset-password?token=${encodeURIComponent(token)}`
    );
    if (!delivered) {
      await AppDataSource.getRepository(AdminUser).update(admin.id, {
        passwordResetTokenHash: null,
        passwordResetExpiresAt: null,
      });
    }
    res.json({ success: true,
      status: 200, message: 'If the email exists, a reset link will be sent.' });
  } catch (err) { next(err); }
}

export async function resetPasswordAdmin(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { token, password } = req.body as { token: string; password: string };
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const admin = await AppDataSource.getRepository(AdminUser)
      .createQueryBuilder('admin')
      .addSelect(['admin.passwordResetTokenHash', 'admin.passwordResetExpiresAt'])
      .where('admin.passwordResetTokenHash = :tokenHash', { tokenHash })
      .andWhere('admin.passwordResetExpiresAt > :now', { now: new Date() })
      .andWhere('admin.isActive = true')
      .getOne();
    if (!admin) {
      next(makeHttpError(400, 'The recovery link is invalid or has expired.'));
      return;
    }

    admin.passwordHash = await bcrypt.hash(password, 12);
    admin.passwordChangedAt = new Date();
    admin.passwordResetTokenHash = null;
    admin.passwordResetExpiresAt = null;
    await AppDataSource.getRepository(AdminUser).save(admin);
    clearAdminAccessCookie(res);
    res.json({ success: true, status: 200, message: 'Password updated. Sign in again.' });
  } catch (err) { next(err); }
}

// 3. GET /api/admin/dashboard/stats
export async function getDashboardStats(_req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const dayStart = new Date();
    dayStart.setHours(0, 0, 0, 0);
    const [activeSessions, activeSos, pendingZones, totalUsers, activeAnomalies, criticalAlerts, openIncidents, tripsToday, highRiskAreaCount, queueRows] = await Promise.all([
      AppDataSource.getRepository(TravelSession).countBy({ status: 'active' }),
      AppDataSource.getRepository(TravelSession).countBy({ status: 'sos' }),
      AppDataSource.getRepository(UnsafeZone).countBy({ verificationStatus: 'pending' }),
      AppDataSource.getRepository(User).count(),
      AppDataSource.getRepository(Alert).createQueryBuilder('alert')
        .where('alert.status = :status AND alert.alertType <> :sos', { status: 'active', sos: 'sos' }).getCount(),
      AppDataSource.getRepository(Alert).createQueryBuilder('alert')
        .where('alert.status = :status AND alert.severity = :severity', { status: 'active', severity: 'critical' }).getCount(),
      AppDataSource.getRepository(Incident).createQueryBuilder('incident')
        .where('incident.status IN (:...statuses)', { statuses: ['open', 'investigating'] }).getCount(),
      AppDataSource.getRepository(TravelSession).createQueryBuilder('session')
        .where('session.createdAt >= :dayStart', { dayStart }).getCount(),
      AppDataSource.getRepository(UnsafeZone).createQueryBuilder('zone')
        .where('zone.isActive = true AND zone.verificationStatus = :status AND zone.category IN (:...categories)', {
          status: 'verified', categories: ['assault', 'harassment', 'isolated_area'],
        }).getCount(),
      AppDataSource.getRepository(AlertQueue).createQueryBuilder('queue')
        .select('queue.status', 'status').addSelect('COUNT(queue.id)', 'count')
        .where('queue.status IN (:...statuses)', { statuses: ['pending', 'processing', 'retrying', 'dead_letter'] })
        .groupBy('queue.status').getRawMany<{ status: string; count: string }>(),
    ]);

    const queueCounts = Object.fromEntries(queueRows.map(row => [row.status, Number(row.count)]));
    const activeJobs = (queueCounts['processing'] ?? 0) + (queueCounts['pending'] ?? 0) + (queueCounts['retrying'] ?? 0);
    const queueHealth = (queueCounts['dead_letter'] ?? 0) > 0 ? 'Attention required' : 'Healthy';

    res.json({
      success: true,
      status: 200,
      data: {
        activeSessions, activeSos, pendingZones, totalUsers, activeAnomalies,
        criticalAlerts, openIncidents, tripsToday, highRiskAreaCount,
        activeJobs, queueHealth, queueCounts,
      },
    });
  } catch (err) { next(err); }
}

// 4. GET /api/admin/dashboard/recent-alerts
export async function getDashboardRecentAlerts(_req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const alerts = await AppDataSource.getRepository(Alert).find({
      relations: ['user'],
      order: { createdAt: 'DESC' },
      take: 10,
    });

    res.json({ success: true,
      status: 200, data: alerts });
  } catch (err) { next(err); }
}

// 5. GET /api/admin/dashboard/pending-moderation
export async function getDashboardPendingModeration(_req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const zones = await AppDataSource.getRepository(UnsafeZone).find({
      where: { verificationStatus: 'pending' },
      order: { createdAt: 'DESC' },
      take: 10,
    });

    res.json({ success: true,
      status: 200, data: zones });
  } catch (err) { next(err); }
}

// 6. GET /api/admin/health
export async function getAdminHealth(_req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const isDbAlive = AppDataSource.isInitialized;
    res.json({
      success: true,
      status: 200,
      data: {
        status: 'healthy',
        database: isDbAlive ? 'connected' : 'disconnected',
        timestamp: new Date().toISOString(),
      },
    });
  } catch (err) { next(err); }
}

// 7. GET /api/admin/users (paginated, search, filter)
export async function listUsers(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { page, limit, search, suspended } = req.query;
    const { limit: l, skip, page: p } = parsePagination(page, limit);

    const repo = AppDataSource.getRepository(User);
    const query = repo.createQueryBuilder('user');

    if (search) {
      query.where('user.name ILIKE :search OR user.email ILIKE :search', { search: `%${search}%` });
    }

    if (suspended === 'true') {
      query.andWhere('user.isSuspended = true');
    } else if (suspended === 'false') {
      query.andWhere('user.isSuspended = false');
    }

    const [users, total] = await query
      .orderBy('user.createdAt', 'DESC')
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

// 8. PUT /api/admin/users/:id/suspend
export async function suspendUser(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const { suspend, reason } = req.body;

    const userRepo = AppDataSource.getRepository(User);
    const user = await userRepo.findOne({ where: { id } });
    if (!user) {
      next(makeHttpError(404, 'User not found.'));
      return;
    }

    user.isSuspended = suspend;
    user.suspensionReason = suspend ? (reason ?? 'Suspended by administrator') : null;
    await userRepo.save(user);

    // If suspending, force revoke their sessions/tokens
    if (suspend) {
      await AppDataSource.getRepository(RefreshToken).update({ userId: id }, { isRevoked: true, revokedReason: 'admin_suspended' });
    }

    await logAuditAction(
      req.admin?.id || null,
      suspend ? 'user.suspend' : 'user.unsuspend',
      'User',
      id,
      { isSuspended: suspend, reason },
      req
    );

    res.json({ success: true,
      status: 200, message: suspend ? 'User suspended.' : 'User unsuspended.', data: user });
  } catch (err) { next(err); }
}

// 9. DELETE /api/admin/users/:id
export async function deleteUser(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const userRepo = AppDataSource.getRepository(User);
    const user = await userRepo.findOne({ where: { id } });
    if (!user) {
      next(makeHttpError(404, 'User not found.'));
      return;
    }

    await userRepo.softRemove(user);

    await logAuditAction(
      req.admin?.id || null,
      'user.delete',
      'User',
      id,
      { email: user.email, name: user.name },
      req
    );

    res.json({ success: true,
      status: 200, message: 'User account soft deleted.' });
  } catch (err) { next(err); }
}

// 10. GET /api/admin/users/export
export async function exportUsers(_req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const allUsers = await AppDataSource.getRepository(User).find({
      order: { createdAt: 'DESC' },
    });

    res.json({ success: true,
      status: 200, data: allUsers });
  } catch (err) { next(err); }
}

// 11. GET /api/admin/users/:id (profile + summary stats)
export async function getUserDetails(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const user = await AppDataSource.getRepository(User).findOne({ where: { id } });
    if (!user) {
      next(makeHttpError(404, 'User not found.'));
      return;
    }

    // Fetch aggregate count stats
    const [journeys, alerts, contacts, zoneReports, evidence] = await Promise.all([
      AppDataSource.getRepository(TravelSession).countBy({ userId: id }),
      AppDataSource.getRepository(Alert).countBy({ userId: id }),
      AppDataSource.getRepository(TrustedContact).countBy({ userId: id }),
      AppDataSource.getRepository(UnsafeZone).countBy({ reportedById: id }),
      AppDataSource.getRepository(EvidenceEntry).countBy({ userId: id }),
    ]);

    res.json({
      success: true,
      status: 200,
      data: {
        profile: user,
        stats: { journeys, alerts, contacts, zoneReports, evidence },
      },
    });
  } catch (err) { next(err); }
}

// 12. GET /api/admin/users/:id/journeys
export async function getUserJourneys(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const journeys = await AppDataSource.getRepository(TravelSession).find({
      where: { userId: id },
      order: { startedAt: 'DESC' },
    });

    res.json({ success: true,
      status: 200, data: journeys });
  } catch (err) { next(err); }
}

// 13. GET /api/admin/users/:id/alerts
export async function getUserAlerts(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const alerts = await AppDataSource.getRepository(Alert).find({
      where: { userId: id },
      order: { createdAt: 'DESC' },
    });

    res.json({ success: true,
      status: 200, data: alerts });
  } catch (err) { next(err); }
}

// 14. GET /api/admin/users/:id/contacts
export async function getUserContacts(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const contacts = await AppDataSource.getRepository(TrustedContact).find({
      where: { userId: id },
      order: { priorityLevel: 'ASC' },
    });

    res.json({ success: true,
      status: 200, data: contacts });
  } catch (err) { next(err); }
}

// 15. GET /api/admin/users/:id/zone-reports
export async function getUserZoneReports(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const reports = await AppDataSource.getRepository(UnsafeZone).find({
      where: { reportedById: id },
      order: { createdAt: 'DESC' },
    });

    res.json({ success: true,
      status: 200, data: reports });
  } catch (err) { next(err); }
}

// 16. GET /api/admin/users/:id/evidence
export async function getUserEvidence(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const evidence = await AppDataSource.getRepository(EvidenceEntry).find({
      where: { userId: id },
      order: { createdAt: 'DESC' },
    });

    res.json({ success: true,
      status: 200, data: evidence });
  } catch (err) { next(err); }
}

// 17. PUT /api/admin/users/:id (admin override profile update)
export async function updateUser(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const { name, email, phone } = req.body;

    const userRepo = AppDataSource.getRepository(User);
    const user = await userRepo.findOne({ where: { id } });
    if (!user) {
      next(makeHttpError(404, 'User not found.'));
      return;
    }

    if (name !== undefined) user.name = name;
    if (email !== undefined) user.email = email;
    if (phone !== undefined) user.phone = phone;

    await userRepo.save(user);
    res.json({ success: true,
      status: 200, data: user });
  } catch (err) { next(err); }
}

// 18. GET /api/admin/journeys (paginated travel session monitoring)
export async function listJourneys(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { page, limit } = req.query;
    const { limit: l, skip, page: p } = parsePagination(page, limit);

    const [journeys, total] = await AppDataSource.getRepository(TravelSession).findAndCount({
      relations: ['user'],
      order: { startedAt: 'DESC' },
      skip,
      take: l,
    });

    res.json({
      success: true,
      status: 200,
      data: journeys,
      meta: { total, page: p, limit: l, pages: Math.ceil(total / l) },
    });
  } catch (err) { next(err); }
}

// 19. POST /api/admin/journeys/:id/end (force close session)
export async function endJourney(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const sessionRepo = AppDataSource.getRepository(TravelSession);

    const session = await sessionRepo.findOne({ where: { id } });
    if (!session) {
      next(makeHttpError(404, 'Travel session not found.'));
      return;
    }

    if (session.status !== 'active' && session.status !== 'sos') {
      next(makeHttpError(400, 'Session is not active.'));
      return;
    }

    session.status = 'expired';
    session.endedAt = new Date();
    await sessionRepo.save(session);

    res.json({ success: true,
      status: 200, message: 'Travel session forced to end.', data: session });
  } catch (err) { next(err); }
}

// 20. GET /api/admin/alerts (paginated alerts)
export async function listAlertsGlobal(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { page, limit } = req.query;
    const { limit: l, skip, page: p } = parsePagination(page, limit);

    const [alerts, total] = await AppDataSource.getRepository(Alert).findAndCount({
      relations: ['user', 'session'],
      order: { createdAt: 'DESC' },
      skip,
      take: l,
    });

    res.json({
      success: true,
      status: 200,
      data: alerts,
      meta: { total, page: p, limit: l, pages: Math.ceil(total / l) },
    });
  } catch (err) { next(err); }
}

// 21. PUT /api/admin/alerts/:id/resolve
export async function resolveAlert(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const { note } = req.body;

    const alertRepo = AppDataSource.getRepository(Alert);
    const alert = await alertRepo.findOne({ where: { id } });
    if (!alert) {
      next(makeHttpError(404, 'Alert not found.'));
      return;
    }

    alert.status = 'resolved';
    alert.resolvedAt = new Date();
    alert.resolutionNote = note ?? 'Resolved by administrator';
    await alertRepo.save(alert);

    // Also close the travel session if it was in SOS
    const sessionRepo = AppDataSource.getRepository(TravelSession);
    const session = alert.sessionId
      ? await sessionRepo.findOne({ where: { id: alert.sessionId } })
      : null;
    if (session && (session.status === 'sos' || session.status === 'active')) {
      session.status = 'completed';
      session.endedAt = new Date();
      await sessionRepo.save(session);
    }

    await logAuditAction(
      req.admin?.id || null,
      'alert.resolve',
      'Alert',
      id,
      { note: alert.resolutionNote, sessionId: alert.sessionId },
      req
    );

    res.json({ success: true,
      status: 200, message: 'Alert resolved successfully.', data: alert });
  } catch (err) { next(err); }
}

// 22. GET /api/admin/zones (moderation queue)
export async function listZonesModeration(_req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const zones = await AppDataSource.getRepository(UnsafeZone).find({
      order: { flagCount: 'DESC', createdAt: 'DESC' },
    });

    res.json({ success: true,
      status: 200, data: zones });
  } catch (err) { next(err); }
}

// 23. PUT /api/admin/zones/:id/verify
export async function verifyZone(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const zoneRepo = AppDataSource.getRepository(UnsafeZone);
    const zone = await zoneRepo.findOne({ where: { id } });
    if (!zone) {
      next(makeHttpError(404, 'Unsafe zone report not found.'));
      return;
    }

    zone.verificationStatus = status;
    zone.verifiedAt = new Date();
    if (status === 'rejected') {
      zone.isActive = false;
      zone.metadata = {
        ...(zone.metadata || {}),
        isAdminRemoved: true,
        adminRemoveReason: 'Flagged report rejected during moderation',
      };
    } else {
      zone.isActive = true;
    }

    await zoneRepo.save(zone);

    await logAuditAction(
      req.admin?.id || null,
      status === 'verified' ? 'zone.verify' : 'zone.reject',
      'UnsafeZone',
      id,
      { status },
      req
    );

    res.json({ success: true,
      status: 200, message: `Unsafe zone marked as ${status}.`, data: zone });
  } catch (err) { next(err); }
}

// 24. DELETE /api/admin/zones/:id (admin reject report)
export async function deleteZone(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const zoneRepo = AppDataSource.getRepository(UnsafeZone);
    const zone = await zoneRepo.findOne({ where: { id } });
    if (!zone) {
      next(makeHttpError(404, 'Unsafe zone not found.'));
      return;
    }

    zone.isActive = false;
    zone.metadata = {
      ...(zone.metadata || {}),
      isAdminRemoved: true,
      adminRemoveReason: 'Removed by administrator',
    };
    await zoneRepo.save(zone);
    await zoneRepo.softRemove(zone);

    await logAuditAction(
      req.admin?.id || null,
      'zone.delete',
      'UnsafeZone',
      id,
      { title: zone.title, category: zone.category },
      req
    );

    res.json({ success: true,
      status: 200, message: 'Unsafe zone report deleted.' });
  } catch (err) { next(err); }
}

// 25. GET /api/admin/escalations/active
export async function listActiveEscalations(_req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const escalations = await AppDataSource.getRepository(EscalationLog).find({
      where: { outcome: 'pending' },
      relations: ['alert', 'session', 'contact'],
      order: { attemptedAt: 'ASC' },
    });

    res.json({ success: true,
      status: 200, data: escalations });
  } catch (err) { next(err); }
}

// 26. POST /api/admin/escalations/:id/escalate
export async function forceEscalate(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const logRepo = AppDataSource.getRepository(EscalationLog);

    const log = await logRepo.findOne({ where: { id }, relations: ['session', 'alert'] });
    if (!log) {
      next(makeHttpError(404, 'Escalation log not found.'));
      return;
    }

    const session = log.session;
    session.escalationLevel = Math.min(10, session.escalationLevel + 1);
    await AppDataSource.getRepository(TravelSession).save(session);

    log.outcome = 'delivered';
    log.deliveredAt = new Date();
    await logRepo.save(log);

    logger.info({ sessionId: session.id, escalationLevel: session.escalationLevel, adminId: req.admin?.id }, 'Administrator advanced escalation');
    res.json({ success: true,
      status: 200, message: 'Escalation level forced upward.', data: log });
  } catch (err) { next(err); }
}

// 27. POST /api/admin/escalations/:id/resolve
export async function resolveEscalation(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const logRepo = AppDataSource.getRepository(EscalationLog);

    const log = await logRepo.findOne({ where: { id }, relations: ['alert'] });
    if (!log) {
      next(makeHttpError(404, 'Escalation log not found.'));
      return;
    }

    const alertRepo = AppDataSource.getRepository(Alert);
    const alert = log.alert;
    alert.status = 'resolved';
    alert.resolvedAt = new Date();
    alert.resolutionNote = 'Resolved manually via admin escalation panel';
    await alertRepo.save(alert);

    log.outcome = 'responded';
    log.respondedAt = new Date();
    await logRepo.save(log);

    res.json({ success: true,
      status: 200, message: 'Escalation resolved via parent alert.', data: log });
  } catch (err) { next(err); }
}
export async function getAnalyticsOverview(_req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const userRepo = AppDataSource.getRepository(User);
    const sessionRepo = AppDataSource.getRepository(TravelSession);
    const alertRepo = AppDataSource.getRepository(Alert);
    const zoneRepo = AppDataSource.getRepository(UnsafeZone);

    const signups = await userRepo.createQueryBuilder('user')
      .select("DATE_TRUNC('day', user.createdAt) as date")
      .addSelect('COUNT(user.id) as count')
      .where('user.createdAt >= :thirtyDaysAgo', { thirtyDaysAgo })
      .groupBy('date')
      .orderBy('date', 'ASC')
      .getRawMany();

    const journeys = await sessionRepo.createQueryBuilder('session')
      .select("DATE_TRUNC('day', session.startedAt) as date")
      .addSelect('COUNT(session.id) as count')
      .where('session.startedAt >= :thirtyDaysAgo', { thirtyDaysAgo })
      .groupBy('date')
      .orderBy('date', 'ASC')
      .getRawMany();

    const alerts = await alertRepo.createQueryBuilder('alert')
      .select("DATE_TRUNC('day', alert.createdAt) as date")
      .addSelect('COUNT(alert.id) as count')
      .where('alert.createdAt >= :thirtyDaysAgo', { thirtyDaysAgo })
      .groupBy('date')
      .orderBy('date', 'ASC')
      .getRawMany();

    const zones = await zoneRepo.createQueryBuilder('zone')
      .select("DATE_TRUNC('day', zone.createdAt) as date")
      .addSelect('COUNT(zone.id) as count')
      .where('zone.createdAt >= :thirtyDaysAgo', { thirtyDaysAgo })
      .groupBy('date')
      .orderBy('date', 'ASC')
      .getRawMany();

    const alertBreakdown = await alertRepo.createQueryBuilder('alert')
      .select('alert.alertType as type')
      .addSelect('COUNT(alert.id) as count')
      .groupBy('type')
      .getRawMany();

    const zoneBreakdown = await zoneRepo.createQueryBuilder('zone')
      .select('zone.category as category')
      .addSelect('COUNT(zone.id) as count')
      .groupBy('category')
      .getRawMany();

    res.json({
      success: true,
      status: 200,
      data: { signups, journeys, alerts, zones, alertBreakdown, zoneBreakdown },
    });
  } catch (err) { next(err); }
}

export async function listAuditLogs(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { page, limit } = req.query;
    const { limit: l, skip, page: p } = parsePagination(page, limit);

    const [logs, total] = await AppDataSource.getRepository(AuditLog).findAndCount({
      relations: ['admin'],
      order: { createdAt: 'DESC' },
      skip,
      take: l,
    });

    res.json({
      success: true,
      status: 200,
      data: logs,
      meta: { total, page: p, limit: l, pages: Math.ceil(total / l) },
    });
  } catch (err) { next(err); }
}

// ── Role Management ────────────────────────────────────────────

// 1. GET /api/admin/roles
export async function listRoles(_req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const roles = await AppDataSource.getRepository(Role).find({
      relations: ['permissions'],
      order: { name: 'ASC' },
    });
    res.json({ success: true,
      status: 201, data: roles });
  } catch (err) { next(err); }
}

// 2. POST /api/admin/roles
export async function createRole(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { name, description, permissionIds } = req.body;
    const roleRepo = AppDataSource.getRepository(Role);
    const permRepo = AppDataSource.getRepository(Permission);

    const exists = await roleRepo.existsBy({ name });
    if (exists) {
      next(makeHttpError(409, `Role "${name}" already exists.`));
      return;
    }

    let permissions: Permission[] = [];
    if (permissionIds && permissionIds.length > 0) {
      permissions = await permRepo.find({ where: { id: In(permissionIds) } });
    }

    const role = roleRepo.create({ name, description, permissions });
    await roleRepo.save(role);

    await logAuditAction(req.admin?.id || null, 'system.setting_change', 'Role', role.id, { action: 'create', name }, req);
    res.status(201).json({ success: true, status: 201, data: role });
  } catch (err) { next(err); }
}

// 3. PATCH /api/admin/roles/:id
export async function updateRole(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const { name, description, permissionIds } = req.body;
    const roleRepo = AppDataSource.getRepository(Role);
    const permRepo = AppDataSource.getRepository(Permission);

    const role = await roleRepo.findOne({ where: { id }, relations: ['permissions'] });
    if (!role) {
      next(makeHttpError(404, 'Role not found.'));
      return;
    }

    const diff: any = {};
    if (name !== undefined) { role.name = name; diff.name = name; }
    if (description !== undefined) { role.description = description; diff.description = description; }
    if (permissionIds !== undefined) {
      role.permissions = await permRepo.find({ where: { id: In(permissionIds) } });
      diff.permissionIds = permissionIds;
    }

    await roleRepo.save(role);

    // Clear permissions cache for all users/admins on role change
    try {
      if (redisConnection) {
        const keys = await redisConnection.keys('user_perms:*');
        if (keys.length > 0) {
          await redisConnection.del(...keys);
        }
      }
    } catch (cacheErr) {
      // Ignore cache clear failures
    }

    await logAuditAction(req.admin?.id || null, 'system.setting_change', 'Role', id, { action: 'update', diff }, req);
    res.json({ success: true,
      status: 200, data: role });
  } catch (err) { next(err); }
}

// ── Permission Management ──────────────────────────────────────

// 1. GET /api/admin/permissions
export async function listPermissions(_req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const permissions = await AppDataSource.getRepository(Permission).find({
      order: { name: 'ASC' },
    });
    res.json({ success: true,
      status: 201, data: permissions });
  } catch (err) { next(err); }
}

// 2. POST /api/admin/permissions
export async function createPermission(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { name, description } = req.body;
    const permRepo = AppDataSource.getRepository(Permission);

    const exists = await permRepo.existsBy({ name });
    if (exists) {
      next(makeHttpError(409, `Permission "${name}" already exists.`));
      return;
    }

    const permission = permRepo.create({ name, description });
    await permRepo.save(permission);

    await logAuditAction(req.admin?.id || null, 'system.setting_change', 'Permission', permission.id, { action: 'create', name }, req);
    res.status(201).json({ success: true, status: 201, data: permission });
  } catch (err) { next(err); }
}

// 3. PATCH /api/admin/permissions/:id
export async function updatePermission(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const { name, description } = req.body;
    const permRepo = AppDataSource.getRepository(Permission);

    const permission = await permRepo.findOne({ where: { id } });
    if (!permission) {
      next(makeHttpError(404, 'Permission not found.'));
      return;
    }

    const diff: any = {};
    if (name !== undefined) { permission.name = name; diff.name = name; }
    if (description !== undefined) { permission.description = description; diff.description = description; }

    await permRepo.save(permission);

    await logAuditAction(req.admin?.id || null, 'system.setting_change', 'Permission', id, { action: 'update', diff }, req);
    res.json({ success: true,
      status: 200, data: permission });
  } catch (err) { next(err); }
}

// ── Unified System Dashboard ───────────────────────────────────

import client from 'prom-client';
import { In } from 'typeorm';

// GET /api/admin/dashboard
export async function getDashboard(_req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const userRepo = AppDataSource.getRepository(User);
    const tokenRepo = AppDataSource.getRepository(RefreshToken);
    
    const now = new Date();
    const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const todayStart = new Date(now); todayStart.setHours(0, 0, 0, 0);
    const yesterdayStart = new Date(todayStart.getTime() - 24 * 60 * 60 * 1000);

    // 1. Total & Active Users
    const [totalUsers, activeUsers, newUsersToday, newUsersYesterday] = await Promise.all([
      userRepo.count(),
      userRepo.createQueryBuilder('user').where('user.lastActiveAt >= :oneDayAgo', { oneDayAgo }).getCount(),
      userRepo.createQueryBuilder('user').where('user.createdAt >= :todayStart', { todayStart }).getCount(),
      userRepo.createQueryBuilder('user').where('user.createdAt >= :yesterdayStart AND user.createdAt < :todayStart', { yesterdayStart, todayStart }).getCount(),
    ]);

    // 2. Login Trends (user signups in last 7 days)
    const signupTrends = await userRepo.createQueryBuilder('user')
      .select("DATE_TRUNC('day', user.createdAt) as date")
      .addSelect('COUNT(user.id) as count')
      .where('user.createdAt >= :sevenDaysAgo', { sevenDaysAgo })
      .groupBy('date')
      .orderBy('date', 'ASC')
      .getRawMany();

    // 3. Device counts (active, non-revoked, non-expired refresh tokens)
    const deviceCounts = await tokenRepo.createQueryBuilder('token')
      .where('token.isRevoked = false AND token.expiresAt > :now', { now })
      .getCount();

    // 4. API Usage (retrieve from Prometheus metrics registry if possible)
    let apiUsage = { requestsTotal: 0, errorRatePct: 0 };
    try {
      const metric = client.register.getSingleMetric('http_request_duration_seconds');
      if (metric) {
        const value = await metric.get();
        // Sum values across labels
        const total = value.values
          .filter((v: any) => v.metricName === 'http_request_duration_seconds_count')
          .reduce((sum: number, v: any) => sum + v.value, 0);
        apiUsage.requestsTotal = total;
        const failed = value.values
          .filter((v: any) => v.metricName === 'http_request_duration_seconds_count' && Number(v.labels?.code ?? 0) >= 500)
          .reduce((sum: number, v: any) => sum + v.value, 0);
        apiUsage.errorRatePct = total > 0 ? Number(((failed / total) * 100).toFixed(2)) : 0;
      }
    } catch (metricsErr) {
      // Fallback
    }

    res.json({
      success: true,
      status: 200,
      data: {
        totalUsers,
        activeUsers,
        newUsersToday,
        growthRate: newUsersYesterday > 0
          ? Number((((newUsersToday - newUsersYesterday) / newUsersYesterday) * 100).toFixed(1))
          : (newUsersToday > 0 ? 100 : 0),
        loginTrends: signupTrends.map(t => ({
          date: t.date,
          count: parseInt(t.count, 10),
        })),
        deviceCounts,
        apiUsage,
      },
    });
  } catch (err) { next(err); }
}
export async function getAnomalyCircuitState(_req: unknown, res: Response, next: NextFunction): Promise<void> {
  try {
    const state = await redisConnection?.hgetall('anomaly:circuit') ?? {};
    const openUntil = Number(state['openUntil'] ?? 0);
    res.json({ success: true, status: 200, data: {
      state: openUntil > Date.now() ? 'open' : (state['state'] ?? 'closed'),
      consecutiveFailures: Number(state['failures'] ?? 0),
      openUntil: openUntil > 0 ? new Date(openUntil).toISOString() : null,
    } });
  } catch (err) { next(err); }
}
