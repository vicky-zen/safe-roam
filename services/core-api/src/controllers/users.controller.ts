/**
 * src/controllers/users.controller.ts
 *
 * User profile, settings, and security management.
 * All handlers use TypedRequest<P, Res, Body, Query>.
 * Zero dynamic req.body['x'] / req.params['id'] access.
 *
 * Routes handled:
 *   GET    /api/users/me
 *   PUT    /api/users/me
 *   PUT    /api/users/fcm-token
 *   GET    /api/users/duress-status
 *   GET    /api/users/notification-settings
 *   PUT    /api/users/notification-settings
 *   GET    /api/users/escalation-settings
 *   PUT    /api/users/escalation-settings
 *   GET    /api/users/privacy-settings
 *   PUT    /api/users/privacy-settings
 *   GET    /api/users/sessions
 *   POST   /api/users/sessions/revoke-all
 */

import Joi from 'joi';
import bcrypt from 'bcrypt';
import { In } from 'typeorm';
import type { Response, NextFunction } from 'express';
import type { TypedRequest } from '../types/common/index.js';
import { makeHttpError, requireUserId } from '../types/common/index.js';
import { decryptPingTelemetry, decryptRouteTelemetry } from '../services/location-encryption.service.js';
import {
  hashPassword,
  validatePasswordStrength,
  verifyPasswordHistory,
  recordPasswordHistory,
  verifyAndMigratePassword,
  generateTotpSetup,
  verifyTotpToken,
} from '../utils/security.js';

import type {
  UserProfileResponse,
  UpdateProfileRequest,
  UpdateFcmTokenRequest,
  DuressStatusResponse,
  NotificationSettingsResponse,
  UpdateNotificationSettingsRequest,
  EscalationSettingsResponse,
  UpdateEscalationSettingsRequest,
  PrivacySettingsResponse,
  UpdatePrivacySettingsRequest,
  ActiveSessionResponse,
  SuccessResponse,
  EmptyParams,
  EmptyQuery,
  UpdateDuressPasswordRequest,
  RemoveDuressPasswordRequest,
} from '@saferoam/shared';

import { AppDataSource } from '../config/data-source.js';
import { User }          from '../entities/User.js';
import { UserSettings }  from '../entities/UserSettings.js';
import { RefreshToken }  from '../entities/RefreshToken.js';
import { LocationPing }  from '../entities/LocationPing.js';
import { TrustedContact } from '../entities/TrustedContact.js';
import { TravelSession } from '../entities/TravelSession.js';
import { Alert }         from '../entities/Alert.js';
import { EvidenceEntry } from '../entities/EvidenceEntry.js';

const BCRYPT_ROUNDS = 12;

// ── Repo accessors ─────────────────────────────────────────────

const userRepo     = () => AppDataSource.getRepository(User);
const settingsRepo = () => AppDataSource.getRepository(UserSettings);
const tokenRepo    = () => AppDataSource.getRepository(RefreshToken);

// ── Joi schemas ────────────────────────────────────────────────

const updateProfileSchema = Joi.object<UpdateProfileRequest>({
  name:            Joi.string().trim().min(2).max(100),
  phone:           Joi.string().pattern(/^\+?[1-9]\d{6,14}$/).optional()
    .messages({ 'string.pattern.base': 'Phone must be a valid E.164 number.' }),
  avatarUrl:       Joi.string().uri().max(500).optional(),
  shakeSOSEnabled: Joi.boolean().optional(),
}).min(1).options({ allowUnknown: false });

const updateFcmSchema = Joi.object<UpdateFcmTokenRequest>({
  fcmToken: Joi.string().min(10).max(500).required(),
}).options({ allowUnknown: false });

const notificationSchema = Joi.object<UpdateNotificationSettingsRequest>({
  notifyJourneyStart: Joi.boolean(),
  notifyJourneyEnd:   Joi.boolean(),
  notifyBatteryLow:   Joi.boolean(),
  notifyViaSms:       Joi.boolean(),
  notifyViaEmail:     Joi.boolean(),
  quietHoursEnabled:  Joi.boolean(),
  quietHoursStart:    Joi.string().pattern(/^\d{2}:\d{2}$/).allow(null).optional(),
  quietHoursEnd:      Joi.string().pattern(/^\d{2}:\d{2}$/).allow(null).optional(),
}).min(1).options({ allowUnknown: false });

