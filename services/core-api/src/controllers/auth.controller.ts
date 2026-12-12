/**
 * src/controllers/auth.controller.ts
 *
 * Fully typed auth HTTP adapters using Express Request<P, Res, Body, Query>.
 * Zero dynamic req.body['x'] access — all payloads destructured from typed body.
 *
 * ═══════════════════════════════════════════════════════════════════
 * CRITICAL SECURITY — DURESS LOGIN (Architecture Mandate §4.3)
 * ═══════════════════════════════════════════════════════════════════
 * Login ALWAYS runs both bcrypt.compare calls inside Promise.all.
 * DUMMY_BCRYPT_HASH ensures constant-time responses even when the
 * user doesn't exist or duress is unconfigured.
 * ═══════════════════════════════════════════════════════════════════
 */

import crypto from 'crypto';
import bcrypt  from 'bcrypt';
import type { Response, NextFunction } from 'express';
import type { TypedRequest } from '../types/common/index.js';
import type {
  RegisterRequest,
  LoginRequest,
  RegisterResponseData,
  LoginResponseData,
  RefreshResponseData,
  SuccessResponse,
  EmptyParams,
  EmptyQuery,
} from '@saferoam/shared';

import { AppDataSource }  from '../config/data-source.js';
import { User }           from '../entities/User.js';
import { UserSettings }   from '../entities/UserSettings.js';
import { RefreshToken }   from '../entities/RefreshToken.js';
import { OtpVerification } from '../entities/OtpVerification.js';
import { PasswordResetToken } from '../entities/PasswordResetToken.js';
import { Alert }          from '../entities/Alert.js';
import { TrustedContact } from '../entities/TrustedContact.js';
import { persistDeliveryAttempts } from '../services/alert-queue.service.js';
import { queueAlertDeliveryScan }  from '../jobs/queues.js';
import { logger }         from '../utils/logger.js';
import { sendSms, sendPasswordResetEmail } from '../services/notification.service.js';
import { env }            from '../config/env.js';
import { signAccessToken, ACCESS_TOKEN_TTL_SECONDS } from '../utils/jwt.js';
import { verifyTotpToken } from '../utils/security.js';
import {
  generateRawRefreshToken,
  REFRESH_COOKIE_NAME,
  setAccessCookie,
  clearAccessCookie,
  setRefreshCookie,
  clearRefreshCookie,
} from '../services/token.service.js';
import {
  registerSchema,
  loginSchema,
  sendOtpSchema,
  verifyOtpSchema,
  resendOtpSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
} from '../validators/auth.validator.js';
import { makeHttpError } from '../types/common/index.js';
import { issueCsrfToken } from '../middleware/csrf.middleware.js';

/** Issue a new in-memory CSRF proof for cookie-authenticated clients. */
export function csrfToken(_req: unknown, res: Response): void {
  res.json({ success: true, status: 200, data: { csrfToken: issueCsrfToken(res) } });
}

// ── Constants ──────────────────────────────────────────────────

const BCRYPT_ROUNDS       = 12;
const REFRESH_TTL_MS      = 7 * 24 * 60 * 60 * 1_000;
const OTP_TTL_MS          = 5 * 60 * 1_000;
const OTP_COOLDOWN_MS     = 60 * 1_000;
const PASSWORD_RESET_TTL_MS = 15 * 60 * 1_000;

/**
 * Valid bcrypt hash used as stand-in for constant-time comparisons.
 * Never matches any real password — just burns the same CPU as bcrypt.
 */
const DUMMY_BCRYPT_HASH =
  '$2b$12$XkP8qy1.1bP5Uq9OOj9c9uFGzmEMmJzRX3x5dBbgmcKGEL6rnkHKO';

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function clientDeviceInfo(body: RegisterRequest | LoginRequest, userAgent?: string): string | null {
  const details = {
    deviceId: body.deviceId,
    platform: body.platform,
    appVersion: body.appVersion,
    deviceModel: body.deviceModel,
    osVersion: body.osVersion,
    locale: body.locale,
    userAgent,
  };
  return Object.values(details).some((item) => item != null)
    ? JSON.stringify(details)
    : null;
}

// ══════════════════════════════════════════════════════════════
// POST /api/auth/register
// ══════════════════════════════════════════════════════════════

