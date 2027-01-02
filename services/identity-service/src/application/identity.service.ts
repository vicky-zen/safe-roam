import crypto from 'node:crypto';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  buildCursorPage,
  buildOtpAuthUri,
  ConflictError,
  DATA_RETENTION_POLICY,
  describeUserAgent,
  findMatchingTotpStep,
  ForbiddenError,
  generateRecoveryCodes,
  generateTotpSecret,
  isAdminRole,
  KAFKA_TOPICS,
  listAdminPermissions,
  MemoryLoginLockoutStore,
  MfaRequiredError,
  normalizeAdminRole,
  normalizeUserPreferences,
  NotFoundError,
  pseudonymizeSubjectId,
  RateLimitError,
  REFRESH_TOKEN_TTL_SECONDS,
  signRefreshToken,
  UnauthorizedError,
  ValidationError,
  verifySignedRefreshToken,
  verifySignedRefreshTokenIgnoreExpiry,
  verifySignedSessionTokenIgnoreExpiry,
  verifyTotpCode,
  type DuressDetectedPayload,
  type LoginLockoutStore,
  type OutboxFlushResult,
  type OutboxStore,
  type UserPreferences,
  type UserRole,
  type VerificationChannel,
} from '@saferoam/contracts';
import {
  assertStrongPassword,
  derivePasswordHash,
  hashOpaqueToken,
  MfaSecretCipher,
  resolveMfaEncryptionKey,
  signSessionToken,
  timingSafePasswordMatch,
  verifySignedSessionToken,
  type AdminUserProjection,
  type IdentityRepository,
  type IdentityUser,
  type ListUsersOptions,
  type SessionClaims,
  type TrustedContact,
} from '../domain/models.js';