const escalationSchema = Joi.object<UpdateEscalationSettingsRequest>({
  escalationLevel1TimeoutS: Joi.number().integer().min(60).max(3600).allow(null),
  escalationLevel2TimeoutS: Joi.number().integer().min(60).max(3600).allow(null),
  escalationLevel3TimeoutS: Joi.number().integer().min(60).max(3600).allow(null),
}).min(1).options({ allowUnknown: false });

const privacySchema = Joi.object<UpdatePrivacySettingsRequest>({
  privacyAnonymousReports: Joi.boolean(),
  locationRetentionDays:   Joi.number().integer().min(30).max(3650),
  storeLocationHistory:    Joi.boolean(),
}).min(1).options({ allowUnknown: false });

const duressPasswordSchema = Joi.object<UpdateDuressPasswordRequest>({
  currentPassword:   Joi.string().min(1).max(128).required(),
  newDuressPassword: Joi.string().min(8).max(72)
    .pattern(/[A-Z]/, 'uppercase letter')
    .pattern(/[0-9]/, 'number')
    .required()
    .messages({ 'string.pattern.name': '{{#label}} must contain at least one {{#name}}' }),
}).options({ allowUnknown: false });

const removeDuressSchema = Joi.object<RemoveDuressPasswordRequest>({
  currentPassword: Joi.string().min(1).max(128).required(),
}).options({ allowUnknown: false });

// ══════════════════════════════════════════════════════════════
// GET /api/users/me
// ══════════════════════════════════════════════════════════════

export async function getMe(
  req: TypedRequest<EmptyParams, SuccessResponse<UserProfileResponse>, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);
    const user   = await userRepo().findOne({
      where: { id: userId },
      select: {
        id:              true,
        name:            true,
        email:           true,
        phone:           true,
        avatarUrl:       true,
        phoneVerified:   true,
        emailVerified:   true,
        shakeSOSEnabled: true,
        fcmToken:        true,
        createdAt:       true,
      },
    });

    if (!user) { next(makeHttpError(404, 'User not found.')); return; }

    // Bump lastActiveAt — denormalized for admin analytics
    void userRepo().update({ id: userId }, { lastActiveAt: new Date() });

    const body: SuccessResponse<UserProfileResponse> = {
      success: true,
      status: 200,
      data: {
        id:              user.id,
        name:            user.name,
        email:           user.email,
        phone:           user.phone,
        avatarUrl:       user.avatarUrl,
        phoneVerified:   user.phoneVerified,
        emailVerified:   user.emailVerified,
        shakeSOSEnabled: user.shakeSOSEnabled,
        fcmToken:        user.fcmToken,
        createdAt:       user.createdAt.toISOString(),
      },
    };
    res.json(body);
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// PUT /api/users/me
// ══════════════════════════════════════════════════════════════