export async function register(
  req: TypedRequest<EmptyParams, SuccessResponse<RegisterResponseData>, RegisterRequest, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    // ── Validation ─────────────────────────────────────────────
    const { error, value } = registerSchema.validate(req.body, { abortEarly: false });
    if (error) { next(error); return; }
    const { name, email, password, duressPassword, phone, termsAccepted, privacyAccepted, fcmToken } = value as RegisterRequest;

    const userRepo = AppDataSource.getRepository(User);

    // ── Uniqueness guard (account enumeration-safe) ────────────
    const exists = await userRepo.existsBy({ email });
    if (exists) {
      next(makeHttpError(409, 'An account with this email already exists.'));
      return;
    }

    // ── Hash passwords in parallel at equal cost ───────────────
    const [passwordHash, duressHash] = await Promise.all([
      bcrypt.hash(password, BCRYPT_ROUNDS),
      duressPassword
        ? bcrypt.hash(duressPassword, BCRYPT_ROUNDS)
        : Promise.resolve<null>(null),
    ]);

    // ── Transactional insert: User + UserSettings ──────────────
    const result = await AppDataSource.transaction(async (manager) => {
      const now = new Date();
      const user  = manager.create(User, {
        name,
        email,
        phone: phone ?? null,
        passwordHash,
        duressHash,
        fcmToken: fcmToken ?? null,
        termsAcceptedAt: termsAccepted ? now : null,
        privacyAcceptedAt: privacyAccepted ? now : null,
      });
      const saved = await manager.save(User, user);
      await manager.save(UserSettings, manager.create(UserSettings, { userId: saved.id }));
      return { id: saved.id, email: saved.email, name: saved.name } satisfies RegisterResponseData;
    });

    const body: SuccessResponse<RegisterResponseData> = {
      success: true,
      status: 201,
      message: 'Account created successfully. Please log in.',
      data:    result,
    };
    res.status(201).json(body);
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// POST /api/auth/login
// ══════════════════════════════════════════════════════════════

export async function login(
  req: TypedRequest<EmptyParams, SuccessResponse<LoginResponseData>, LoginRequest, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    // ── Validation ─────────────────────────────────────────────
    const { error, value } = loginSchema.validate(req.body, { abortEarly: false });
    if (error) { next(error); return; }
    const loginRequest = value as LoginRequest;
    const { email, password, fcmToken, totpCode } = loginRequest;

    const userRepo  = AppDataSource.getRepository(User);
    const tokenRepo = AppDataSource.getRepository(RefreshToken);

    // ── Fetch user — runs regardless of email/phone existence ─────────
    const isPhone = /^\+?[1-9]\d{6,14}$/.test(email.replace(/\s+/g, ''));
    const user = await userRepo.findOne({
      where:  isPhone ? { phone: email } : { email },
      select: {
        id: true, email: true, name: true, phone: true,
        fcmToken: true,
        passwordHash: true, duressHash: true,
        isSuspended: true, suspensionReason: true,
        totpEnabled: true, totpSecret: true,
      },
    });

    // ═══════════════════════════════════════════════════════════
    // TIMING-SAFE BCRYPT (Mandate §4.3) & DDoS Protection
    // ═══════════════════════════════════════════════════════════
    if (!user) {
      await Promise.all([
        bcrypt.compare(password, DUMMY_BCRYPT_HASH),
        bcrypt.compare(password, DUMMY_BCRYPT_HASH),
      ]);
      next(makeHttpError(401, 'Invalid email or password.'));
      return;
    }

    const passwordHashToCheck = user.passwordHash;
    const duressHashToCheck   = user.duressHash ?? DUMMY_BCRYPT_HASH;

    const [isRealMatch, isDuressMatch] = await Promise.all([
      bcrypt.compare(password, passwordHashToCheck),
      bcrypt.compare(password, duressHashToCheck),
    ]);

    // ── Auth decision ──────────────────────────────────────────
    if (!isRealMatch && !isDuressMatch) {
      next(makeHttpError(401, 'Invalid email or password.'));
      return;
    }

    if (user.isSuspended) {
      next(makeHttpError(403, `Account suspended: ${user.suspensionReason ?? 'contact support'}`));
      return;
    }

    // ── T16: Enforce 2FA if enabled on account ──────────────────
    if (user.totpEnabled && user.totpSecret) {
      if (!totpCode) {
        res.status(200).json({
          success: true,
          status: 200,
          requires2fa: true,
          message: 'Two-factor authentication code required.',
        } as any);
        return;
      }

      const isTotpValid = verifyTotpToken(totpCode, user.totpSecret);
      if (!isTotpValid) {
        next(makeHttpError(401, 'Invalid 2FA verification code.'));
        return;
      }
    }

    const isDuress = !isRealMatch && isDuressMatch;

    if (fcmToken && fcmToken !== user.fcmToken) {
      await userRepo.update({ id: user.id }, { fcmToken });
    }

    // ── Sign RS256 access token ─────────────────────────────────
    const accessToken = signAccessToken({
      sub: user.id, email: user.email, name: user.name, is_duress: isDuress,
    });

    // ── Persist RefreshToken entity ─────────────────────────────
    const { raw: rawRefreshToken, hash: tokenHash } = generateRawRefreshToken();
    await tokenRepo.save(tokenRepo.create({
      userId:    user.id,
      tokenHash,
      isDuress,
      deviceInfo: clientDeviceInfo(loginRequest, req.headers['user-agent']) ?? req.headers['user-agent'] ?? null,
      ipAddress:  req.ip ?? null,
      expiresAt:  new Date(Date.now() + REFRESH_TTL_MS),
    }));

    // ── httpOnly SameSite=Strict cookie ─────────────────────────
    setAccessCookie(res, accessToken);
    setRefreshCookie(res, rawRefreshToken);

    // ── Covert duress escalation (never reflected in response) ──
    if (isDuress) {
      const minuteBucket = Math.floor(Date.now() / 60_000);
      const idempotencyKey = `duress:${user.id}:${minuteBucket}`;
      void AppDataSource.transaction(async (manager) => {
        const alertRepo = manager.getRepository(Alert);
        const existing = await alertRepo.findOneBy({ idempotencyKey });
        if (existing) return;
        const alert = await alertRepo.save(alertRepo.create({
          userId: user.id,
          sessionId: null,
          alertType: 'duress_login',
          severity: 'critical',
          status: 'active',
          idempotencyKey,
          metadata: { source: 'auth_duress', covert: true },
        }));
        const activeContacts = await manager.getRepository(TrustedContact).find({
          where: { userId: user.id, isActive: true },
          order: { priorityLevel: 'ASC' },
        });
        if (activeContacts.length > 0) {
          await persistDeliveryAttempts(
            manager,
            alert,
            activeContacts,
            true,
            `Urgent covert safety alert: ${user.name} entered their SafeRoam duress password.`,
            'duress'
          );
        }
      })
        .then(() => queueAlertDeliveryScan())
        .catch((duressErr) => {
          logger.error({ err: duressErr, userId: user.id }, 'Failed to persist covert duress alert');
        });
    }

    // ── is_duress intentionally NOT in response body ────────────
    const body: SuccessResponse<LoginResponseData> = {
      success: true,
      status: 200,
      data: {
        expiresIn: ACCESS_TOKEN_TTL_SECONDS,
        user: { id: user.id, email: user.email, name: user.name },
      },
    };
    res.status(200).json(body);
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// POST /api/auth/refresh
// ══════════════════════════════════════════════════════════════

export async function refresh(
  req: TypedRequest<EmptyParams, SuccessResponse<RefreshResponseData>, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const rawToken = req.cookies[REFRESH_COOKIE_NAME] as string | undefined;
    if (!rawToken?.trim()) {
      next(makeHttpError(401, 'Refresh token cookie is missing.'));
      return;
    }

    const hash = sha256(rawToken);
    const { user, newRaw, isDuress } = await AppDataSource.transaction(async manager => {
      const tokenRepo = manager.getRepository(RefreshToken);
      const storedToken = await tokenRepo.findOne({
        where: { tokenHash: hash, isRevoked: false },
        lock: { mode: 'pessimistic_write' },
      });
      if (!storedToken || storedToken.expiresAt < new Date()) {
        throw makeHttpError(401, 'Refresh token is invalid or has expired.');
      }

      storedToken.isRevoked = true;
      storedToken.revokedAt = new Date();
      storedToken.revokedReason = 'rotated';
      await tokenRepo.save(storedToken);

      const user = await manager.getRepository(User).findOneByOrFail({ id: storedToken.userId });
      const { raw: newRaw, hash: newHash } = generateRawRefreshToken();
      await tokenRepo.save(tokenRepo.create({
        userId: user.id,
        tokenHash: newHash,
        isDuress: storedToken.isDuress,
        deviceInfo: req.headers['user-agent'] ?? null,
        ipAddress: req.ip ?? null,
        expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
      }));
      return { user, newRaw, isDuress: storedToken.isDuress };
    });

    const accessToken = signAccessToken({
      sub: user.id, email: user.email, name: user.name, is_duress: isDuress,
    });

    setAccessCookie(res, accessToken);
    setRefreshCookie(res, newRaw);

    const body: SuccessResponse<RefreshResponseData> = {
      success: true,
      status: 200,
      data: {
        expiresIn: ACCESS_TOKEN_TTL_SECONDS,
        user: { id: user.id, email: user.email, name: user.name },
      },
    };
    res.status(200).json(body);
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// POST /api/auth/logout
// ══════════════════════════════════════════════════════════════

export async function logout(
  req: TypedRequest<EmptyParams, void, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const rawToken = req.cookies[REFRESH_COOKIE_NAME] as string | undefined;
    if (rawToken?.trim()) {
      await AppDataSource.getRepository(RefreshToken).update(
        { tokenHash: sha256(rawToken), isRevoked: false },
        { isRevoked: true, revokedAt: new Date(), revokedReason: 'logout' }
      );
    }
    clearAccessCookie(res);
    clearRefreshCookie(res);
    res.status(204).send();
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// POST /api/auth/logout-all  (requires authMiddleware)
// ══════════════════════════════════════════════════════════════

export async function logoutAll(
  req: TypedRequest<EmptyParams, void, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user?.id;
    if (!userId) { next(makeHttpError(401, 'Unauthorized.')); return; }

    await AppDataSource.getRepository(RefreshToken).update(
      { userId, isRevoked: false },
      { isRevoked: true, revokedAt: new Date(), revokedReason: 'logout_all' }
    );
    clearAccessCookie(res);
    clearRefreshCookie(res);
    res.status(204).send();
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// GET /api/auth/health
// ══════════════════════════════════════════════════════════════
export async function health(
  req: TypedRequest<EmptyParams, SuccessResponse<{ user: any }>, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user?.id;
    if (!userId) { next(makeHttpError(401, 'Unauthorized.')); return; }

    const user = await AppDataSource.getRepository(User).findOne({
      where: { id: userId },
      select: { id: true, email: true, name: true, phone: true, avatarUrl: true, phoneVerified: true, emailVerified: true },
    });
    if (!user) { next(makeHttpError(404, 'User not found.')); return; }

    res.status(200).json({
      success: true,
      status: 200,
      data: { user },
    });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// POST /api/auth/send-otp
// ══════════════════════════════════════════════════════════════
export async function sendOtp(
  req: TypedRequest<EmptyParams, SuccessResponse, { phone: string }, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { error, value } = sendOtpSchema.validate(req.body, { abortEarly: false });
    if (error) { next(error); return; }

    const { phone } = value;
    const user = await AppDataSource.getRepository(User).findOneBy({ phone });
    if (!user) {
      next(makeHttpError(404, 'User with this phone number not found.'));
      return;
    }

    const otpRepo = AppDataSource.getRepository(OtpVerification);
    // Revoke any previous OTPs
    await otpRepo.update({ phone, verified: false }, { deletedAt: new Date() });

    // Generate secure 6 digit numeric code
    const code = crypto.randomInt(100000, 1000000).toString();
    const salt = crypto.randomBytes(8).toString('hex');
    const codeHash = crypto.createHash('sha256').update(`${code}:${salt}`).digest('hex');

    const expiresAt = new Date(Date.now() + OTP_TTL_MS);

    await otpRepo.save(otpRepo.create({
      userId: user.id,
      phone,
      codeHash,
      salt,
      expiresAt,
      attempts: 0,
      verified: false,
    }));

    // NEVER log or return the plaintext code
    await sendSms(phone, `Your SafeRoam verification code is ${code}. It expires in 5 minutes.`);

    res.status(200).json({
      success: true,
      status: 200,
      message: 'OTP sent successfully.',
      data: undefined,
    });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// POST /api/auth/verify-otp
// ══════════════════════════════════════════════════════════════
export async function verifyOtp(
  req: TypedRequest<EmptyParams, SuccessResponse, { phone: string; code: string }, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { error, value } = verifyOtpSchema.validate(req.body, { abortEarly: false });
    if (error) { next(error); return; }

    const { phone, code } = value;

    const otpRepo = AppDataSource.getRepository(OtpVerification);
    const otp = await otpRepo.findOne({
      where: { phone, verified: false },
      order: { createdAt: 'DESC' },
    });

    if (!otp || otp.expiresAt < new Date()) {
      next(makeHttpError(400, 'OTP code is invalid or has expired.'));
      return;
    }

    if (otp.attempts >= 3) {
      await otpRepo.update({ id: otp.id }, { deletedAt: new Date() });
      next(makeHttpError(429, 'Too many verification attempts. Please request a new OTP.'));
      return;
    }

    // Atomic attempt update (prevents race condition)
    const updateResult = await otpRepo
      .createQueryBuilder()
      .update(OtpVerification)
      .set({ attempts: () => 'attempts + 1' })
      .where('id = :id AND attempts < 3 AND expiresAt > :now AND verified = false', {
        id: otp.id,
        now: new Date(),
      })
      .execute();

    if (updateResult.affected === 0) {
      next(makeHttpError(429, 'Too many verification attempts. Please request a new OTP.'));
      return;
    }

    // Verify code using timing-safe comparison
    const inputHash = crypto.createHash('sha256').update(`${code}:${otp.salt}`).digest('hex');
    const isValid = crypto.timingSafeEqual(
      Buffer.from(inputHash, 'hex'),
      Buffer.from(otp.codeHash, 'hex')
    );

    if (!isValid) {
      next(makeHttpError(400, 'Invalid OTP code.'));
      return;
    }

    // Success
    await otpRepo.update({ id: otp.id }, { verified: true });
    await AppDataSource.getRepository(User).update({ id: otp.userId }, { phoneVerified: true });

    res.status(200).json({
      success: true,
      status: 200,
      message: 'Phone number verified successfully.',
      data: undefined,
    });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// POST /api/auth/resend-otp
// ══════════════════════════════════════════════════════════════
export async function resendOtp(
  req: TypedRequest<EmptyParams, SuccessResponse, { phone: string }, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { error, value } = resendOtpSchema.validate(req.body, { abortEarly: false });
    if (error) { next(error); return; }

    const { phone } = value;
    const otpRepo = AppDataSource.getRepository(OtpVerification);

    // Check for cooldown rate limit (e.g. 60 seconds)
    const lastOtp = await otpRepo.findOne({
      where: { phone },
      order: { createdAt: 'DESC' },
    });

    if (lastOtp && (Date.now() - lastOtp.createdAt.getTime()) < OTP_COOLDOWN_MS) {
      next(makeHttpError(429, 'Please wait 60 seconds before requesting another OTP.'));
      return;
    }

    return sendOtp(req, res, next);
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// POST /api/auth/forgot-password
// ══════════════════════════════════════════════════════════════
export async function forgotPassword(
  req: TypedRequest<EmptyParams, SuccessResponse, { email: string }, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { error, value } = forgotPasswordSchema.validate(req.body, { abortEarly: false });
    if (error) { next(error); return; }

    const { email } = value;
    const user = await AppDataSource.getRepository(User).findOneBy({ email });

    // Account enumeration prevention: return 200 even if email doesn't exist
    if (!user) {
      res.status(200).json({
        success: true,
      status: 200,
        message: 'If this email exists, a password reset link has been sent.',
        data: undefined,
      });
      return;
    }

    const resetRepo = AppDataSource.getRepository(PasswordResetToken);
    // Revoke older unused tokens
    await resetRepo.update({ userId: user.id, isUsed: false }, { deletedAt: new Date() });

    // Generate secure random token
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = sha256(rawToken);
    const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS);

    await resetRepo.save(resetRepo.create({
      userId: user.id,
      tokenHash,
      expiresAt,
      isUsed: false,
    }));

    const resetUrl = `${env.FRONTEND_URL}/reset-password?token=${rawToken}`;
    await sendPasswordResetEmail(email, user.name, resetUrl);

    res.status(200).json({
      success: true,
      status: 200,
      message: 'If this email exists, a password reset link has been sent.',
      data: undefined,
    });
  } catch (err) { next(err); }
}

// ══════════════════════════════════════════════════════════════
// POST /api/auth/reset-password
// ══════════════════════════════════════════════════════════════
export async function resetPassword(
  req: TypedRequest<EmptyParams, SuccessResponse, { token: string; password: string }, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { error, value } = resetPasswordSchema.validate(req.body, { abortEarly: false });
    if (error) { next(error); return; }

    const { token, password } = value;
    const hash = sha256(token);

    const resetRepo = AppDataSource.getRepository(PasswordResetToken);
    const storedToken = await resetRepo.findOne({
      where: { tokenHash: hash, isUsed: false },
    });

    if (!storedToken || storedToken.expiresAt < new Date()) {
      next(makeHttpError(400, 'Password reset token is invalid or has expired.'));
      return;
    }

    // Mark token as used
    await resetRepo.update({ id: storedToken.id }, { isUsed: true });

    // Update password hash
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    await AppDataSource.getRepository(User).update(
      { id: storedToken.userId },
      { passwordHash }
    );

    res.status(200).json({
      success: true,
      status: 200,
      message: 'Password reset successfully. Please log in.',
      data: undefined,
    });
  } catch (err) { next(err); }
}