function toAdminUserProjection(user: IdentityUser): AdminUserProjection {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role && isAdminRole(user.role) ? user.role : 'user',
    isSuspended: Boolean(user.isSuspended),
    suspensionReason: user.suspensionReason ?? null,
    mfaEnabled: Boolean(user.mfaEnabled),
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

const MAX_FAILED_LOGIN_PER_ACCOUNT = 5;
const MAX_FAILED_LOGIN_PER_IP = 20;
const FAILED_LOGIN_WINDOW_MS = 15 * 60_000;
const ACCOUNT_LOCKOUT_MS = 15 * 60_000;

const VERIFICATION_CODE_TTL_MS = 10 * 60_000;
const VERIFICATION_RESEND_COOLDOWN_MS = 60_000;
const VERIFICATION_MAX_ATTEMPTS = 5;
const VERIFICATION_DAILY_CAP = 5;
const VERIFICATION_IP_HOURLY_CAP = 10;
const VERIFICATION_DAY_MS = 24 * 60 * 60_000;
const VERIFICATION_HOUR_MS = 60 * 60_000;
const RESET_REQUEST_ACCOUNT_CAP = 5;
const RESET_REQUEST_IP_CAP = 10;
const DELETION_GRACE_PERIOD_MS = DATA_RETENTION_POLICY.accountGracePeriodDays * 24 * 60 * 60_000;

export interface VerificationDeliveryResult {
  readonly status: 'sent' | 'not_configured' | 'failed' | 'unavailable';
  readonly provider?: string;
}

export interface VerificationSendOutcome {
  readonly channel: VerificationChannel;
  readonly target: string;
  readonly alreadyVerified: boolean;
  readonly sent: boolean;
  readonly status: 'sent' | 'already_verified' | 'not_configured' | 'failed' | 'unavailable';
  readonly expiresAt?: string;
  readonly message?: string;
}

export interface IdentityServiceHooks {
  readonly now?: () => number;
  readonly flushOutbox?: () => Promise<OutboxFlushResult & { readonly lastError?: string }>;
  readonly lockoutStore?: LoginLockoutStore;
  readonly smsVerificationEnabled?: boolean;
  readonly publicAppUrl?: string;
  readonly exposeResetTokenPreview?: boolean;
  readonly onSendVerificationCode?: (input: {
    userId: string;
    channel: VerificationChannel;
    target: string;
    recipientName?: string;
    code: string;
    expiresAt: string;
  }) => Promise<VerificationDeliveryResult | void>;
  readonly onSendTransactionalEmail?: (input: {
    to: string;
    recipientName?: string;
    subject: string;
    textBody: string;
    eventKey: string;
  }) => Promise<VerificationDeliveryResult | void>;
  readonly onFinalizeUserDeletion?: (input: {
    userId: string;
    pseudonym: string;
    policy: typeof DATA_RETENTION_POLICY;
  }) => Promise<void>;
}

const REFRESH_GRACE_WINDOW_MS = 60_000;

interface RefreshGraceEntry {
  readonly sid: string;
  readonly userId: string;
  readonly nextRtid: string;
  readonly nextAccessJti: string;
  readonly rotatedAtMs: number;
  readonly encryptedTokens: string;
}

export class IdentityApplicationService {
  private readonly lockoutStore: LoginLockoutStore;
  private readonly now: () => number;
  private readonly verificationDailyCounts = new Map<string, number[]>();
  private readonly verificationIpCounts = new Map<string, number[]>();
  private readonly resetRequestCounts = new Map<string, number[]>();
  private readonly refreshGraceByPrevRtid = new Map<string, RefreshGraceEntry>();
  private readonly inFlightNativeRefresh = new Map<
    string,
    Promise<{ token: string; refreshToken: string; expiresIn: number }>
  >();
  private readonly refreshGraceKey: Buffer;

  constructor(
    private readonly repo: IdentityRepository,
    private readonly outbox: OutboxStore,
    private readonly signingSecret: string,
    private readonly mfaCipher: MfaSecretCipher = new MfaSecretCipher(resolveMfaEncryptionKey()),
    private readonly hooks: IdentityServiceHooks = {}
  ) {
    this.now = hooks.now ?? (() => Date.now());
    this.lockoutStore = hooks.lockoutStore ?? new MemoryLoginLockoutStore(this.now);
    this.refreshGraceKey = crypto
      .createHmac('sha256', this.signingSecret)
      .update('saferoam:identity:refresh-grace:v1')
      .digest();
  }

  private consumeSlidingWindow(
    store: Map<string, number[]>,
    key: string,
    limit: number,
    windowMs: number,
    nowMs: number
  ): { allowed: boolean; retryAfterSec: number } {
    const cutoff = nowMs - windowMs;
    const recent = (store.get(key) ?? []).filter((ts) => ts > cutoff);
    if (recent.length >= limit) {
      store.set(key, recent);
      const oldest = recent[0] ?? nowMs;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
      return { allowed: false, retryAfterSec };
    }
    recent.push(nowMs);
    store.set(key, recent);
    return { allowed: true, retryAfterSec: 0 };
  }

  private isSmsVerificationEnabled(): boolean {
    if (typeof this.hooks.smsVerificationEnabled === 'boolean') {
      return this.hooks.smsVerificationEnabled;
    }
    return process.env.SMS_VERIFICATION_ENABLED?.trim().toLowerCase() === 'true';
  }

  private async checkLoginLockout(key: string): Promise<void> {
    const status = await this.lockoutStore.check(key);
    if (status.locked) {
      throw new RateLimitError(
        'Too many failed login attempts. Account temporarily locked for security.',
        Math.max(1, status.retryAfterSec)
      );
    }
  }

  private async recordLoginFailure(
    key: string,
    maxAttempts: number,
    email: string,
    remoteAddress: string | undefined,
    traceparent: string | undefined,
    reason: string
  ): Promise<void> {
    const now = this.now();
    const result = await this.lockoutStore.recordFailure(
      key,
      maxAttempts,
      FAILED_LOGIN_WINDOW_MS,
      ACCOUNT_LOCKOUT_MS
    );

    const ipHash = remoteAddress
      ? crypto.createHash('sha256').update(remoteAddress).digest('hex')
      : null;

    await this.outbox.enqueue(
      'identity-service',
      KAFKA_TOPICS.AUDIT_EVENTS,
      result.locked ? 'security.account_locked' : 'security.login_failed',
      'auth',
      crypto.createHash('sha256').update(email || 'unknown').digest('hex').slice(0, 16),
      {
        actorId: null,
        actorRole: 'anonymous',
        action: result.locked ? 'auth.account_locked' : 'auth.login_failed',
        resourceType: 'session',
        resourceId: null,
        outcome: 'failure',
        ipHash,
        reason,
        attemptCount: result.attemptCount,
      },
      `auth-fail:${key}:${now}`,
      traceparent
    );
  }

  private async clearLoginFailures(key: string): Promise<void> {
    await this.lockoutStore.clear(key);
  }

  public async register(input: {
    name?: string;
    email?: string;
    phone?: string;
    password?: string;
    duressPassword?: string;
    termsAccepted?: boolean;
    privacyAccepted?: boolean;
    remoteAddress?: string;
  }): Promise<{
    id: string;
    name: string;
    email: string;
    phone: string;
    verification?: {
      email?: VerificationSendOutcome;
      phone?: VerificationSendOutcome;
    };
  }> {
    const name = String(input.name ?? '').trim();
    const email = String(input.email ?? '').trim().toLowerCase();
    const phone = String(input.phone ?? '').trim();
    const password = String(input.password ?? '');

    if (!name || !email || !phone) {
      throw new ValidationError('Name, email, and phone number are required.');
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new ValidationError('A valid email address is required.');
    }
    assertStrongPassword(password, 'Password');
    if (!input.termsAccepted || !input.privacyAccepted) {
      throw new ValidationError('You must accept the Terms of Service and Privacy Policy.');
    }
    if (input.duressPassword) {
      assertStrongPassword(input.duressPassword, 'Duress password');
      if (input.duressPassword === password) {
        throw new ValidationError('Duress password must be different from your primary password.');
      }
    }

    const existing = await this.repo.findUserByEmail(email);
    if (existing) {
      // Anti-enumeration: return the same success shape without creating a duplicate
      // and notify the existing account holder via transactional email.
      if (this.hooks.onSendTransactionalEmail) {
        await this.hooks
          .onSendTransactionalEmail({
            to: existing.email,
            recipientName: existing.name,
            subject: 'SafeRoam sign-up attempt with your email',
            textBody:
              'Someone tried to create a SafeRoam account using this email address. Your existing account is unchanged. If this was you, sign in or reset your password.',
            eventKey: `dup-reg:${existing.id}:${Math.floor(this.now() / 60_000)}`,
          })
          .catch(() => undefined);
      }
      return {
        id: crypto.randomUUID(),
        name,
        email,
        phone,
        verification: {
          email: {
            channel: 'email',
            target: email,
            alreadyVerified: false,
            sent: true,
            status: 'sent',
          },
        },
      };
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const duressSalt = input.duressPassword ? crypto.randomBytes(16).toString('hex') : null;
    const now = new Date(this.now()).toISOString();
    const user: IdentityUser = {
      id: crypto.randomUUID(),
      name,
      email,
      phone,
      role: 'user',
      salt,
      passwordHash: derivePasswordHash(password, salt).toString('hex'),
      duressSalt,
      duressHash:
        input.duressPassword && duressSalt
          ? derivePasswordHash(input.duressPassword, duressSalt).toString('hex')
          : null,
      mfaEnabled: false,
      mfaSecret: null,
      mfaRecoveryCodeHashes: [],
      fcmToken: null,
      createdAt: now,
      updatedAt: now,
    };

    await this.repo.createUser(user);

    // Send email verification code on registration; never fail registration if delivery fails.
    let emailOutcome: VerificationSendOutcome | undefined;
    try {
      emailOutcome = await this.requestVerification(user.id, 'email', input.remoteAddress);
    } catch {
      emailOutcome = {
        channel: 'email',
        target: user.email,
        alreadyVerified: false,
        sent: false,
        status: 'failed',
        message: "We couldn't send the code. Try again.",
      };
    }

    // Only attempt phone OTP if SMS verification is enabled and a phone was provided.
    let phoneOutcome: VerificationSendOutcome | undefined;
    if (user.phone && this.isSmsVerificationEnabled()) {
      try {
        phoneOutcome = await this.requestVerification(user.id, 'phone', input.remoteAddress);
      } catch {
        phoneOutcome = {
          channel: 'phone',
          target: user.phone,
          alreadyVerified: false,
          sent: false,
          status: 'failed',
          message: "We couldn't send the code. Try again.",
        };
      }
    }

    return {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      verification: {
        ...(emailOutcome ? { email: emailOutcome } : {}),
        ...(phoneOutcome ? { phone: phoneOutcome } : {}),
      },
    };
  }

  public async login(input: {
    email?: string;
    password?: string;
    totpCode?: string;
    recoveryCode?: string;
    remoteAddress?: string;
    userAgent?: string;
    traceparent?: string;
    includeRefreshToken?: boolean;
  }): Promise<{
    token: string;
    refreshToken?: string;
    expiresIn: number;
    deletionCanceled?: boolean;
    user: {
      id: string;
      email: string;
      name: string;
      phone: string;
      role: UserRole;
      hasDuressPassword: boolean;
      mfaEnabled: boolean;
      mfaEnrollmentRequired: boolean;
      mfaRecoveryCodesRemaining: number;
      emailVerified: boolean;
      phoneVerified: boolean;
    };
  }> {
    const email = String(input.email ?? '').trim().toLowerCase();
    const password = String(input.password ?? '');
    const emailKey = `email:${email}`;
    const ipKey = input.remoteAddress ? `ip:${input.remoteAddress}` : null;

    await this.checkLoginLockout(emailKey);
    if (ipKey) await this.checkLoginLockout(ipKey);

    const user = await this.repo.findUserByEmailIncludingPendingDeletion(email);
    if (!user) {
      // Constant-work decoy scrypt to resist account enumeration via timing
      derivePasswordHash(password, '0000000000000000');
      await this.recordLoginFailure(
        emailKey,
        MAX_FAILED_LOGIN_PER_ACCOUNT,
        email,
        input.remoteAddress,
        input.traceparent,
        'invalid_credentials'
      );
      if (ipKey) {
        await this.recordLoginFailure(
          ipKey,
          MAX_FAILED_LOGIN_PER_IP,
          email,
          input.remoteAddress,
          input.traceparent,
          'invalid_credentials'
        );
      }
      throw new UnauthorizedError('Invalid email or password.');
    }

    const normalMatch = timingSafePasswordMatch(password, user.salt, user.passwordHash);
    const effectiveDuressSalt = user.duressSalt ?? user.salt;
    const duressMatch = timingSafePasswordMatch(password, effectiveDuressSalt, user.duressHash);
    if (!normalMatch && !duressMatch) {
      await this.recordLoginFailure(
        emailKey,
        MAX_FAILED_LOGIN_PER_ACCOUNT,
        email,
        input.remoteAddress,
        input.traceparent,
        'invalid_credentials'
      );
      if (ipKey) {
        await this.recordLoginFailure(
          ipKey,
          MAX_FAILED_LOGIN_PER_IP,
          email,
          input.remoteAddress,
          input.traceparent,
          'invalid_credentials'
        );
      }
      throw new UnauthorizedError('Invalid email or password.');
    }

    const isDuress = !normalMatch && duressMatch;
    if (!isDuress && user.isSuspended) {
      throw new ForbiddenError('This account has been suspended by an administrator.');
    }

    const loginNowMs = this.now();
    if (user.deletionFinalizedAt) {
      throw new UnauthorizedError('Invalid email or password.');
    }
    if (user.deletionScheduledFor && Date.parse(user.deletionScheduledFor) <= loginNowMs) {
      throw new ForbiddenError('The deletion grace period for this account has expired.');
    }

    // Enforce RFC 6238 TOTP MFA on standard logins when enrolled.
    // Covert duress logins bypass MFA prompt intentionally so a coerced user triggers silent SOS without alerting the coercer.
    let mfaVerified = false;
    if (!isDuress && user.mfaEnabled && user.mfaSecret) {
      const providedTotp = String(input.totpCode ?? '').trim();
      const providedRecovery = String(input.recoveryCode ?? '').trim().toUpperCase();
      if (!providedTotp && !providedRecovery) {
        throw new MfaRequiredError('Multi-factor authentication code required.', 401, {
          mfaRequired: true,
        });
      }

      if (providedTotp) {
        const plaintextSecret = this.mfaCipher.decrypt(user.mfaSecret, user.id);
        if (verifyTotpCode(plaintextSecret, providedTotp)) {
          mfaVerified = true;
        }
      } else if (providedRecovery) {
        const recoveryHash = hashOpaqueToken(providedRecovery);
        const hashes = user.mfaRecoveryCodeHashes ?? [];
        const matchIdx = hashes.indexOf(recoveryHash);
        if (matchIdx !== -1) {
          mfaVerified = true;
          const remaining = hashes.filter((_, idx) => idx !== matchIdx);
          await this.repo.updateMfaConfig(user.id, {
            mfaEnabled: true,
            mfaSecret: user.mfaSecret,
            mfaRecoveryCodeHashes: remaining,
          });
          user.mfaRecoveryCodeHashes = remaining;
        }
      }

      if (!mfaVerified) {
        await this.recordLoginFailure(
          emailKey,
          MAX_FAILED_LOGIN_PER_ACCOUNT,
          email,
          input.remoteAddress,
          input.traceparent,
          'invalid_mfa_code'
        );
        throw new UnauthorizedError('Invalid multi-factor authentication code.');
      }
    }

    await this.clearLoginFailures(emailKey);
    if (ipKey) await this.clearLoginFailures(ipKey);

    let deletionCanceled = false;
    if (!isDuress && user.deletedAt && user.deletionScheduledFor && Date.parse(user.deletionScheduledFor) > loginNowMs) {
      await this.repo.cancelAccountDeletion(user.id);
      user.deletedAt = null;
      user.deletionRequestedAt = null;
      user.deletionScheduledFor = null;
      deletionCanceled = true;
      await this.outbox.enqueue(
        'identity-service',
        KAFKA_TOPICS.AUDIT_EVENTS,
        'account.deletion_canceled',
        'user',
        user.id,
        {
          subjectPseudonym: pseudonymizeSubjectId(user.id, this.signingSecret),
          canceledAt: new Date(loginNowMs).toISOString(),
        },
        `account-delete-cancel:${user.id}:${loginNowMs}`,
        input.traceparent
      );
    }

    const role: UserRole = user.role && isAdminRole(user.role) ? user.role : 'user';
    const sessionJti = crypto.randomUUID();
    const sessionSid = crypto.randomUUID();
    const token = signSessionToken(
      {
        sub: user.id,
        email: user.email,
        name: user.name,
        role,
        isAdmin: isAdminRole(role),
        isDuress,
        mfaVerified,
        jti: sessionJti,
        sid: sessionSid,
      },
      this.signingSecret,
      ACCESS_TOKEN_TTL_SECONDS,
      input.includeRefreshToken ? loginNowMs : undefined
    );

    const refreshToken = input.includeRefreshToken
      ? signRefreshToken(
          {
            sub: user.id,
            role,
            isAdmin: isAdminRole(role),
            isDuress,
            mfaVerified,
            sid: sessionSid,
            jti: sessionJti,
            rtid: crypto.randomUUID(),
          },
          this.signingSecret,
          REFRESH_TOKEN_TTL_SECONDS,
          loginNowMs
        )
      : undefined;

    const sessionExpiresMs = input.includeRefreshToken
      ? loginNowMs + REFRESH_TOKEN_TTL_SECONDS * 1000
      : loginNowMs + ACCESS_TOKEN_TTL_SECONDS * 1000;
    const sessionCreatedIso = new Date(loginNowMs).toISOString();
    await this.repo.upsertUserSession({
      jti: sessionJti,
      userId: user.id,
      deviceLabel: describeUserAgent(input.userAgent),
      userAgent: input.userAgent ? input.userAgent.slice(0, 512) : null,
      ipAddress: input.remoteAddress ? input.remoteAddress.slice(0, 128) : null,
      createdAt: sessionCreatedIso,
      lastSeenAt: sessionCreatedIso,
      expiresAt: new Date(sessionExpiresMs).toISOString(),
      revokedAt: null,
    });

    if (isDuress) {
      const nowMs = this.hooks.now ? this.hooks.now() : Date.now();
      const minuteBucket = Math.floor(nowMs / 60_000);
      const payload: DuressDetectedPayload = {
        userId: user.id,
        userName: user.name,
        detectedAt: new Date(nowMs).toISOString(),
        ipHash: input.remoteAddress
          ? crypto.createHash('sha256').update(input.remoteAddress).digest('hex')
          : null,
        covert: true,
      };
      await this.outbox.enqueue(
        'identity-service',
        KAFKA_TOPICS.IDENTITY_DURESS_DETECTED,
        'identity.duress_detected',
        'user',
        user.id,
        payload,
        `duress:${user.id}:${minuteBucket}`,
        input.traceparent
      );
      if (this.hooks.flushOutbox) {
        // Best-effort immediate dispatch; never fail or alter the covert login response
        await this.hooks.flushOutbox().catch(() => undefined);
      }
    }

    return {
      token,
      ...(refreshToken ? { refreshToken } : {}),
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
      ...(deletionCanceled ? { deletionCanceled: true } : {}),
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        phone: user.phone,
        role,
        hasDuressPassword: Boolean(user.duressHash),
        mfaEnabled: Boolean(user.mfaEnabled),
        mfaEnrollmentRequired: isAdminRole(role) && !user.mfaEnabled,
        mfaRecoveryCodesRemaining: user.mfaRecoveryCodeHashes?.length ?? 0,
        emailVerified: Boolean(user.emailVerified),
        phoneVerified: Boolean(user.phoneVerified),
      },
    };
  }

  private revocationExpiresAtIso(nowMs: number, expSeconds?: number): string {
    const minExpiryMs = nowMs + REFRESH_TOKEN_TTL_SECONDS * 1000;
    const tokenExpiryMs = typeof expSeconds === 'number' && Number.isFinite(expSeconds) ? expSeconds * 1000 : 0;
    return new Date(Math.max(minExpiryMs, tokenExpiryMs)).toISOString();
  }

  private encryptGraceTokens(accessToken: string, refreshToken: string): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.refreshGraceKey, iv);
    const ct = Buffer.concat([
      cipher.update(JSON.stringify({ accessToken, refreshToken }), 'utf8'),
      cipher.final(),
    ]);
    const tag = cipher.getAuthTag();
    return `${iv.toString('base64url')}.${tag.toString('base64url')}.${ct.toString('base64url')}`;
  }

  private decryptGraceTokens(encoded: string): { accessToken: string; refreshToken: string } | null {
    const [ivB64, tagB64, ctB64] = encoded.split('.');
    if (!ivB64 || !tagB64 || !ctB64) return null;
    try {
      const decipher = crypto.createDecipheriv(
        'aes-256-gcm',
        this.refreshGraceKey,
        Buffer.from(ivB64, 'base64url')
      );
      decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
      const plain = Buffer.concat([
        decipher.update(Buffer.from(ctB64, 'base64url')),
        decipher.final(),
      ]).toString('utf8');
      const parsed = JSON.parse(plain) as { accessToken?: string; refreshToken?: string };
      if (!parsed.accessToken || !parsed.refreshToken) return null;
      return { accessToken: parsed.accessToken, refreshToken: parsed.refreshToken };
    } catch {
      return null;
    }
  }

  private pruneExpiredGraceEntries(nowMs: number): void {
    for (const [prevRtid, entry] of this.refreshGraceByPrevRtid.entries()) {
      if (nowMs - entry.rotatedAtMs > REFRESH_GRACE_WINDOW_MS) {
        this.refreshGraceByPrevRtid.delete(prevRtid);
      }
    }
  }

  private deleteGraceEntriesForSid(sid: string): void {
    for (const [prevRtid, entry] of this.refreshGraceByPrevRtid.entries()) {
      if (entry.sid === sid) {
        this.refreshGraceByPrevRtid.delete(prevRtid);
      }
    }
  }

  private deleteGraceEntryProducing(rtid: string): void {
    for (const [prevRtid, entry] of this.refreshGraceByPrevRtid.entries()) {
      if (entry.nextRtid === rtid) {
        this.refreshGraceByPrevRtid.delete(prevRtid);
      }
    }
  }

  public async refreshNativeSession(
    refreshToken: string | null,
    meta?: { remoteAddress?: string; userAgent?: string }
  ): Promise<{ token: string; refreshToken: string; expiresIn: number }> {
    if (!refreshToken) {
      throw new UnauthorizedError('Authentication required.');
    }
    const nowMs = this.now();
    const claims = verifySignedRefreshToken(refreshToken, this.signingSecret, nowMs);
    if (!claims) {
      throw new UnauthorizedError('Session expired or revoked.');
    }

    // Coalesce concurrent requests presenting the exact same refresh token in-process.
    const inflight = this.inFlightNativeRefresh.get(claims.rtid);
    if (inflight) {
      return inflight;
    }

    const work = this.executeNativeRefresh(claims, nowMs, meta);
    this.inFlightNativeRefresh.set(claims.rtid, work);
    try {
      return await work;
    } finally {
      if (this.inFlightNativeRefresh.get(claims.rtid) === work) {
        this.inFlightNativeRefresh.delete(claims.rtid);
      }
    }
  }

  private async executeNativeRefresh(
    claims: NonNullable<ReturnType<typeof verifySignedRefreshToken>>,
    nowMs: number,
    meta?: { remoteAddress?: string; userAgent?: string }
  ): Promise<{ token: string; refreshToken: string; expiresIn: number }> {
    const revExpIso = this.revocationExpiresAtIso(nowMs, claims.exp);
    this.pruneExpiredGraceEntries(nowMs);

    const [sidRevoked, user] = await Promise.all([
      this.repo.isSessionRevoked(claims.sid),
      this.repo.findUserById(claims.sub),
    ]);
    if (sidRevoked) {
      this.deleteGraceEntriesForSid(claims.sid);
      throw new UnauthorizedError('Session expired or revoked.');
    }
    if (!user || user.deletedAt || user.deletionFinalizedAt) {
      throw new UnauthorizedError('Account not found.');
    }
    if (!claims.isDuress && user.isSuspended) {
      throw new ForbiddenError('This account has been suspended by an administrator.');
    }
    if (user.sessionRevokedBefore) {
      const revokedBeforeMs = Date.parse(user.sessionRevokedBefore);
      const issuedAtMs =
        typeof claims.iatMs === 'number' && Number.isFinite(claims.iatMs)
          ? claims.iatMs
          : claims.iat * 1000;
      if (Number.isFinite(revokedBeforeMs) && issuedAtMs <= revokedBeforeMs) {
        throw new UnauthorizedError('Session expired or revoked.');
      }
    }

    // Atomically consume this refresh token (PostgreSQL ON CONFLICT DO NOTHING prevents parallel double-rotation).
    const consumed = await this.repo.tryRevokeSession(claims.rtid, revExpIso);
    if (!consumed) {
      const grace = this.refreshGraceByPrevRtid.get(claims.rtid);
      if (
        grace &&
        grace.sid === claims.sid &&
        grace.userId === claims.sub &&
        nowMs - grace.rotatedAtMs <= REFRESH_GRACE_WINDOW_MS
      ) {
        const [nextRtidRevoked, nextJtiRevoked] = await Promise.all([
          this.repo.isSessionRevoked(grace.nextRtid),
          this.repo.isSessionRevoked(grace.nextAccessJti),
        ]);
        if (!nextRtidRevoked && !nextJtiRevoked) {
          const recovered = this.decryptGraceTokens(grace.encryptedTokens);
          if (recovered) {
            // Return the exact same single rotated token pair — never create a second valid chain.
            return {
              token: recovered.accessToken,
              refreshToken: recovered.refreshToken,
              expiresIn: ACCESS_TOKEN_TTL_SECONDS,
            };
          }
        }
      }

      // True reuse (older than immediately previous token, outside 60s grace window, or already rotated further):
      // revoke the entire session family for the full 30-day refresh lifetime.
      this.deleteGraceEntriesForSid(claims.sid);
      await this.repo.revokeSession(claims.sid, revExpIso);
      await this.repo.revokeSession(claims.jti, revExpIso);
      if (grace) {
        await this.repo.revokeSession(grace.nextRtid, revExpIso);
        await this.repo.revokeSession(grace.nextAccessJti, revExpIso);
      }
      await this.repo.revokeUserSession(claims.sub, claims.sid, new Date(nowMs).toISOString()).catch(() => undefined);
      await this.repo.revokeUserSession(claims.sub, claims.jti, new Date(nowMs).toISOString()).catch(() => undefined);
      throw new UnauthorizedError('Session expired or revoked.');
    }

    const jtiRevoked = await this.repo.isSessionRevoked(claims.jti);
    if (jtiRevoked) {
      throw new UnauthorizedError('Session expired or revoked.');
    }

    // Revoke the previous access token for the full 30-day refresh lifetime.
    await this.repo.revokeSession(claims.jti, revExpIso);

    // Since claims.rtid is now rotating forward, the token that produced claims.rtid is no longer immediately previous.
    this.deleteGraceEntryProducing(claims.rtid);

    const role: UserRole = user.role && isAdminRole(user.role) ? user.role : 'user';
    const nextJti = crypto.randomUUID();
    const nextRtid = crypto.randomUUID();
    const nextIsDuress = Boolean(claims.isDuress);
    const nextMfaVerified = Boolean(claims.mfaVerified) && Boolean(user.mfaEnabled) && !nextIsDuress;

    const nextAccessToken = signSessionToken(
      {
        sub: user.id,
        email: user.email,
        name: user.name,
        role,
        isAdmin: isAdminRole(role),
        isDuress: nextIsDuress,
        mfaVerified: nextMfaVerified,
        jti: nextJti,
        sid: claims.sid,
      },
      this.signingSecret,
      ACCESS_TOKEN_TTL_SECONDS,
      nowMs
    );

    const nextRefreshToken = signRefreshToken(
      {
        sub: user.id,
        role,
        isAdmin: isAdminRole(role),
        isDuress: nextIsDuress,
        mfaVerified: nextMfaVerified,
        sid: claims.sid,
        jti: nextJti,
        rtid: nextRtid,
      },
      this.signingSecret,
      REFRESH_TOKEN_TTL_SECONDS,
      nowMs
    );

    this.refreshGraceByPrevRtid.set(claims.rtid, {
      sid: claims.sid,
      userId: user.id,
      nextRtid,
      nextAccessJti: nextJti,
      rotatedAtMs: nowMs,
      encryptedTokens: this.encryptGraceTokens(nextAccessToken, nextRefreshToken),
    });

    const sessionIso = new Date(nowMs).toISOString();
    await this.repo.upsertUserSession({
      jti: claims.sid,
      userId: user.id,
      deviceLabel: describeUserAgent(meta?.userAgent),
      userAgent: meta?.userAgent ? meta.userAgent.slice(0, 512) : null,
      ipAddress: meta?.remoteAddress ? meta.remoteAddress.slice(0, 128) : null,
      createdAt: sessionIso,
      lastSeenAt: sessionIso,
      expiresAt: new Date(nowMs + REFRESH_TOKEN_TTL_SECONDS * 1000).toISOString(),
      revokedAt: null,
    });

    return {
      token: nextAccessToken,
      refreshToken: nextRefreshToken,
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    };
  }

  public async refreshSession(
    currentToken: string | null,
    meta?: { remoteAddress?: string; userAgent?: string }
  ): Promise<{ token: string; expiresIn: number }> {
    if (!currentToken) {
      throw new UnauthorizedError('Authentication required.');
    }
    const claims = await this.verifyAccessToken(currentToken);
    if (!claims) {
      throw new UnauthorizedError('Session expired or revoked.');
    }
    const user = await this.repo.findUserById(claims.sub);
    if (!user) {
      throw new UnauthorizedError('Account not found.');
    }

    const nowMs = this.now();
    // Rotate session token: revoke the old jti for the full refresh-token lifetime and mint a fresh short-lived token
    await this.repo.revokeSession(claims.jti, this.revocationExpiresAtIso(nowMs, claims.exp));

    const role: UserRole = user.role && isAdminRole(user.role) ? user.role : 'user';
    const nextJti = crypto.randomUUID();
    const nextToken = signSessionToken(
      {
        sub: user.id,
        email: user.email,
        name: user.name,
        role,
        isAdmin: isAdminRole(role),
        isDuress: claims.isDuress,
        mfaVerified: Boolean(claims.mfaVerified) && Boolean(user.mfaEnabled) && !claims.isDuress,
        jti: nextJti,
      },
      this.signingSecret,
      900,
      nowMs
    );

    const sessionIso = new Date(nowMs).toISOString();
    await this.repo.upsertUserSession({
      jti: nextJti,
      userId: user.id,
      deviceLabel: describeUserAgent(meta?.userAgent),
      userAgent: meta?.userAgent ? meta.userAgent.slice(0, 512) : null,
      ipAddress: meta?.remoteAddress ? meta.remoteAddress.slice(0, 128) : null,
      createdAt: sessionIso,
      lastSeenAt: sessionIso,
      expiresAt: new Date(nowMs + 900_000).toISOString(),
      revokedAt: null,
    });

    return { token: nextToken, expiresIn: 900 };
  }

  public async enrollMfa(userId: string): Promise<{
    secret: string;
    otpauthUri: string;
    recoveryCodes: string[];
  }> {
    const user = await this.repo.findUserById(userId);
    if (!user) throw new NotFoundError('User not found.');
    if (user.mfaEnabled) {
      throw new ConflictError(
        'Disable multi-factor authentication with re-authentication before enrolling a new authenticator.'
      );
    }
    const secret = generateTotpSecret();
    const encryptedSecret = this.mfaCipher.encrypt(secret, userId);
    const recoveryCodes = generateRecoveryCodes(8);
    const recoveryHashes = recoveryCodes.map((code) => hashOpaqueToken(code));

    await this.repo.updateMfaConfig(userId, {
      mfaEnabled: false,
      mfaSecret: encryptedSecret,
      mfaRecoveryCodeHashes: recoveryHashes,
    });

    return {
      secret,
      otpauthUri: buildOtpAuthUri('SafeRoam', user.email, secret),
      recoveryCodes,
    };
  }

  public async confirmMfa(
    userId: string,
    totpCode: string,
    currentToken?: string | null,
    includeRefreshToken = false
  ): Promise<{
    mfaEnabled: true;
    mfaRecoveryCodesRemaining: number;
    token: string;
    refreshToken?: string;
    expiresIn: number;
  }> {
    const user = await this.repo.findUserById(userId);
    if (!user) throw new NotFoundError('User not found.');
    if (!user.mfaSecret) {
      throw new ValidationError('MFA enrollment has not been initiated.');
    }
    const plaintextSecret = this.mfaCipher.decrypt(user.mfaSecret, user.id);
    if (!verifyTotpCode(plaintextSecret, totpCode)) {
      throw new ValidationError('Invalid authenticator verification code.');
    }
    const recoveryHashes = user.mfaRecoveryCodeHashes ?? [];
    await this.repo.updateMfaConfig(userId, {
      mfaEnabled: true,
      mfaSecret: user.mfaSecret,
      mfaRecoveryCodeHashes: recoveryHashes,
    });

    const nowMs = this.now();
    let isDuress = false;
    let sid: string = crypto.randomUUID();
    if (currentToken) {
      const existingClaims = verifySignedSessionToken(currentToken, this.signingSecret, nowMs);
      if (existingClaims && existingClaims.sub === user.id) {
        isDuress = Boolean(existingClaims.isDuress);
        sid =
          existingClaims.sid && existingClaims.sid !== existingClaims.jti
            ? existingClaims.sid
            : crypto.randomUUID();
        await this.repo.revokeSession(existingClaims.jti, this.revocationExpiresAtIso(nowMs, existingClaims.exp));
        this.deleteGraceEntriesForSid(sid);
      }
    }

    const role: UserRole = user.role && isAdminRole(user.role) ? user.role : 'user';
    const nextJti = crypto.randomUUID();
    const token = signSessionToken(
      {
        sub: user.id,
        email: user.email,
        name: user.name,
        role,
        isAdmin: isAdminRole(role),
        isDuress,
        mfaVerified: !isDuress,
        jti: nextJti,
        sid,
      },
      this.signingSecret,
      ACCESS_TOKEN_TTL_SECONDS,
      nowMs
    );
    const refreshToken = includeRefreshToken
      ? signRefreshToken(
          {
            sub: user.id,
            role,
            isAdmin: isAdminRole(role),
            isDuress,
            mfaVerified: !isDuress,
            sid,
            jti: nextJti,
            rtid: crypto.randomUUID(),
          },
          this.signingSecret,
          REFRESH_TOKEN_TTL_SECONDS,
          nowMs
        )
      : undefined;

    return {
      mfaEnabled: true,
      mfaRecoveryCodesRemaining: recoveryHashes.length,
      token,
      ...(refreshToken ? { refreshToken } : {}),
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    };
  }

  public async disableMfa(
    userId: string,
    currentPassword: string,
    proof: { totpCode?: string; recoveryCode?: string } | string,
    currentToken?: string | null,
    includeRefreshToken = false
  ): Promise<{ mfaEnabled: false; token: string; refreshToken?: string; expiresIn: number }> {
    const user = await this.repo.findUserById(userId);
    if (!user) throw new NotFoundError('User not found.');
    if (isAdminRole(user.role ?? 'user')) {
      throw new ForbiddenError('Administrators must keep multi-factor authentication enabled.');
    }
    if (!timingSafePasswordMatch(currentPassword, user.salt, user.passwordHash)) {
      throw new UnauthorizedError('Current password is incorrect.');
    }
    const totpCode = typeof proof === 'string' ? proof : String(proof.totpCode ?? '').trim();
    const recoveryCode =
      typeof proof === 'string' ? '' : String(proof.recoveryCode ?? '').trim().toUpperCase();

    if (user.mfaEnabled && user.mfaSecret) {
      let verified = false;
      if (totpCode) {
        const plaintextSecret = this.mfaCipher.decrypt(user.mfaSecret, user.id);
        verified = verifyTotpCode(plaintextSecret, totpCode);
      } else if (recoveryCode) {
        const recoveryHash = hashOpaqueToken(recoveryCode);
        verified = (user.mfaRecoveryCodeHashes ?? []).includes(recoveryHash);
      }
      if (!verified) {
        throw new ValidationError(
          recoveryCode
            ? 'Invalid recovery code.'
            : 'Invalid authenticator verification code.'
        );
      }
    }
    await this.repo.updateMfaConfig(userId, {
      mfaEnabled: false,
      mfaSecret: null,
      mfaRecoveryCodeHashes: [],
    });

    const nowMs = this.now();
    let isDuress = false;
    let sid: string = crypto.randomUUID();
    if (currentToken) {
      const existingClaims = verifySignedSessionToken(currentToken, this.signingSecret, nowMs);
      if (existingClaims && existingClaims.sub === user.id) {
        isDuress = Boolean(existingClaims.isDuress);
        sid =
          existingClaims.sid && existingClaims.sid !== existingClaims.jti
            ? existingClaims.sid
            : crypto.randomUUID();
        await this.repo.revokeSession(existingClaims.jti, this.revocationExpiresAtIso(nowMs, existingClaims.exp));
        this.deleteGraceEntriesForSid(sid);
      }
    }

    const role: UserRole = user.role && isAdminRole(user.role) ? user.role : 'user';
    const nextJti = crypto.randomUUID();
    const token = signSessionToken(
      {
        sub: user.id,
        email: user.email,
        name: user.name,
        role,
        isAdmin: isAdminRole(role),
        isDuress,
        mfaVerified: false,
        jti: nextJti,
        sid,
      },
      this.signingSecret,
      ACCESS_TOKEN_TTL_SECONDS,
      nowMs
    );
    const refreshToken = includeRefreshToken
      ? signRefreshToken(
          {
            sub: user.id,
            role,
            isAdmin: isAdminRole(role),
            isDuress,
            mfaVerified: false,
            sid,
            jti: nextJti,
            rtid: crypto.randomUUID(),
          },
          this.signingSecret,
          REFRESH_TOKEN_TTL_SECONDS,
          nowMs
        )
      : undefined;

    return {
      mfaEnabled: false,
      token,
      ...(refreshToken ? { refreshToken } : {}),
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    };
  }

  public async verifyAccessToken(token: string): Promise<SessionClaims | null> {
    const claims = verifySignedSessionToken(token, this.signingSecret, this.now());
    if (!claims) return null;
    const revoked = await this.repo.isSessionRevoked(claims.jti);
    if (revoked) return null;
    if (claims.sid && claims.sid !== claims.jti) {
      const familyRevoked = await this.repo.isSessionRevoked(claims.sid);
      if (familyRevoked) return null;
    }
    const user = await this.repo.findUserById(claims.sub);
    if (!user || user.deletedAt) return null;
    if (user.sessionRevokedBefore) {
      const revokedBeforeMs = Date.parse(user.sessionRevokedBefore);
      // Compare exact ms when present; otherwise fail closed using integer iat seconds.
      const issuedAtMs =
        typeof claims.iatMs === 'number' && Number.isFinite(claims.iatMs)
          ? claims.iatMs
          : claims.iat * 1000;
      if (Number.isFinite(revokedBeforeMs) && issuedAtMs <= revokedBeforeMs) {
        return null;
      }
    }
    return claims;
  }

  public async verifyStepUpMfa(
    userId: string,
    input: { totpCode?: string; recoveryCode?: string },
    remoteAddress?: string,
    traceparent?: string
  ): Promise<{ verified: true; method: 'totp' | 'recovery_code' }> {
    const lockoutKey = `mfa-stepup:${userId}`;
    await this.checkLoginLockout(lockoutKey);

    const user = await this.repo.findUserById(userId);
    if (!user || user.deletedAt || user.isSuspended || !isAdminRole(user.role)) {
      throw new ForbiddenError('Active administrator account required for step-up MFA.');
    }
    if (!user.mfaEnabled || !user.mfaSecret) {
      throw new MfaRequiredError('MFA must be enabled before performing governance actions.', 403, {
        mfaEnrollmentRequired: true,
      });
    }

    const totpCode = input.totpCode?.trim();
    const recoveryCode = input.recoveryCode?.trim().toUpperCase();

    if (totpCode) {
      const plaintextSecret = this.mfaCipher.decrypt(user.mfaSecret, user.id);
      const matchedStep = findMatchingTotpStep(plaintextSecret, totpCode, 1, this.now());
      if (matchedStep === null) {
        await this.recordLoginFailure(
          lockoutKey,
          MAX_FAILED_LOGIN_PER_ACCOUNT,
          user.email,
          remoteAddress,
          traceparent,
          'stepup_mfa_invalid_totp'
        );
        throw new MfaRequiredError('Invalid multi-factor authentication code.', 403, {
          mfaRequired: true,
        });
      }
      const consumed = await this.repo.consumeTotpStep(user.id, matchedStep);
      if (!consumed) {
        await this.recordLoginFailure(
          lockoutKey,
          MAX_FAILED_LOGIN_PER_ACCOUNT,
          user.email,
          remoteAddress,
          traceparent,
          'stepup_mfa_replay_rejected'
        );
        throw new MfaRequiredError(
          'This multi-factor authentication code has already been used. Wait for the next 30-second code.',
          403,
          { mfaRequired: true, replayRejected: true }
        );
      }
      await this.clearLoginFailures(lockoutKey);
      return { verified: true, method: 'totp' };
    }

    if (recoveryCode) {
      const recoveryHash = hashOpaqueToken(recoveryCode);
      const hashes = user.mfaRecoveryCodeHashes ?? [];
      if (!hashes.includes(recoveryHash)) {
        await this.recordLoginFailure(
          lockoutKey,
          MAX_FAILED_LOGIN_PER_ACCOUNT,
          user.email,
          remoteAddress,
          traceparent,
          'stepup_mfa_invalid_recovery'
        );
        throw new MfaRequiredError('Invalid multi-factor recovery code.', 403, {
          mfaRequired: true,
        });
      }
      const remaining = hashes.filter((h) => h !== recoveryHash);
      await this.repo.updateMfaConfig(user.id, {
        mfaEnabled: true,
        mfaSecret: user.mfaSecret,
        mfaRecoveryCodeHashes: remaining,
      });
      await this.clearLoginFailures(lockoutKey);
      return { verified: true, method: 'recovery_code' };
    }

    throw new MfaRequiredError('A fresh MFA code is required for this action.', 403, {
      mfaRequired: true,
    });
  }

  public async revokeAllUserSessions(userId: string): Promise<{ revokedBefore: string }> {
    const user = await this.repo.findUserById(userId);
    if (!user) throw new NotFoundError('User not found.');
    const revokedBeforeIso = new Date(this.now()).toISOString();
    const persisted = await this.repo.setSessionRevokedBefore(userId, revokedBeforeIso);
    return { revokedBefore: persisted ?? revokedBeforeIso };
  }

  public async listActiveSuperAdmins(): Promise<Array<{ id: string; name: string; email: string }>> {
    const admins = await this.repo.listActiveAdminsByRoles(['super_admin', 'admin']);
    return admins.map((u) => ({ id: u.id, name: u.name, email: u.email }));
  }

  public async logout(token: string | null, secondaryToken?: string | null): Promise<void> {
    const nowMs = this.now();
    const revokedAtIso = new Date(nowMs).toISOString();
    const candidates = [token, secondaryToken].filter(
      (t): t is string => typeof t === 'string' && t.trim().length > 0
    );
    for (const candidate of candidates) {
      const accessClaims = verifySignedSessionTokenIgnoreExpiry(candidate, this.signingSecret);
      if (accessClaims) {
        const expIso = this.revocationExpiresAtIso(nowMs, accessClaims.exp);
        await this.repo.revokeSession(accessClaims.jti, expIso);
        if (accessClaims.sid) {
          await this.repo.revokeSession(accessClaims.sid, expIso);
          await this.repo.revokeUserSession(accessClaims.sub, accessClaims.sid, revokedAtIso).catch(() => undefined);
        }
        await this.repo.revokeUserSession(accessClaims.sub, accessClaims.jti, revokedAtIso).catch(() => undefined);
        continue;
      }
      const refreshClaims = verifySignedRefreshTokenIgnoreExpiry(candidate, this.signingSecret);
      if (refreshClaims) {
        const expIso = this.revocationExpiresAtIso(nowMs, refreshClaims.exp);
        await this.repo.revokeSession(refreshClaims.rtid, expIso);
        await this.repo.revokeSession(refreshClaims.jti, expIso);
        await this.repo.revokeSession(refreshClaims.sid, expIso);
        await this.repo.revokeUserSession(refreshClaims.sub, refreshClaims.sid, revokedAtIso).catch(() => undefined);
        await this.repo.revokeUserSession(refreshClaims.sub, refreshClaims.jti, revokedAtIso).catch(() => undefined);
        continue;
      }
    }
  }

  public async getProfile(userId: string) {
    const user = await this.repo.findUserById(userId);
    if (!user) throw new NotFoundError('User not found.');
    const role: UserRole = user.role && isAdminRole(user.role) ? user.role : 'user';
    const preferences = normalizeUserPreferences({
      notifications: user.notificationPreferences,
      privacy: user.privacyPreferences,
    });
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      role,
      hasDuressPassword: Boolean(user.duressHash),
      mfaEnabled: Boolean(user.mfaEnabled),
      mfaEnrollmentRequired: isAdminRole(role) && !user.mfaEnabled,
      mfaRecoveryCodesRemaining: user.mfaRecoveryCodeHashes?.length ?? 0,
      emailVerified: Boolean(user.emailVerified),
      emailVerifiedAt: user.emailVerifiedAt ?? null,
      phoneVerified: Boolean(user.phoneVerified),
      phoneVerifiedAt: user.phoneVerifiedAt ?? null,
      notificationPreferences: preferences.notifications,
      privacyPreferences: preferences.privacy,
      deletionScheduledFor: user.deletionScheduledFor ?? null,
    };
  }

  public async requestVerification(
    userId: string,
    channel: VerificationChannel,
    remoteAddress?: string
  ): Promise<VerificationSendOutcome> {
    const user = await this.repo.findUserById(userId);
    if (!user) throw new NotFoundError('User not found.');
    const target = channel === 'email' ? user.email : user.phone;
    if (!target) {
      throw new ValidationError(`No ${channel} address is configured on this account.`);
    }
    if (channel === 'phone' && !this.isSmsVerificationEnabled()) {
      return {
        channel,
        target,
        alreadyVerified: Boolean(user.phoneVerified),
        sent: false,
        status: 'unavailable',
        message: "Phone verification isn't available yet.",
      };
    }
    const alreadyVerified = channel === 'email' ? Boolean(user.emailVerified) : Boolean(user.phoneVerified);
    if (alreadyVerified) {
      return { channel, target, alreadyVerified: true, sent: false, status: 'already_verified' };
    }

    const nowMs = this.now();
    const latest = await this.repo.findLatestVerificationCode(userId, channel);
    if (latest && nowMs - Date.parse(latest.createdAt) < VERIFICATION_RESEND_COOLDOWN_MS) {
      throw new RateLimitError(`Please wait a moment before requesting another ${channel} verification code.`);
    }

    const dailyCheck = this.consumeSlidingWindow(
      this.verificationDailyCounts,
      `${userId}:${channel}`,
      VERIFICATION_DAILY_CAP,
      VERIFICATION_DAY_MS,
      nowMs
    );
    if (!dailyCheck.allowed) {
      throw new RateLimitError(
        `Daily verification limit reached for ${channel}. Please try again later.`,
        dailyCheck.retryAfterSec
      );
    }

    if (remoteAddress) {
      const ipCheck = this.consumeSlidingWindow(
        this.verificationIpCounts,
        remoteAddress,
        VERIFICATION_IP_HOURLY_CAP,
        VERIFICATION_HOUR_MS,
        nowMs
      );
      if (!ipCheck.allowed) {
        throw new RateLimitError(
          'Too many verification requests from this network. Please try again later.',
          ipCheck.retryAfterSec
        );
      }
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const expiresAt = new Date(nowMs + VERIFICATION_CODE_TTL_MS).toISOString();
    await this.repo.createVerificationCode({
      id: crypto.randomUUID(),
      userId,
      channel,
      target,
      codeHash: hashOpaqueToken(`${userId}:${channel}:${code}`),
      attempts: 0,
      maxAttempts: VERIFICATION_MAX_ATTEMPTS,
      expiresAt,
      consumedAt: null,
      createdAt: new Date(nowMs).toISOString(),
    });

    if (!this.hooks.onSendVerificationCode) {
      return {
        channel,
        target,
        alreadyVerified: false,
        sent: false,
        status: 'not_configured',
        message: "We couldn't send the code. Try again.",
      };
    }

    let deliveryResult: VerificationDeliveryResult | void;
    try {
      deliveryResult = await this.hooks.onSendVerificationCode({
        userId,
        channel,
        target,
        recipientName: user.name,
        code,
        expiresAt,
      });
    } catch {
      return {
        channel,
        target,
        alreadyVerified: false,
        sent: false,
        status: 'failed',
        message: "We couldn't send the code. Try again.",
      };
    }

    const normalizedStatus = deliveryResult?.status ?? 'sent';
    if (normalizedStatus !== 'sent') {
      return {
        channel,
        target,
        alreadyVerified: false,
        sent: false,
        status: normalizedStatus,
        message:
          normalizedStatus === 'unavailable'
            ? "Phone verification isn't available yet."
            : "We couldn't send the code. Try again.",
      };
    }

    await this.outbox.enqueue(
      'identity-service',
      KAFKA_TOPICS.AUDIT_EVENTS,
      'account.verification_requested',
      'user',
      userId,
      {
        subjectPseudonym: pseudonymizeSubjectId(userId, this.signingSecret),
        channel,
        expiresAt,
      },
      `verify-req:${userId}:${channel}:${nowMs}`
    );

    return { channel, target, alreadyVerified: false, sent: true, status: 'sent', expiresAt };
  }

  public async confirmVerification(userId: string, channel: VerificationChannel, code: string) {
    const user = await this.repo.findUserById(userId);
    if (!user) throw new NotFoundError('User not found.');
    const currentTarget = channel === 'email' ? user.email : user.phone;
    const latest = await this.repo.findLatestVerificationCode(userId, channel);
    if (!latest || latest.consumedAt) {
      throw new ValidationError(`No active ${channel} verification code found. Request a new code.`);
    }
    if (!currentTarget || latest.target.trim().toLowerCase() !== currentTarget.trim().toLowerCase()) {
      throw new ValidationError(
        `Your ${channel} changed since this code was sent. Request a new code.`
      );
    }
    const nowMs = this.now();
    if (Date.parse(latest.expiresAt) <= nowMs) {
      throw new ValidationError('This verification code has expired. Request a new code.');
    }
    if (latest.attempts >= latest.maxAttempts) {
      throw new RateLimitError('Too many invalid verification attempts. Request a new code.');
    }

    const expected = Buffer.from(latest.codeHash, 'hex');
    const actual = Buffer.from(hashOpaqueToken(`${userId}:${channel}:${code.trim()}`), 'hex');
    const match = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
    if (!match) {
      await this.repo.incrementVerificationAttempts(latest.id);
      throw new ValidationError('Invalid verification code.');
    }

    const verifiedAt = new Date(nowMs).toISOString();
    await this.repo.consumeVerificationCode(latest.id, verifiedAt);
    const updated = await this.repo.markChannelVerified(userId, channel, verifiedAt);
    return {
      channel,
      verified: true,
      verifiedAt,
      emailVerified: Boolean(updated?.emailVerified),
      phoneVerified: Boolean(updated?.phoneVerified),
    };
  }

  public async isSessionActiveForSos(
    userId: string,
    jti: string,
    iatMs: number
  ): Promise<{ active: boolean; reason?: string }> {
    const revoked = await this.repo.isSessionRevoked(jti);
    if (revoked) return { active: false, reason: 'session_revoked' };
    const user = await this.repo.findUserById(userId);
    if (!user || user.deletedAt || user.deletionFinalizedAt) {
      return { active: false, reason: 'user_inactive' };
    }
    if (user.sessionRevokedBefore) {
      const revokedBeforeMs = Date.parse(user.sessionRevokedBefore);
      if (Number.isFinite(revokedBeforeMs) && iatMs <= revokedBeforeMs) {
        return { active: false, reason: 'session_revoked_before' };
      }
    }
    return { active: true };
  }

  public async listSessions(userId: string, currentJti: string | null) {
    const nowIso = new Date(this.now()).toISOString();
    const sessions = await this.repo.listUserSessions(userId, nowIso);
    return sessions.map((s) => ({
      jti: s.jti,
      deviceLabel: s.deviceLabel,
      ipAddress: s.ipAddress,
      createdAt: s.createdAt,
      lastSeenAt: s.lastSeenAt,
      expiresAt: s.expiresAt,
      isCurrent: Boolean(currentJti && s.jti === currentJti),
    }));
  }

  public async revokeSessionById(userId: string, targetJti: string) {
    const nowMs = this.now();
    const revokedAt = new Date(nowMs).toISOString();
    const revoked = await this.repo.revokeUserSession(userId, targetJti, revokedAt);
    if (!revoked) throw new NotFoundError('Active session not found.');
    await this.repo.revokeSession(targetJti, this.revocationExpiresAtIso(nowMs));
    return { revoked: true, jti: revoked.jti, revokedAt };
  }

  public async revokeOtherSessions(userId: string, currentJti: string | null) {
    if (!currentJti) {
      throw new UnauthorizedError('Active session token required.');
    }
    const revokedAt = new Date(this.now()).toISOString();
    const revokedCount = await this.repo.revokeOtherUserSessions(userId, currentJti, revokedAt);
    return { revokedCount };
  }

  public async getPreferences(userId: string): Promise<UserPreferences> {
    const user = await this.repo.findUserById(userId);
    if (!user) throw new NotFoundError('User not found.');
    return normalizeUserPreferences({
      notifications: user.notificationPreferences,
      privacy: user.privacyPreferences,
    });
  }

  public async updatePreferences(
    userId: string,
    patch: {
      notifications?: Partial<UserPreferences['notifications']>;
      privacy?: Partial<UserPreferences['privacy']>;
    }
  ): Promise<UserPreferences> {
    const existing = await this.repo.findUserById(userId);
    if (!existing) throw new NotFoundError('User not found.');
    const merged = normalizeUserPreferences({
      notifications: { ...(existing.notificationPreferences ?? {}), ...(patch.notifications ?? {}) },
      privacy: { ...(existing.privacyPreferences ?? {}), ...(patch.privacy ?? {}) },
    });
    await this.repo.updateUserPreferences(userId, merged);
    return merged;
  }

  public async exportUserData(userId: string, currentJti: string | null) {
    const user = await this.repo.findUserById(userId);
    if (!user) throw new NotFoundError('User not found.');
    const [contacts, activeSessions] = await Promise.all([
      this.repo.listActiveContacts(userId),
      this.listSessions(userId, currentJti),
    ]);
    const preferences = normalizeUserPreferences({
      notifications: user.notificationPreferences,
      privacy: user.privacyPreferences,
    });
    return {
      exportedAt: new Date(this.now()).toISOString(),
      schemaVersion: '1.0',
      profile: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role && isAdminRole(user.role) ? user.role : 'user',
        emailVerified: Boolean(user.emailVerified),
        emailVerifiedAt: user.emailVerifiedAt ?? null,
        phoneVerified: Boolean(user.phoneVerified),
        phoneVerifiedAt: user.phoneVerifiedAt ?? null,
        mfaEnabled: Boolean(user.mfaEnabled),
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
      preferences,
      trustedContacts: contacts.map((c) => ({
        id: c.id,
        contactName: c.contactName,
        contactPhone: c.contactPhone,
        contactEmail: c.contactEmail,
        priorityLevel: c.priorityLevel,
        createdAt: c.createdAt,
      })),
      activeSessions,
      retentionPolicy: DATA_RETENTION_POLICY,
      excludedSecretsNotice:
        'Password hashes, salts, duress credentials, MFA secrets, recovery codes, and session tokens are never included in exports.',
    };
  }

  public async requestAccountDeletion(
    userId: string,
    currentPassword: string,
    confirmation: string,
    traceparent?: string
  ) {
    if (confirmation !== 'DELETE') {
      throw new ValidationError('Type DELETE to confirm account deletion.');
    }
    const user = await this.repo.findUserById(userId);
    if (!user) throw new NotFoundError('User not found.');
    if (!timingSafePasswordMatch(currentPassword, user.salt, user.passwordHash)) {
      throw new UnauthorizedError('Current password is incorrect.');
    }

    const nowMs = this.now();
    const requestedAt = new Date(nowMs).toISOString();
    const scheduledFor = new Date(nowMs + DELETION_GRACE_PERIOD_MS).toISOString();
    await this.repo.scheduleAccountDeletion(userId, requestedAt, scheduledFor);
    await this.repo.revokeOtherUserSessions(userId, '__none__', requestedAt);

    await this.outbox.enqueue(
      'identity-service',
      KAFKA_TOPICS.AUDIT_EVENTS,
      'account.deletion_scheduled',
      'user',
      userId,
      {
        subjectPseudonym: pseudonymizeSubjectId(userId, this.signingSecret),
        requestedAt,
        scheduledFor,
        gracePeriodDays: DATA_RETENTION_POLICY.accountGracePeriodDays,
        retentionPolicy: DATA_RETENTION_POLICY,
      },
      `account-delete-schedule:${userId}:${nowMs}`,
      traceparent
    );

    return {
      scheduled: true,
      requestedAt,
      scheduledFor,
      gracePeriodDays: DATA_RETENTION_POLICY.accountGracePeriodDays,
      cancelableBySignIn: DATA_RETENTION_POLICY.gracePeriodCancelableBySignIn,
      retentionPolicy: DATA_RETENTION_POLICY,
    };
  }

  public async finalizeDueDeletions(): Promise<{ finalizedCount: number; pseudonyms: string[] }> {
    const nowMs = this.now();
    const nowIso = new Date(nowMs).toISOString();
    const dueUsers = await this.repo.listPendingDeletionsDue(nowIso);
    const pseudonyms: string[] = [];

    for (const user of dueUsers) {
      const pseudonym = pseudonymizeSubjectId(user.id, this.signingSecret);
      const finalized = await this.repo.finalizeAccountDeletion(user.id, pseudonym, nowIso);
      if (!finalized) continue;
      pseudonyms.push(pseudonym);

      if (this.hooks.onFinalizeUserDeletion) {
        await this.hooks.onFinalizeUserDeletion({
          userId: user.id,
          pseudonym,
          policy: DATA_RETENTION_POLICY,
        });
      }

      await this.outbox.enqueue(
        'identity-service',
        KAFKA_TOPICS.AUDIT_EVENTS,
        'account.deletion_finalized',
        'user',
        pseudonym,
        {
          subjectPseudonym: pseudonym,
          finalizedAt: nowIso,
          alertsRetainUntil: new Date(nowMs + DATA_RETENTION_POLICY.alertsRetentionDays * 86_400_000).toISOString(),
          retentionPolicy: DATA_RETENTION_POLICY,
        },
        `account-delete-finalize:${pseudonym}`
      );
    }

    return { finalizedCount: pseudonyms.length, pseudonyms };
  }

  public async setDuressPassword(
    userId: string,
    currentPassword: string,
    duressPassword: string | null
  ): Promise<{ hasDuressPassword: boolean }> {
    const user = await this.repo.findUserById(userId);
    if (!user) throw new NotFoundError('User not found.');

    if (!timingSafePasswordMatch(currentPassword, user.salt, user.passwordHash)) {
      throw new UnauthorizedError('Current password is incorrect.');
    }

    if (!duressPassword) {
      await this.repo.updateDuressPassword(userId, null, null);
      return { hasDuressPassword: false };
    }

    assertStrongPassword(duressPassword, 'Duress password');
    if (duressPassword === currentPassword) {
      throw new ValidationError('Duress password must be different from your primary password.');
    }

    const duressSalt = crypto.randomBytes(16).toString('hex');
    const duressHash = derivePasswordHash(duressPassword, duressSalt).toString('hex');
    await this.repo.updateDuressPassword(userId, duressHash, duressSalt);
    return { hasDuressPassword: true };
  }

  public async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    currentToken?: string | null
  ): Promise<void> {
    const user = await this.repo.findUserById(userId);
    if (!user) throw new NotFoundError('User not found.');

    if (!timingSafePasswordMatch(currentPassword, user.salt, user.passwordHash)) {
      throw new UnauthorizedError('Current password is incorrect.');
    }
    assertStrongPassword(newPassword, 'New password');
    const effectiveDuressSalt = user.duressSalt ?? user.salt;
    if (timingSafePasswordMatch(newPassword, effectiveDuressSalt, user.duressHash)) {
      throw new ValidationError('Primary password cannot match your duress password.');
    }

    // Rotate primary password salt on every password change
    const nextSalt = crypto.randomBytes(16).toString('hex');
    const nextHash = derivePasswordHash(newPassword, nextSalt).toString('hex');
    await this.repo.updateUserPasswords(userId, nextSalt, nextHash, undefined, effectiveDuressSalt);

    // Revoke ALL active sessions so every device (and any offline SOS tokens) must re-authenticate
    const revokedBeforeIso = new Date(this.now()).toISOString();
    await this.repo.setSessionRevokedBefore(userId, revokedBeforeIso);
    await this.repo.revokeOtherUserSessions(userId, '__none__', revokedBeforeIso);
    if (currentToken) {
      await this.logout(currentToken);
    }
  }

  public async requestPasswordReset(
    emailRaw: string,
    remoteAddress?: string
  ): Promise<{ resetTokenPreview?: string }> {
    const email = emailRaw.trim().toLowerCase();
    const nowMs = this.now();
    const accountCheck = this.consumeSlidingWindow(
      this.resetRequestCounts,
      `email:${email}`,
      RESET_REQUEST_ACCOUNT_CAP,
      VERIFICATION_HOUR_MS,
      nowMs
    );
    if (!accountCheck.allowed) {
      throw new RateLimitError('Too many password reset requests. Please try again later.', accountCheck.retryAfterSec);
    }
    if (remoteAddress) {
      const ipCheck = this.consumeSlidingWindow(
        this.resetRequestCounts,
        `ip:${remoteAddress}`,
        RESET_REQUEST_IP_CAP,
        VERIFICATION_HOUR_MS,
        nowMs
      );
      if (!ipCheck.allowed) {
        throw new RateLimitError('Too many password reset requests. Please try again later.', ipCheck.retryAfterSec);
      }
    }

    const user = await this.repo.findUserByEmail(email);
    if (!user) {
      // Anti-enumeration: never reveal whether email exists
      return {};
    }
    const rawToken = crypto.randomBytes(24).toString('hex');
    await this.repo.createPasswordResetToken({
      tokenHash: hashOpaqueToken(rawToken),
      userId: user.id,
      expiresAt: new Date(nowMs + 30 * 60_000).toISOString(),
      usedAt: null,
    });

    const appOrigin = (this.hooks.publicAppUrl ?? process.env.PUBLIC_APP_URL ?? process.env.FRONTEND_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
    const resetLink = `${appOrigin}/?resetToken=${encodeURIComponent(rawToken)}`;

    if (this.hooks.onSendTransactionalEmail) {
      await this.hooks
        .onSendTransactionalEmail({
          to: user.email,
          recipientName: user.name,
          subject: 'Reset your SafeRoam password',
          textBody:
            `Use this link to reset your SafeRoam password (expires in 30 minutes):\n${resetLink}\n\n` +
            `Or enter this one-time code: ${rawToken}\n\n` +
            `Important: Resetting your password clears your covert duress password for security. Please set a new duress password in Settings afterward if you use one.\n\n` +
            `If you did not request this, you can safely ignore this email.`,
          eventKey: `pw-reset:${user.id}:${nowMs}`,
        })
        .catch(() => undefined);
    }

    const allowPreview =
      this.hooks.exposeResetTokenPreview === true || process.env.NODE_ENV === 'test';
    return allowPreview ? { resetTokenPreview: rawToken } : {};
  }

  public async resetPassword(rawToken: string, newPassword: string): Promise<void> {
    if (!rawToken.trim()) throw new ValidationError('Reset token is required.');
    assertStrongPassword(newPassword, 'New password');

    const record = await this.repo.consumePasswordResetToken(hashOpaqueToken(rawToken.trim()));
    if (!record) {
      throw new ValidationError('Password reset token is invalid or has expired.');
    }
    const user = await this.repo.findUserById(record.userId);
    if (!user) throw new NotFoundError('User not found.');

    const nextSalt = crypto.randomBytes(16).toString('hex');
    const nextHash = derivePasswordHash(newPassword, nextSalt).toString('hex');
    await this.repo.updateUserPasswords(user.id, nextSalt, nextHash, null, null);
    const revokedBeforeIso = new Date(this.now()).toISOString();
    await this.repo.setSessionRevokedBefore(user.id, revokedBeforeIso);
    await this.repo.revokeOtherUserSessions(user.id, '__none__', revokedBeforeIso);
    await this.clearLoginFailures(`email:${user.email}`);
  }

  public async updateFcmToken(userId: string, fcmToken: string | null): Promise<void> {
    await this.repo.updateFcmToken(userId, fcmToken);
  }

  public async listContacts(userId: string): Promise<TrustedContact[]> {
    return this.repo.listActiveContacts(userId);
  }

  public async getNotificationTargets(userId: string): Promise<{
    userId: string;
    userName: string;
    userEmail: string | null;
    userPhone: string | null;
    fcmToken: string | null;
    contacts: Array<TrustedContact & { fcmToken: string | null }>;
  }> {
    const user = await this.repo.findUserById(userId);
    const contacts = await this.repo.listActiveContacts(userId);
    const enriched = await Promise.all(
      contacts.map(async (contact) => {
        let fcmToken: string | null = null;
        if (contact.contactEmail) {
          const matchedUser = await this.repo.findUserByEmail(contact.contactEmail.toLowerCase());
          if (matchedUser?.fcmToken) {
            fcmToken = matchedUser.fcmToken;
          }
        }
        return { ...contact, fcmToken };
      })
    );
    return {
      userId,
      userName: user?.name ?? 'SafeRoam user',
      userEmail: user?.email ?? null,
      userPhone: user?.phone ?? null,
      fcmToken: user?.fcmToken ?? null,
      contacts: enriched,
    };
  }

  public async createContact(
    userId: string,
    input: { contactName?: string; contactPhone?: string; contactEmail?: string; priorityLevel?: number }
  ): Promise<TrustedContact> {
    const contactName = String(input.contactName ?? '').trim();
    const contactPhone = input.contactPhone?.trim() || null;
    const contactEmail = input.contactEmail?.trim() || null;
    if (!contactName) {
      throw new ValidationError('Contact name is required.');
    }
    if (!contactPhone && !contactEmail) {
      throw new ValidationError('At least a phone number or email address is required.');
    }

    const current = await this.repo.listActiveContacts(userId);
    const contact: TrustedContact = {
      id: crypto.randomUUID(),
      userId,
      contactName,
      contactPhone,
      contactEmail,
      priorityLevel: typeof input.priorityLevel === 'number' ? input.priorityLevel : current.length + 1,
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    return this.repo.createContact(contact);
  }

  public async updateContact(
    userId: string,
    contactId: string,
    patch: { contactName?: string; contactPhone?: string | null; contactEmail?: string | null; priorityLevel?: number }
  ): Promise<TrustedContact> {
    if (patch.contactName !== undefined && !patch.contactName.trim()) {
      throw new ValidationError('Contact name cannot be empty.');
    }
    const updated = await this.repo.updateContact(userId, contactId, {
      contactName: patch.contactName?.trim(),
      contactPhone: patch.contactPhone !== undefined ? patch.contactPhone?.trim() || null : undefined,
      contactEmail: patch.contactEmail !== undefined ? patch.contactEmail?.trim() || null : undefined,
      priorityLevel: patch.priorityLevel,
    });
    if (!updated) throw new NotFoundError('Trusted contact not found.');
    return updated;
  }

  public async deleteContact(userId: string, contactId: string): Promise<void> {
    const deleted = await this.repo.deleteContact(userId, contactId);
    if (!deleted) throw new NotFoundError('Trusted contact not found.');
  }

  public async reorderContacts(userId: string, orderedContactIds: string[]): Promise<TrustedContact[]> {
    if (!Array.isArray(orderedContactIds) || orderedContactIds.length === 0) {
      throw new ValidationError('orderedContactIds must be a non-empty array.');
    }
    return this.repo.reorderContacts(userId, orderedContactIds.map(String));
  }

  // ── Admin Identity & Operations Support ─────────────────────

  public async adminLogin(input: {
    email?: string;
    password?: string;
    totpCode?: string;
    recoveryCode?: string;
    remoteAddress?: string;
    traceparent?: string;
  }) {
    const result = await this.login(input);
    const role = normalizeAdminRole(result.user.role);
    if (!role) {
      await this.logout(result.token);
      throw new ForbiddenError('Administrator privileges required.');
    }
    const claims = verifySignedSessionToken(result.token, this.signingSecret);
    if (!claims || claims.isDuress) {
      await this.logout(result.token);
      throw new ForbiddenError('Administrator access denied.');
    }
    if (!result.user.mfaEnabled || !claims.mfaVerified) {
      await this.logout(result.token);
      throw new MfaRequiredError(
        'Multi-factor authentication enrollment is required before signing in to the admin console.',
        403,
        { mfaRequired: true, mfaEnrollmentRequired: true }
      );
    }
    return {
      token: result.token,
      expiresIn: result.expiresIn,
      admin: {
        id: result.user.id,
        email: result.user.email,
        name: result.user.name,
        role,
        mfaEnabled: result.user.mfaEnabled,
        permissions: listAdminPermissions(role),
      },
    };
  }

  public async listUsersForAdmin(options: ListUsersOptions) {
    const safeLimit = Math.min(Math.max(Math.trunc(options.limit ?? 20) || 20, 1), 100);
    const [rows, total] = await Promise.all([
      this.repo.listUsers({ ...options, limit: safeLimit }),
      this.repo.countUsers({ search: options.search, suspended: options.suspended }),
    ]);
    const projected = rows.map(toAdminUserProjection);
    const page = buildCursorPage(projected, safeLimit, (u) => ({ ts: u.createdAt, id: u.id }));
    return { items: page.items, meta: { ...page.meta, total } };
  }

  public async getUserForAdmin(userId: string): Promise<AdminUserProjection> {
    const user = await this.repo.findUserById(userId);
    if (!user) throw new NotFoundError('User not found.');
    return toAdminUserProjection(user);
  }

  public async lookupUsersForAdmin(userIds: readonly string[]): Promise<AdminUserProjection[]> {
    const users = await this.repo.findUsersByIds(userIds);
    return users.map(toAdminUserProjection);
  }

  public async exportUsersForAdmin(): Promise<AdminUserProjection[]> {
    const users = await this.repo.listUsers({ limit: 1000 });
    return users.map(toAdminUserProjection);
  }

  public async updateUserProfileForAdmin(
    userId: string,
    patch: { name?: string; email?: string; phone?: string }
  ): Promise<AdminUserProjection> {
    if (patch.email) {
      const normalized = patch.email.trim().toLowerCase();
      const existing = await this.repo.findUserByEmail(normalized);
      if (existing && existing.id !== userId) {
        throw new ConflictError('An account with this email already exists.');
      }
      patch = { ...patch, email: normalized };
    }
    const updated = await this.repo.updateUserProfile(userId, {
      name: patch.name?.trim(),
      email: patch.email,
      phone: patch.phone?.trim(),
    });
    if (!updated) throw new NotFoundError('User not found.');
    return toAdminUserProjection(updated);
  }

  public async setUserSuspendedForAdmin(
    userId: string,
    suspend: boolean,
    reason?: string
  ): Promise<AdminUserProjection> {
    const existing = await this.repo.findUserById(userId);
    if (!existing) throw new NotFoundError('User not found.');
    if (suspend && isAdminRole(existing.role)) {
      throw new ForbiddenError('Administrator accounts cannot be suspended via the citizen endpoint.');
    }
    const updated = await this.repo.setUserSuspended(
      userId,
      suspend,
      suspend ? (reason?.trim() || 'Suspended by administrator') : null
    );
    if (!updated) throw new NotFoundError('User not found.');
    return toAdminUserProjection(updated);
  }

  public async softDeleteUserForAdmin(userId: string): Promise<void> {
    const existing = await this.repo.findUserById(userId);
    if (!existing) throw new NotFoundError('User not found.');
    if (isAdminRole(existing.role)) {
      throw new ForbiddenError('Administrator accounts cannot be deleted via the citizen endpoint.');
    }
    const deleted = await this.repo.softDeleteUser(userId);
    if (!deleted) throw new NotFoundError('User not found.');
  }
}