export async function updateMe(
  req: TypedRequest<EmptyParams, SuccessResponse<UserProfileResponse>, UpdateProfileRequest, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { error, value } = updateProfileSchema.validate(req.body, { abortEarly: false });
    if (error) { next(error); return; }

    const userId = requireUserId(req);
    const { name, phone, avatarUrl, shakeSOSEnabled } = value as UpdateProfileRequest;

    const repo = userRepo();
    const user = await repo.findOne({ where: { id: userId }, select: { id: true, email: true, phone: true, name: true } });
    if (!user) { next(makeHttpError(404, 'User not found.')); return; }

    // Check phone uniqueness if updating
    if (phone !== undefined && phone !== user.phone) {
      const existing = await repo.existsBy({ phone });
      if (existing) {
        next(makeHttpError(409, 'Phone number is already registered to another account.'));
        return;
      }
    }

    const updates: Partial<User> = {};
    if (name            !== undefined) updates.name            = name;
    if (phone           !== undefined) updates.phone           = phone;
    if (avatarUrl       !== undefined) updates.avatarUrl       = avatarUrl;
    if (shakeSOSEnabled !== undefined) updates.shakeSOSEnabled = shakeSOSEnabled;

    await repo.update({ id: userId }, updates as any);
    // Return updated profile via recursive call pattern
    return getMe(req as Parameters<typeof getMe>[0], res, next);
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// PUT /api/users/fcm-token
// ══════════════════════════════════════════════════════════════

export async function updateFcmToken(
  req: TypedRequest<EmptyParams, SuccessResponse<{ updated: true }>, UpdateFcmTokenRequest, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { error, value } = updateFcmSchema.validate(req.body, { abortEarly: false });
    if (error) { next(error); return; }

    const userId          = requireUserId(req);
    const { fcmToken }    = value as UpdateFcmTokenRequest;

    await userRepo().update({ id: userId }, { fcmToken });
    res.json({ success: true,
      status: 200, data: { updated: true } } satisfies SuccessResponse<{ updated: true }>);
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// GET /api/users/duress-status
// ══════════════════════════════════════════════════════════════

export async function getDuressStatus(
  req: TypedRequest<EmptyParams, SuccessResponse<DuressStatusResponse>, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);
    const user   = await userRepo().findOne({
      where:  { id: userId },
      select: { id: true, duressHash: true },
    });
    if (!user) { next(makeHttpError(404, 'User not found.')); return; }

    res.json({ success: true,
      status: 200, data: { configured: user.duressHash !== null } } satisfies SuccessResponse<DuressStatusResponse>);
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// PUT /api/auth/duress-password
// ══════════════════════════════════════════════════════════════

export async function updateDuressPassword(
  req: TypedRequest<EmptyParams, SuccessResponse<{ configured: true }>, UpdateDuressPasswordRequest, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { error, value } = duressPasswordSchema.validate(req.body, { abortEarly: false });
    if (error) { next(error); return; }

    const userId = requireUserId(req);
    const { currentPassword, newDuressPassword } = value as UpdateDuressPasswordRequest;

    const user = await userRepo().findOne({
      where:  { id: userId },
      select: { id: true, passwordHash: true },
    });
    if (!user) { next(makeHttpError(404, 'User not found.')); return; }

    // Verify current password before allowing duress change
    const isValid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!isValid) {
      next(makeHttpError(401, 'Current password is incorrect.'));
      return;
    }

    // Disallow duress = real password
    const sameAsReal = await bcrypt.compare(newDuressPassword, user.passwordHash);
    if (sameAsReal) {
      next(makeHttpError(422, 'Duress password must be different from your main password.'));
      return;
    }

    const duressHash = await bcrypt.hash(newDuressPassword, BCRYPT_ROUNDS);
    await userRepo().update({ id: userId }, { duressHash });

    res.json({ success: true,
      status: 200, data: { configured: true } } satisfies SuccessResponse<{ configured: true }>);
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// DELETE /api/auth/duress-password
// ══════════════════════════════════════════════════════════════

export async function removeDuressPassword(
  req: TypedRequest<EmptyParams, SuccessResponse<{ removed: true }>, RemoveDuressPasswordRequest, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { error, value } = removeDuressSchema.validate(req.body, { abortEarly: false });
    if (error) { next(error); return; }

    const userId = requireUserId(req);
    const { currentPassword } = value as RemoveDuressPasswordRequest;

    const user = await userRepo().findOne({
      where:  { id: userId },
      select: { id: true, passwordHash: true, duressHash: true },
    });
    if (!user) { next(makeHttpError(404, 'User not found.')); return; }
    if (!user.duressHash) {
      next(makeHttpError(409, 'No duress password is configured.'));
      return;
    }

    const isValid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!isValid) {
      next(makeHttpError(401, 'Current password is incorrect.'));
      return;
    }

    await userRepo().update({ id: userId }, { duressHash: null });
    res.json({ success: true,
      status: 200, data: { removed: true } } satisfies SuccessResponse<{ removed: true }>);
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// GET /api/users/notification-settings
// ══════════════════════════════════════════════════════════════

export async function getNotificationSettings(
  req: TypedRequest<EmptyParams, SuccessResponse<NotificationSettingsResponse>, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId   = requireUserId(req);
    const settings = await settingsRepo().findOne({ where: { userId } });
    if (!settings) { next(makeHttpError(404, 'Settings not found.')); return; }

    const data: NotificationSettingsResponse = {
      notifyJourneyStart: settings.notifyJourneyStart,
      notifyJourneyEnd:   settings.notifyJourneyEnd,
      notifyBatteryLow:   settings.notifyBatteryLow,
      notifyViaSms:       settings.notifyViaSms,
      notifyViaEmail:     settings.notifyViaEmail,
      quietHoursEnabled:  settings.quietHoursEnabled,
      quietHoursStart:    settings.quietHoursStart,
      quietHoursEnd:      settings.quietHoursEnd,
    };
    res.json({ success: true,
      status: 200, data });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// PUT /api/users/notification-settings
// ══════════════════════════════════════════════════════════════

export async function updateNotificationSettings(
  req: TypedRequest<EmptyParams, SuccessResponse<NotificationSettingsResponse>, UpdateNotificationSettingsRequest, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { error, value } = notificationSchema.validate(req.body, { abortEarly: false });
    if (error) { next(error); return; }

    const userId   = requireUserId(req);
    const settings = await settingsRepo().findOne({ where: { userId } });
    if (!settings) { next(makeHttpError(404, 'Settings not found.')); return; }

    const v = value as UpdateNotificationSettingsRequest;
    if (v.notifyJourneyStart !== undefined) settings.notifyJourneyStart = v.notifyJourneyStart;
    if (v.notifyJourneyEnd   !== undefined) settings.notifyJourneyEnd   = v.notifyJourneyEnd;
    if (v.notifyBatteryLow   !== undefined) settings.notifyBatteryLow   = v.notifyBatteryLow;
    if (v.notifyViaSms       !== undefined) settings.notifyViaSms       = v.notifyViaSms;
    if (v.notifyViaEmail     !== undefined) settings.notifyViaEmail     = v.notifyViaEmail;
    if (v.quietHoursEnabled  !== undefined) settings.quietHoursEnabled  = v.quietHoursEnabled;
    if (v.quietHoursStart    !== undefined) settings.quietHoursStart    = v.quietHoursStart ?? null;
    if (v.quietHoursEnd      !== undefined) settings.quietHoursEnd      = v.quietHoursEnd   ?? null;

    await settingsRepo().save(settings);
    return getNotificationSettings(req as Parameters<typeof getNotificationSettings>[0], res, next);
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// GET /api/users/escalation-settings
// ══════════════════════════════════════════════════════════════

export async function getEscalationSettings(
  req: TypedRequest<EmptyParams, SuccessResponse<EscalationSettingsResponse>, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId   = requireUserId(req);
    const settings = await settingsRepo().findOne({ where: { userId } });
    if (!settings) { next(makeHttpError(404, 'Settings not found.')); return; }

    const data: EscalationSettingsResponse = {
      escalationLevel1TimeoutS: settings.escalationLevel1TimeoutS,
      escalationLevel2TimeoutS: settings.escalationLevel2TimeoutS,
      escalationLevel3TimeoutS: settings.escalationLevel3TimeoutS,
    };
    res.json({ success: true,
      status: 200, data });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// PUT /api/users/escalation-settings
// ══════════════════════════════════════════════════════════════

export async function updateEscalationSettings(
  req: TypedRequest<EmptyParams, SuccessResponse<EscalationSettingsResponse>, UpdateEscalationSettingsRequest, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { error, value } = escalationSchema.validate(req.body, { abortEarly: false });
    if (error) { next(error); return; }

    const userId   = requireUserId(req);
    const settings = await settingsRepo().findOne({ where: { userId } });
    if (!settings) { next(makeHttpError(404, 'Settings not found.')); return; }

    const v = value as UpdateEscalationSettingsRequest;
    if (v.escalationLevel1TimeoutS !== undefined) settings.escalationLevel1TimeoutS = v.escalationLevel1TimeoutS ?? null;
    if (v.escalationLevel2TimeoutS !== undefined) settings.escalationLevel2TimeoutS = v.escalationLevel2TimeoutS ?? null;
    if (v.escalationLevel3TimeoutS !== undefined) settings.escalationLevel3TimeoutS = v.escalationLevel3TimeoutS ?? null;

    await settingsRepo().save(settings);
    return getEscalationSettings(req as Parameters<typeof getEscalationSettings>[0], res, next);
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// GET /api/users/privacy-settings
// ══════════════════════════════════════════════════════════════

export async function getPrivacySettings(
  req: TypedRequest<EmptyParams, SuccessResponse<PrivacySettingsResponse>, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId   = requireUserId(req);
    const settings = await settingsRepo().findOne({ where: { userId } });
    if (!settings) { next(makeHttpError(404, 'Settings not found.')); return; }

    const data: PrivacySettingsResponse = {
      privacyAnonymousReports: settings.privacyAnonymousReports,
      locationRetentionDays:   settings.locationRetentionDays,
      storeLocationHistory:    settings.storeLocationHistory,
    };
    res.json({ success: true,
      status: 200, data });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// PUT /api/users/privacy-settings
// ══════════════════════════════════════════════════════════════

export async function updatePrivacySettings(
  req: TypedRequest<EmptyParams, SuccessResponse<PrivacySettingsResponse>, UpdatePrivacySettingsRequest, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { error, value } = privacySchema.validate(req.body, { abortEarly: false });
    if (error) { next(error); return; }

    const userId   = requireUserId(req);
    const settings = await settingsRepo().findOne({ where: { userId } });
    if (!settings) { next(makeHttpError(404, 'Settings not found.')); return; }

    const v = value as UpdatePrivacySettingsRequest;
    if (v.privacyAnonymousReports !== undefined) settings.privacyAnonymousReports = v.privacyAnonymousReports;
    if (v.locationRetentionDays   !== undefined) settings.locationRetentionDays   = v.locationRetentionDays;
    if (v.storeLocationHistory    !== undefined) settings.storeLocationHistory    = v.storeLocationHistory;

    await settingsRepo().save(settings);
    return getPrivacySettings(req as Parameters<typeof getPrivacySettings>[0], res, next);
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// GET /api/users/sessions  (active refresh tokens = active devices)
// ══════════════════════════════════════════════════════════════

export async function listSessions(
  req: TypedRequest<EmptyParams, SuccessResponse<ActiveSessionResponse[]>, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId  = requireUserId(req);
    const now     = new Date();

    // Fetch all non-revoked, non-expired tokens
    const tokens  = await tokenRepo().find({
      where: { userId, revokedAt: undefined as unknown as Date },
      order: { createdAt: 'DESC' },
      select: { id: true, deviceInfo: true, ipAddress: true, createdAt: true, expiresAt: true },
    });

    // Extract current token from Authorization header (Bearer token is access token, not refresh)
    // We identify "current" by matching deviceInfo against the incoming request
    const currentDeviceInfo = req.headers['user-agent'] ?? null;

    const data: ActiveSessionResponse[] = tokens
      .filter(t => t.expiresAt > now)
      .map(t => ({
        id:         t.id,
        deviceInfo: t.deviceInfo,
        ipAddress:  t.ipAddress,
        createdAt:  t.createdAt.toISOString(),
        expiresAt:  t.expiresAt.toISOString(),
        isCurrent:  currentDeviceInfo !== null && t.deviceInfo === currentDeviceInfo,
      }));

    res.json({ success: true,
      status: 200, data } satisfies SuccessResponse<ActiveSessionResponse[]>);
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// POST /api/users/sessions/revoke-all
// ══════════════════════════════════════════════════════════════

export async function revokeAllSessions(
  req: TypedRequest<EmptyParams, SuccessResponse<{ revoked: number }>, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);
    const now    = new Date();

    const result = await tokenRepo()
      .createQueryBuilder()
      .update(RefreshToken)
      .set({ isRevoked: true, revokedAt: now, revokedReason: 'logout_all' })
      .where('userId = :userId AND isRevoked = false', { userId })
      .execute();

    res.json({ success: true,
      status: 200, data: { revoked: result.affected ?? 0 } } satisfies SuccessResponse<{ revoked: number }>);
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// DELETE /api/users/location-history
// ══════════════════════════════════════════════════════════════
export async function purgeLocationHistory(
  req: TypedRequest<EmptyParams, SuccessResponse<{ purged: boolean; count: number }>, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);

    const sessions = await AppDataSource.getRepository(TravelSession).find({
      where: { userId },
      select: { id: true },
    });

    const sessionIds = sessions.map(s => s.id);
    let count = 0;

    if (sessionIds.length > 0) {
      const deleteResult = await AppDataSource.getRepository(LocationPing)
        .createQueryBuilder()
        .delete()
        .where('sessionId IN (:...sessionIds)', { sessionIds })
        .execute();

      count = deleteResult.affected ?? 0;
    }

    res.json({
      success: true,
      status: 200,
      message: 'Location history purged successfully.',
      data: { purged: true, count },
    });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// GET /api/users/export-data
// ══════════════════════════════════════════════════════════════
export async function exportData(
  req: TypedRequest<EmptyParams, SuccessResponse<any>, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);

    const user = await userRepo().findOne({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        phoneVerified: true,
        emailVerified: true,
        shakeSOSEnabled: true,
        fcmToken: true,
        isSuspended: true,
        avatarUrl: true,
        dateOfBirth: true,
        termsAcceptedAt: true,
        privacyAcceptedAt: true,
        createdAt: true,
      },
    });

    if (!user) {
      next(makeHttpError(404, 'User not found.'));
      return;
    }

    const [
      settings,
      contacts,
      sessions,
      alerts,
      evidence,
    ] = await Promise.all([
      settingsRepo().findOne({ where: { userId } }),
      AppDataSource.getRepository(TrustedContact).find({ where: { userId } }),
      AppDataSource.getRepository(TravelSession).find({ where: { userId }, relations: ['route'] }),
      AppDataSource.getRepository(Alert).find({ where: { userId } }),
      AppDataSource.getRepository(EvidenceEntry).find({ where: { userId } }),
    ]);

    const sessionIds = sessions.map(s => s.id);
    let pings: LocationPing[] = [];
    if (sessionIds.length > 0) {
      pings = await AppDataSource.getRepository(LocationPing).find({
        where: { sessionId: In(sessionIds) },
      });
    }

    res.json({
      success: true,
      status: 200,
      message: 'GDPR user data exported successfully.',
      data: {
        profile: user,
        settings,
        contacts,
        sessions: sessions.map((session) => ({
          ...session,
          route: session.route ? {
            ...session.route,
            ...decryptRouteTelemetry(session.route),
            encryptedEndpoints: undefined,
          } : null,
        })),
        pings: pings.map((ping) => ({
          id: ping.id,
          sessionId: ping.sessionId,
          pingedAt: ping.pingedAt,
          ...decryptPingTelemetry(ping),
        })),
        alerts,
        evidence,
      },
    });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// PATCH /api/users/me
// ══════════════════════════════════════════════════════════════
export async function patchMe(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { error, value } = updateProfileSchema.validate(req.body, { abortEarly: false });
    if (error) { next(error); return; }

    const userId = requireUserId(req);
    const repo = userRepo();
    const user = await repo.findOne({ where: { id: userId } });
    if (!user) { next(makeHttpError(404, 'User not found.')); return; }

    const updates = value as Partial<User>;
    await repo.update({ id: userId }, updates as any);
    
    return getMe(req, res, next);
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// DELETE /api/users/me (Soft delete)
// ══════════════════════════════════════════════════════════════
export async function deleteMe(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = requireUserId(req);
    const repo = userRepo();
    const user = await repo.findOne({ where: { id: userId } });
    if (!user) { next(makeHttpError(404, 'User not found.')); return; }

    await repo.softRemove(user);

    // Revoke all tokens
    await tokenRepo().update({ userId }, { isRevoked: true, revokedReason: 'user_deleted' });

    res.json({
      success: true,
      status: 200,
      message: 'Your account has been successfully deleted.',
    });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// POST /api/users/change-password
// ══════════════════════════════════════════════════════════════
export async function changePassword(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { error, value } = changePasswordSchema.validate(req.body, { abortEarly: false });
    if (error) { next(error); return; }

    const { currentPassword, newPassword } = value;
    const userId = requireUserId(req);
    const repo = userRepo();

    const user = await repo.findOne({
      where: { id: userId },
      select: { id: true, passwordHash: true },
    });
    if (!user) { next(makeHttpError(404, 'User not found.')); return; }

    // Verify current password with migration support
    const isValid = await verifyAndMigratePassword(currentPassword, user.passwordHash, async (newHash) => {
      user.passwordHash = newHash;
      await repo.save(user);
    });

    if (!isValid) {
      next(makeHttpError(401, 'Current password is incorrect.'));
      return;
    }

    // Validate new password strength
    validatePasswordStrength(newPassword);

    // Verify password history
    await verifyPasswordHistory(userId, newPassword);

    // Hash new password
    const hashed = await hashPassword(newPassword);

    // Update password
    user.passwordHash = hashed;
    user.passwordChangedAt = new Date();
    await repo.save(user);

    // Record password in history
    await recordPasswordHistory(userId, hashed);

    res.json({
      success: true,
      status: 200,
      message: 'Password changed successfully.',
    });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// POST /api/users/enable-2fa
// ══════════════════════════════════════════════════════════════
export async function enable2fa(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = requireUserId(req);
    const repo = userRepo();
    const user = await repo.findOne({ where: { id: userId } });
    if (!user) { next(makeHttpError(404, 'User not found.')); return; }

    // Generate TOTP Secret & QR Code
    const { secret, qrCodeUrl } = await generateTotpSetup(user.email);

    // Save temporary secret to user (not yet enabled)
    user.totpSecret = secret;
    user.totpEnabled = false;
    await repo.save(user);

    res.json({
      success: true,
      status: 200,
      data: {
        secret,
        qrCodeUrl,
      },
    });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// POST /api/users/verify-2fa
// ══════════════════════════════════════════════════════════════
export async function verify2fa(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { error, value } = verify2faSchema.validate(req.body, { abortEarly: false });
    if (error) { next(error); return; }

    const { code } = value;
    const userId = requireUserId(req);
    const repo = userRepo();
    const user = await repo.findOne({ where: { id: userId } });
    if (!user) { next(makeHttpError(404, 'User not found.')); return; }
    if (!user.totpSecret) {
      next(makeHttpError(400, '2FA has not been configured/initiated.'));
      return;
    }

    const isValid = verifyTotpToken(code, user.totpSecret);
    if (!isValid) {
      next(makeHttpError(400, 'Invalid verification code.'));
      return;
    }

    user.totpEnabled = true;
    await repo.save(user);

    res.json({
      success: true,
      status: 200,
      message: 'Two-factor authentication enabled successfully.',
    });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// POST /api/users/disable-2fa
// ══════════════════════════════════════════════════════════════
export async function disable2fa(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { error, value } = disable2faSchema.validate(req.body, { abortEarly: false });
    if (error) { next(error); return; }

    const { password } = value;
    const userId = requireUserId(req);
    const repo = userRepo();
    const user = await repo.findOne({ where: { id: userId } });
    if (!user) { next(makeHttpError(404, 'User not found.')); return; }

    const isValid = await verifyAndMigratePassword(password, user.passwordHash, async (newHash) => {
      user.passwordHash = newHash;
      await repo.save(user);
    });

    if (!isValid) {
      next(makeHttpError(401, 'Invalid password.'));
      return;
    }

    user.totpSecret = null;
    user.totpEnabled = false;
    await repo.save(user);

    res.json({
      success: true,
      status: 200,
      message: 'Two-factor authentication disabled successfully.',
    });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// GET /api/users/devices (equivalent to listSessions)
// ══════════════════════════════════════════════════════════════
export async function listDevices(req: any, res: Response, next: NextFunction): Promise<void> {
  return listSessions(req, res, next);
}

// ══════════════════════════════════════════════════════════════
// DELETE /api/users/devices/:id or /api/users/sessions/:id
// ══════════════════════════════════════════════════════════════
export async function revokeDeviceOrSession(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const userId = requireUserId(req);
    const token = await tokenRepo().findOne({ where: { id, userId } });
    if (!token) {
      next(makeHttpError(404, 'Session/device not found.'));
      return;
    }

    token.isRevoked = true;
    token.revokedAt = new Date();
    token.revokedReason = 'manual_revocation';
    await tokenRepo().save(token);

    res.json({
      success: true,
      status: 200,
      message: 'Session revoked successfully.',
    });
  } catch (err) { next(err); }
}

// Joi Schemas for Users Controller security endpoints
const changePasswordSchema = Joi.object({
  currentPassword: Joi.string().required(),
  newPassword: Joi.string().required(),
}).options({ allowUnknown: false });

const verify2faSchema = Joi.object({
  code: Joi.string().length(6).pattern(/^\d+$/).required(),
}).options({ allowUnknown: false });

const disable2faSchema = Joi.object({
  password: Joi.string().required(),
}).options({ allowUnknown: false });
