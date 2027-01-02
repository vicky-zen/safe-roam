import crypto from 'node:crypto';
import {
  adminLoginBodySchema,
  adminSuspendUserBodySchema,
  adminUpdateUserBodySchema,
  adminUsersQuerySchema,
  changePasswordBodySchema,
  closeRedisClient,
  CompositeAlertPublisher,
  confirmVerificationBodySchema,
  createContactBodySchema,
  createMicroserviceServer,
  createRedisClient,
  deleteAccountBodySchema,
  fcmTokenBodySchema,
  forgotPasswordBodySchema,
  HttpAlertFallbackPublisher,
  InMemoryOutbox,
  internalStepUpMfaBodySchema,
  isAdminRole,
  isNativeAndroidClient,
  KafkaEventPublisher,
  listAdminPermissions,
  loginBodySchema,
  MemoryLoginLockoutStore,
  mfaConfirmBodySchema,
  mfaDisableBodySchema,
  normalizeAdminRole,
  OutboxRelayWorker,
  parseCookies,
  parseKafkaBrokers,
  parseQueryWithSchema,
  parseWithSchema,
  RedisLoginLockoutStore,
  REFRESH_TOKEN_TTL_SECONDS,
  registerBodySchema,
  reorderContactsBodySchema,
  requestVerificationBodySchema,
  resetPasswordBodySchema,
  resolveRedisOutageMode,
  resolveRequiredSecret,
  setDuressPasswordBodySchema,
  shouldUseSecureCookies,
  toDeadLetterTopic,
  UnauthorizedError,
  updateContactBodySchema,
  updatePreferencesBodySchema,
  type DeadLetterPublisher,
  type EventBusPublisher,
  type LoginLockoutStore,
  type OutboxStore,
  type RedisOutageMode,
  type RedisScriptExecutor,
  type SqlExecutor,
} from '@saferoam/contracts';
import { IdentityApplicationService, type IdentityServiceHooks } from './application/identity.service.js';
import {
  MfaSecretCipher,
  resolveMfaEncryptionKey,
  type IdentityRepository,
} from './domain/models.js';
import { InMemoryIdentityRepository } from './infrastructure/repositories.js';

export interface IdentityAppOptions {
  readonly port?: number;
  readonly version?: string;
  readonly signingSecret?: string;
  readonly internalAuthSecret?: string;
  readonly mfaEncryptionKey?: Buffer;
  readonly mfaEncryptionKeyId?: string;
  readonly repository?: IdentityRepository;
  readonly outbox?: OutboxStore;
  readonly db?: SqlExecutor;
  readonly now?: () => number;
  readonly publisher?: EventBusPublisher & Partial<DeadLetterPublisher>;
  readonly kafkaBrokers?: readonly string[];
  readonly outboxPollIntervalMs?: number;
  readonly outboxMaxAttempts?: number;
  readonly outboxBaseBackoffMs?: number;
  readonly outboxMaxBackoffMs?: number;
  readonly autoStartRelay?: boolean;
  readonly lockoutStore?: LoginLockoutStore;
  readonly redis?: RedisScriptExecutor;
  readonly redisUrl?: string | null;
  readonly redisOutageMode?: RedisOutageMode;
  readonly onSendVerificationCode?: IdentityServiceHooks['onSendVerificationCode'];
  readonly onSendTransactionalEmail?: IdentityServiceHooks['onSendTransactionalEmail'];
  readonly onFinalizeUserDeletion?: IdentityServiceHooks['onFinalizeUserDeletion'];
  readonly alertingServiceUrl?: string;
  readonly smsVerificationEnabled?: boolean;
  readonly publicAppUrl?: string;
  readonly exposeResetTokenPreview?: boolean;
}

function formatSessionCookie(token: string, maxAgeSec: number, secure: boolean): string {
  return `sr_access=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}; Max-Age=${maxAgeSec}`;
}

function formatRefreshCookie(token: string, maxAgeSec: number, secure: boolean): string {
  return `sr_refresh=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}; Max-Age=${maxAgeSec}`;
}

function extractRefreshCookie(headers: Record<string, string | string[] | undefined>): string | null {
  const cookies = parseCookies(typeof headers.cookie === 'string' ? headers.cookie : undefined);
  return cookies.sr_refresh || null;
}

function formatClearCookie(name: string, httpOnly: boolean, secure: boolean): string {
  return `${name}=; Path=/;${httpOnly ? ' HttpOnly;' : ''} SameSite=Strict${secure ? '; Secure' : ''}; Max-Age=0`;
}

function extractAccessToken(headers: Record<string, string | string[] | undefined>): string | null {
  const cookies = parseCookies(typeof headers.cookie === 'string' ? headers.cookie : undefined);
  if (cookies.sr_access) return cookies.sr_access;
  const authHeader = typeof headers.authorization === 'string' ? headers.authorization : '';
  if (authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice('Bearer '.length).trim();
    return bearer || null;
  }
  return null;
}

export function createIdentityApp(options: IdentityAppOptions = {}) {
  const port = options.port ?? parseInt(process.env.PORT ?? '4001', 10);
  const version = options.version ?? process.env.APP_VERSION ?? '2.0.0';
  const signingSecret = resolveRequiredSecret('JWT_SIGNING_SECRET', {
    explicitValue: options.signingSecret,
  });
  const mfaCipher = new MfaSecretCipher(
    resolveMfaEncryptionKey(options.mfaEncryptionKey),
    options.mfaEncryptionKeyId ?? process.env.DATA_ENCRYPTION_KEY_ID?.trim() ?? 'v1'
  );
  const repository = options.repository ?? new InMemoryIdentityRepository();
  const outbox = options.outbox ?? new InMemoryOutbox();

  const configuredBrokers =
    options.kafkaBrokers !== undefined ? [...options.kafkaBrokers] : parseKafkaBrokers();
  const alertingServiceUrl = (options.alertingServiceUrl ?? process.env.ALERTING_SERVICE_URL ?? '').trim().replace(/\/+$/, '');
  const internalAuthSecret = options.internalAuthSecret ?? process.env.INTERNAL_SERVICE_TOKEN ?? '';

  const ownedKafkaPublisher =
    !options.publisher && configuredBrokers.length > 0
      ? new KafkaEventPublisher({ clientId: 'identity-service', brokers: configuredBrokers })
      : null;
  const primaryPublisher: (EventBusPublisher & Partial<DeadLetterPublisher>) | null =
    options.publisher ?? ownedKafkaPublisher;
  const httpFallbackPublisher = alertingServiceUrl
    ? new HttpAlertFallbackPublisher({
        alertingServiceUrl,
        internalAuthSecret,
        timeoutMs: 3_000,
      })
    : null;

  const publisher: (EventBusPublisher & Partial<DeadLetterPublisher>) | null =
    primaryPublisher && httpFallbackPublisher
      ? Object.assign(new CompositeAlertPublisher(primaryPublisher, httpFallbackPublisher), {
          publishDeadLetter: primaryPublisher.publishDeadLetter
            ? primaryPublisher.publishDeadLetter.bind(primaryPublisher)
            : undefined,
        })
      : primaryPublisher ?? httpFallbackPublisher;

  let outboxRelay: OutboxRelayWorker | null = null;
  const flushOutboxFn = publisher
    ? async () => {
        const result = await outboxRelay!.flushOnce();
        const lastError = outboxRelay!.getStats().lastError;
        return { ...result, ...(lastError ? { lastError } : {}) };
      }
    : undefined;

  const clockNow = options.now ?? (() => Date.now());
  const secureCookies = shouldUseSecureCookies();
  const isProduction = process.env.NODE_ENV?.trim().toLowerCase() === 'production';

  if (isProduction && !options.onSendVerificationCode && !alertingServiceUrl) {
    throw new Error(
      'Missing required ALERTING_SERVICE_URL in production environment for verification and password-reset delivery.'
    );
  }

  const defaultSendVerification: IdentityServiceHooks['onSendVerificationCode'] =
    options.onSendVerificationCode ??
    (alertingServiceUrl
      ? async (input) => {
          const res = await fetch(`${alertingServiceUrl}/internal/v1/notifications/verification`, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-saferoam-internal-token': internalAuthSecret,
            },
            body: JSON.stringify({
              channel: input.channel,
              target: input.target,
              recipientName: input.recipientName,
              code: input.code,
              expiresAt: input.expiresAt,
              eventKey: `${input.userId}:${input.channel}:${clockNow()}`,
            }),
            signal: AbortSignal.timeout(8_000),
          });
          if (!res.ok) return { status: 'failed' };
          const json = (await res.json().catch(() => null)) as {
            data?: { status?: 'sent' | 'not_configured' | 'failed'; provider?: string };
          } | null;
          return {
            status: json?.data?.status ?? 'failed',
            provider: json?.data?.provider,
          };
        }
      : !isProduction
        ? async (input) => {
            // Dev/test console-only sandbox adapter: never returned in API responses, impossible in production.
            process.stdout.write(
              `[DEV SANDBOX VERIFICATION] channel=${input.channel} target=${input.target} code=${input.code} expiresAt=${input.expiresAt}\n`
            );
            return { status: 'sent', provider: 'dev_console_sandbox' };
          }
        : undefined);

  const defaultSendTransactionalEmail: IdentityServiceHooks['onSendTransactionalEmail'] =
    options.onSendTransactionalEmail ??
    (alertingServiceUrl
      ? async (input) => {
          const res = await fetch(`${alertingServiceUrl}/internal/v1/notifications/transactional-email`, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-saferoam-internal-token': internalAuthSecret,
            },
            body: JSON.stringify(input),
            signal: AbortSignal.timeout(8_000),
          });
          if (!res.ok) return { status: 'failed' };
          const json = (await res.json().catch(() => null)) as {
            data?: { status?: 'sent' | 'not_configured' | 'failed'; provider?: string };
          } | null;
          return {
            status: json?.data?.status ?? 'failed',
            provider: json?.data?.provider,
          };
        }
      : !isProduction
        ? async (input) => {
            process.stdout.write(
              `[DEV SANDBOX EMAIL] to=${input.to} subject="${input.subject}"\n${input.textBody}\n`
            );
            return { status: 'sent', provider: 'dev_console_sandbox' };
          }
        : undefined);
  const redisOutageMode = options.redisOutageMode ?? resolveRedisOutageMode();
  const configuredRedisUrl =
    options.redisUrl !== undefined ? (options.redisUrl ?? '').trim() : (process.env.REDIS_URL ?? '').trim();

  let ownedRedisClient: RedisScriptExecutor | null = null;
  let redisLockoutStore: RedisLoginLockoutStore | null = null;
  let lastLockoutWarnAt = 0;

  let lockoutStore: LoginLockoutStore;
  if (options.lockoutStore) {
    lockoutStore = options.lockoutStore;
  } else if (options.redis || configuredRedisUrl) {
    const redisClient =
      options.redis ??
      (ownedRedisClient = createRedisClient(configuredRedisUrl, {
        connectionName: 'identity-service',
      }));
    redisLockoutStore = new RedisLoginLockoutStore(redisClient, {
      now: clockNow,
      outageMode: redisOutageMode,
      onDegraded: (err, mode) => {
        const now = Date.now();
        if (now - lastLockoutWarnAt >= 5000) {
          lastLockoutWarnAt = now;
          server.logger.warn('Redis account lockout degraded; applying outage policy', {
            mode,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      },
    });
    lockoutStore = redisLockoutStore;
  } else {
    if (process.env.NODE_ENV?.trim().toLowerCase() === 'production') {
      throw new Error(
        'Missing required REDIS_URL in production environment. Distributed login lockout requires Redis outside development and test modes.'
      );
    }
    lockoutStore = new MemoryLoginLockoutStore(clockNow);
  }

  const useCases = new IdentityApplicationService(repository, outbox, signingSecret, mfaCipher, {
    now: clockNow,
    flushOutbox: flushOutboxFn,
    lockoutStore,
    smsVerificationEnabled: options.smsVerificationEnabled,
    publicAppUrl: options.publicAppUrl,
    exposeResetTokenPreview: options.exposeResetTokenPreview,
    onSendVerificationCode: defaultSendVerification,
    onSendTransactionalEmail: defaultSendTransactionalEmail,
    onFinalizeUserDeletion: options.onFinalizeUserDeletion,
  });

  const server = createMicroserviceServer(
    {
      serviceName: 'identity-service',
      domain: 'core',
      port,
      version,
      internalAuthSecret: options.internalAuthSecret,
      readinessCheck: options.db ? () => options.db!.ping() : undefined,
      onShutdown: async () => {
        outboxRelay?.stop();
        if (ownedKafkaPublisher) {
          await ownedKafkaPublisher.disconnect();
        }
        if (ownedRedisClient) {
          await closeRedisClient(ownedRedisClient);
        }
        if (options.db) {
          await options.db.close();
        }
      },
      customMetrics: () => {
        const lines: string[] = [];
        if (outboxRelay) {
          const stats = outboxRelay.getStats();
          lines.push(
            `# HELP saferoam_outbox_published_total Outbox events published to Kafka`,
            `# TYPE saferoam_outbox_published_total counter`,
            `saferoam_outbox_published_total{service="identity-service"} ${stats.publishedTotal}`,
            `# HELP saferoam_outbox_failed_attempts_total Outbox publish attempts that failed`,
            `# TYPE saferoam_outbox_failed_attempts_total counter`,
            `saferoam_outbox_failed_attempts_total{service="identity-service"} ${stats.failedAttemptsTotal}`,
            `# HELP saferoam_outbox_dead_lettered_total Outbox events moved to failed/DLQ state`,
            `# TYPE saferoam_outbox_dead_lettered_total counter`,
            `saferoam_outbox_dead_lettered_total{service="identity-service"} ${stats.deadLetteredTotal}`
          );
        }
        if (redisLockoutStore) {
          const stats = redisLockoutStore.getStats();
          lines.push(
            `# HELP saferoam_redis_available 1 if Redis backend is reachable, 0 otherwise`,
            `# TYPE saferoam_redis_available gauge`,
            `saferoam_redis_available{service="identity-service"} ${stats.redisHealthy ? 1 : 0}`,
            `# HELP saferoam_lockout_redis_errors_total Redis errors encountered by account lockout store`,
            `# TYPE saferoam_lockout_redis_errors_total counter`,
            `saferoam_lockout_redis_errors_total ${stats.redisErrorsTotal}`,
            `# HELP saferoam_lockout_degraded_total Lockout checks handled by Redis outage policy`,
            `# TYPE saferoam_lockout_degraded_total counter`,
            `saferoam_lockout_degraded_total{mode="${stats.mode}"} ${stats.degradedOperationsTotal}`
          );
        }
        return lines;
      },
    },
    async (ctx) => {
      // ── Public Auth Endpoints ───────────────────────────────────
      if (ctx.method === 'POST' && ctx.pathname === '/auth/register') {
        const body = parseWithSchema(registerBodySchema, await ctx.readJson(), 'registration request');
        const clientIp =
          (ctx.req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ||
          ctx.req.socket.remoteAddress;
        const created = await useCases.register({
          ...body,
          duressPassword: body.duressPassword ?? undefined,
          remoteAddress: clientIp,
        });
        ctx.sendJson(201, { success: true, data: created });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/auth/login') {
        const body = parseWithSchema(loginBodySchema, await ctx.readJson(), 'login request');
        const isNative = isNativeAndroidClient(ctx.req.headers);
        const clientIp =
          (ctx.req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ||
          ctx.req.socket.remoteAddress;
        const result = await useCases.login({
          email: body.email,
          password: body.password,
          totpCode: body.totpCode,
          recoveryCode: body.recoveryCode,
          remoteAddress: clientIp,
          userAgent: typeof ctx.req.headers['user-agent'] === 'string' ? ctx.req.headers['user-agent'] : undefined,
          traceparent: ctx.traceparent,
          includeRefreshToken: true,
        });
        if (!isNative) {
          const cookiesToSet = [formatSessionCookie(result.token, result.expiresIn, secureCookies)];
          if (result.refreshToken) {
            cookiesToSet.push(formatRefreshCookie(result.refreshToken, REFRESH_TOKEN_TTL_SECONDS, secureCookies));
          }
          ctx.res.setHeader('Set-Cookie', cookiesToSet);
        }
        ctx.sendJson(200, {
          success: true,
          data: {
            expiresIn: result.expiresIn,
            user: result.user,
            ...(isNative && result.refreshToken
              ? { accessToken: result.token, refreshToken: result.refreshToken }
              : {}),
            ...(result.deletionCanceled ? { deletionCanceled: true } : {}),
          },
        });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/auth/refresh') {
        const isNative = isNativeAndroidClient(ctx.req.headers);
        const clientIp =
          (ctx.req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ||
          ctx.req.socket.remoteAddress;
        const meta = {
          remoteAddress: clientIp,
          userAgent: typeof ctx.req.headers['user-agent'] === 'string' ? ctx.req.headers['user-agent'] : undefined,
        };
        if (isNative) {
          const token = extractAccessToken(ctx.req.headers);
          const refreshed = await useCases.refreshNativeSession(token, meta);
          ctx.sendJson(200, {
            success: true,
            data: {
              expiresIn: refreshed.expiresIn,
              accessToken: refreshed.token,
              refreshToken: refreshed.refreshToken,
            },
          });
          return true;
        }
        // Strict browser rule: NO fallback to sr_access. Browsers MUST present HttpOnly sr_refresh cookie.
        const refreshToken = extractRefreshCookie(ctx.req.headers);
        const refreshed = await useCases.refreshNativeSession(refreshToken, meta);
        ctx.res.setHeader('Set-Cookie', [
          formatSessionCookie(refreshed.token, refreshed.expiresIn, secureCookies),
          formatRefreshCookie(refreshed.refreshToken, REFRESH_TOKEN_TTL_SECONDS, secureCookies),
        ]);
        ctx.sendJson(200, { success: true, data: { expiresIn: refreshed.expiresIn } });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/auth/logout') {
        const isNative = isNativeAndroidClient(ctx.req.headers);
        const body = await ctx.readJson<{ refreshToken?: string }>().catch(() => ({} as { refreshToken?: string }));
        const cookieRefresh = extractRefreshCookie(ctx.req.headers);
        await useCases.logout(
          extractAccessToken(ctx.req.headers),
          (typeof body?.refreshToken === 'string' ? body.refreshToken : null) ?? cookieRefresh
        );
        if (!isNative) {
          ctx.res.setHeader('Set-Cookie', [
            formatClearCookie('sr_access', true, secureCookies),
            formatClearCookie('sr_refresh', true, secureCookies),
            formatClearCookie('sr_csrf', false, secureCookies),
          ]);
        }
        ctx.sendJson(200, { success: true, data: { ok: true } });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/auth/password/forgot') {
        const body = parseWithSchema(forgotPasswordBodySchema, await ctx.readJson(), 'password reset request');
        const clientIp =
          (ctx.req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ||
          ctx.req.socket.remoteAddress;
        const info = await useCases.requestPasswordReset(body.email, clientIp);
        ctx.sendJson(200, {
          success: true,
          data: {
            message: 'If an account matches that email, password reset instructions have been sent.',
            ...info,
          },
        });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/auth/password/reset') {
        const body = parseWithSchema(resetPasswordBodySchema, await ctx.readJson(), 'password reset confirmation');
        await useCases.resetPassword(body.token, body.newPassword);
        ctx.sendJson(200, { success: true, data: { reset: true } });
        return true;
      }

      const internalSosStatusMatch = ctx.pathname.match(/^\/internal\/v1\/sessions\/([^/]+)\/sos-status$/);
      if (ctx.method === 'GET' && internalSosStatusMatch) {
        const jti = decodeURIComponent(internalSosStatusMatch[1]!);
        const userId = ctx.query.get('userId') ?? '';
        const iatMs = Number(ctx.query.get('iatMs') ?? 0);
        if (!userId || !Number.isFinite(iatMs) || iatMs <= 0) {
          ctx.sendJson(400, { success: false, message: 'userId and iatMs are required.' });
          return true;
        }
        const status = await useCases.isSessionActiveForSos(userId, jti, iatMs);
        ctx.sendJson(200, { success: true, data: status });
        return true;
      }

      // ── Internal Service Endpoints (token-verified by service-kit) ──
      const internalTargetsMatch = ctx.pathname.match(/^\/internal\/v1\/users\/([^/]+)\/notification-targets$/);
      if (ctx.method === 'GET' && internalTargetsMatch) {
        const targets = await useCases.getNotificationTargets(decodeURIComponent(internalTargetsMatch[1]!));
        ctx.sendJson(200, { success: true, data: targets });
        return true;
      }

      const internalContactMatch = ctx.pathname.match(/^\/internal\/v1\/contacts\/([^/]+)$/);
      if (ctx.method === 'GET' && internalContactMatch) {
        const activeContacts = await useCases.listContacts(decodeURIComponent(internalContactMatch[1]!));
        ctx.sendJson(200, { success: true, data: activeContacts });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/internal/v1/outbox/pending') {
        ctx.sendJson(200, { success: true, data: await outbox.listPending(50, { includeScheduled: true }) });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/internal/v1/outbox/failed') {
        const failed = outbox.listFailed ? await outbox.listFailed(50) : [];
        ctx.sendJson(200, { success: true, data: failed });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/internal/v1/admin/login') {
        const body = parseWithSchema(adminLoginBodySchema, await ctx.readJson(), 'admin login request');
        const clientIp =
          (ctx.req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ||
          ctx.req.socket.remoteAddress;
        const result = await useCases.adminLogin({
          email: body.email,
          password: body.password,
          totpCode: body.totpCode,
          recoveryCode: body.recoveryCode,
          remoteAddress: clientIp,
          traceparent: ctx.traceparent,
        });
        ctx.sendJson(200, { success: true, data: result });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/internal/v1/admin/logout') {
        const body = await ctx.readJson<{ token?: string; refreshToken?: string }>();
        await useCases.logout(
          typeof body.token === 'string' ? body.token : null,
          typeof body.refreshToken === 'string' ? body.refreshToken : null
        );
        ctx.sendJson(200, { success: true, data: { ok: true } });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/internal/v1/admin/refresh') {
        const body = await ctx.readJson<{ refreshToken?: string }>();
        const clientIp =
          (ctx.req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ||
          ctx.req.socket.remoteAddress;
        const refreshed = await useCases.refreshNativeSession(
          typeof body.refreshToken === 'string' ? body.refreshToken : null,
          {
            remoteAddress: clientIp,
            userAgent: typeof ctx.req.headers['user-agent'] === 'string' ? ctx.req.headers['user-agent'] : undefined,
          },
          { requireAdmin: true }
        );
        ctx.sendJson(200, { success: true, data: refreshed });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/internal/v1/admin/session/verify') {
        const body = await ctx.readJson<{ token?: string }>();
        const token = typeof body.token === 'string' ? body.token : '';
        const claims = token ? await useCases.verifyAccessToken(token) : null;
        if (!claims) {
          throw new UnauthorizedError('Session expired or revoked.');
        }
        const rawUser = await useCases.getUserForAdmin(claims.sub);
        if (rawUser.isSuspended || !isAdminRole(rawUser.role)) {
          throw new UnauthorizedError('Administrator session is no longer active.');
        }
        const role = normalizeAdminRole(rawUser.role);
        ctx.sendJson(200, {
          success: true,
          data: {
            id: rawUser.id,
            email: rawUser.email,
            name: rawUser.name,
            role,
            mfaEnabled: Boolean(rawUser.mfaEnabled),
            permissions: role ? [...listAdminPermissions(role)] : [],
          },
        });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/internal/v1/admin/mfa/verify') {
        const body = parseWithSchema(
          internalStepUpMfaBodySchema,
          await ctx.readJson(),
          'step-up MFA verification'
        );
        const clientIp =
          (ctx.req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ||
          ctx.req.socket.remoteAddress;
        const result = await useCases.verifyStepUpMfa(
          body.userId,
          { totpCode: body.totpCode, recoveryCode: body.recoveryCode },
          clientIp,
          ctx.traceparent
        );
        ctx.sendJson(200, { success: true, data: result });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/internal/v1/admin/super-admins') {
        const superAdmins = await useCases.listActiveSuperAdmins();
        ctx.sendJson(200, { success: true, data: superAdmins });
        return true;
      }

      const internalRevokeSessionsMatch = ctx.pathname.match(
        /^\/internal\/v1\/admin\/users\/([^/]+)\/revoke-sessions$/
      );
      if (ctx.method === 'POST' && internalRevokeSessionsMatch) {
        const targetUserId = decodeURIComponent(internalRevokeSessionsMatch[1]!);
        const revoked = await useCases.revokeAllUserSessions(targetUserId);
        ctx.sendJson(200, { success: true, data: revoked });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/internal/v1/admin/forgot-password') {
        const body = parseWithSchema(forgotPasswordBodySchema, await ctx.readJson(), 'admin password reset request');
        await useCases.requestPasswordReset(body.email);
        ctx.sendJson(200, {
          success: true,
          message: 'If an operator account matches that email, recovery instructions have been dispatched.',
        });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/internal/v1/admin/users/lookup') {
        const rawIds = ctx.query.get('ids') ?? '';
        const ids = rawIds.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 100);
        const users = await useCases.lookupUsersForAdmin(ids);
        ctx.sendJson(200, { success: true, data: users });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/internal/v1/admin/users/export') {
        const users = await useCases.exportUsersForAdmin();
        ctx.sendJson(200, { success: true, data: users });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/internal/v1/admin/users') {
        const query = parseQueryWithSchema(adminUsersQuerySchema, ctx.query, 'admin users query');
        const suspended =
          query.suspended === undefined ? undefined : query.suspended === 'true';
        const page = await useCases.listUsersForAdmin({
          search: query.search,
          suspended,
          limit: query.limit,
          cursor: query.cursor,
        });
        ctx.sendJson(200, { success: true, data: page.items, meta: page.meta });
        return true;
      }

      const internalAdminUserContactsMatch = ctx.pathname.match(/^\/internal\/v1\/admin\/users\/([^/]+)\/contacts$/);
      if (ctx.method === 'GET' && internalAdminUserContactsMatch) {
        const contacts = await useCases.listContacts(decodeURIComponent(internalAdminUserContactsMatch[1]!));
        ctx.sendJson(200, { success: true, data: contacts });
        return true;
      }

      const internalAdminSuspendMatch = ctx.pathname.match(/^\/internal\/v1\/admin\/users\/([^/]+)\/suspend$/);
      if (ctx.method === 'PUT' && internalAdminSuspendMatch) {
        const body = parseWithSchema(adminSuspendUserBodySchema, await ctx.readJson(), 'admin suspend user');
        const updated = await useCases.setUserSuspendedForAdmin(
          decodeURIComponent(internalAdminSuspendMatch[1]!),
          body.suspend,
          body.reason
        );
        ctx.sendJson(200, { success: true, data: updated });
        return true;
      }

      const internalAdminUserMatch = ctx.pathname.match(/^\/internal\/v1\/admin\/users\/([^/]+)$/);
      if (internalAdminUserMatch) {
        const targetUserId = decodeURIComponent(internalAdminUserMatch[1]!);
        if (ctx.method === 'GET') {
          ctx.sendJson(200, { success: true, data: await useCases.getUserForAdmin(targetUserId) });
          return true;
        }
        if (ctx.method === 'PUT') {
          const body = parseWithSchema(adminUpdateUserBodySchema, await ctx.readJson(), 'admin user update');
          const updated = await useCases.updateUserProfileForAdmin(targetUserId, body);
          ctx.sendJson(200, { success: true, data: updated });
          return true;
        }
        if (ctx.method === 'DELETE') {
          await useCases.softDeleteUserForAdmin(targetUserId);
          ctx.sendJson(200, { success: true, data: { deleted: true } });
          return true;
        }
      }

      if (ctx.method === 'POST' && ctx.pathname === '/internal/v1/privacy/finalize-deletions') {
        const finalized = await useCases.finalizeDueDeletions();
        ctx.sendJson(200, { success: true, data: finalized });
        return true;
      }

      // ── Authenticated User, MFA & Contacts Endpoints ────────────
      const accessToken = extractAccessToken(ctx.req.headers);
      const claims = accessToken ? await useCases.verifyAccessToken(accessToken) : null;
      if (accessToken && !claims) {
        throw new UnauthorizedError('Session expired or revoked.');
      }
      const effectiveUserId = claims?.sub ?? ctx.userId;
      if (!effectiveUserId) {
        throw new UnauthorizedError('Authentication required.');
      }

      if (ctx.method === 'GET' && ctx.pathname === '/users/me') {
        ctx.sendJson(200, { success: true, data: await useCases.getProfile(effectiveUserId) });
        return true;
      }

      if (ctx.method === 'PUT' && ctx.pathname === '/users/fcm-token') {
        const body = parseWithSchema(fcmTokenBodySchema, await ctx.readJson(), 'FCM token update');
        await useCases.updateFcmToken(effectiveUserId, body.fcmToken ?? null);
        ctx.sendJson(200, { success: true, data: { updated: true } });
        return true;
      }

      if (ctx.method === 'PUT' && ctx.pathname === '/users/duress-password') {
        const body = parseWithSchema(setDuressPasswordBodySchema, await ctx.readJson(), 'duress password update');
        const result = await useCases.setDuressPassword(
          effectiveUserId,
          body.currentPassword,
          body.duressPassword ? body.duressPassword : null
        );
        ctx.sendJson(200, { success: true, data: result });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/users/verification/request') {
        const body = parseWithSchema(requestVerificationBodySchema, await ctx.readJson(), 'verification code request');
        const clientIp =
          (ctx.req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ||
          ctx.req.socket.remoteAddress;
        const result = await useCases.requestVerification(effectiveUserId, body.channel, clientIp);
        ctx.sendJson(200, { success: true, data: result });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/users/verification/confirm') {
        const body = parseWithSchema(confirmVerificationBodySchema, await ctx.readJson(), 'verification code confirmation');
        const result = await useCases.confirmVerification(effectiveUserId, body.channel, body.code);
        ctx.sendJson(200, { success: true, data: result });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/users/sessions') {
        const sessions = await useCases.listSessions(effectiveUserId, claims?.sid ?? claims?.jti ?? null);
        ctx.sendJson(200, { success: true, data: sessions });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/users/sessions/revoke-others') {
        const result = await useCases.revokeOtherSessions(effectiveUserId, claims?.sid ?? claims?.jti ?? null);
        ctx.sendJson(200, { success: true, data: result });
        return true;
      }

      const userSessionMatch = ctx.pathname.match(/^\/users\/sessions\/([^/]+)$/);
      if (ctx.method === 'DELETE' && userSessionMatch) {
        const targetJti = decodeURIComponent(userSessionMatch[1]!);
        const result = await useCases.revokeSessionById(effectiveUserId, targetJti);
        if ((claims?.sid && claims.sid === targetJti) || (claims?.jti && claims.jti === targetJti)) {
          ctx.res.setHeader('Set-Cookie', [
            formatClearCookie('sr_access', true, secureCookies),
            formatClearCookie('sr_refresh', true, secureCookies),
            formatClearCookie('sr_csrf', false, secureCookies),
          ]);
        }
        ctx.sendJson(200, { success: true, data: result });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/users/preferences') {
        const preferences = await useCases.getPreferences(effectiveUserId);
        ctx.sendJson(200, { success: true, data: preferences });
        return true;
      }

      if (ctx.method === 'PUT' && ctx.pathname === '/users/preferences') {
        const body = parseWithSchema(updatePreferencesBodySchema, await ctx.readJson(), 'preferences update');
        const updated = await useCases.updatePreferences(effectiveUserId, body);
        ctx.sendJson(200, { success: true, data: updated });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/users/export') {
        const payload = await useCases.exportUserData(effectiveUserId, claims?.jti ?? null);
        const dateStamp = payload.exportedAt.slice(0, 10);
        ctx.res.setHeader('Content-Disposition', `attachment; filename="saferoam-export-${dateStamp}.json"`);
        ctx.sendJson(200, { success: true, data: payload });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/users/delete') {
        const body = parseWithSchema(deleteAccountBodySchema, await ctx.readJson(), 'account deletion request');
        const result = await useCases.requestAccountDeletion(
          effectiveUserId,
          body.currentPassword,
          body.confirmation,
          ctx.traceparent
        );
        if (!isNativeAndroidClient(ctx.req.headers)) {
          ctx.res.setHeader('Set-Cookie', [
            formatClearCookie('sr_access', true, secureCookies),
            formatClearCookie('sr_refresh', true, secureCookies),
            formatClearCookie('sr_csrf', false, secureCookies),
          ]);
        }
        ctx.sendJson(200, { success: true, data: result });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/auth/password/change') {
        const body = parseWithSchema(changePasswordBodySchema, await ctx.readJson(), 'password change request');
        await useCases.changePassword(
          effectiveUserId,
          body.currentPassword,
          body.newPassword,
          accessToken
        );
        if (!isNativeAndroidClient(ctx.req.headers)) {
          ctx.res.setHeader('Set-Cookie', [
            formatClearCookie('sr_access', true, secureCookies),
            formatClearCookie('sr_refresh', true, secureCookies),
            formatClearCookie('sr_csrf', false, secureCookies),
          ]);
        }
        ctx.sendJson(200, { success: true, data: { updated: true } });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/auth/mfa/enroll') {
        const enrollment = await useCases.enrollMfa(effectiveUserId);
        ctx.sendJson(200, { success: true, data: enrollment });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/auth/mfa/confirm') {
        const isNative = isNativeAndroidClient(ctx.req.headers);
        const body = parseWithSchema(mfaConfirmBodySchema, await ctx.readJson(), 'MFA confirmation');
        const confirmed = await useCases.confirmMfa(
          effectiveUserId,
          body.totpCode,
          accessToken,
          true
        );
        if (!isNative) {
          const cookiesToSet = [formatSessionCookie(confirmed.token, confirmed.expiresIn, secureCookies)];
          if (confirmed.refreshToken) {
            cookiesToSet.push(formatRefreshCookie(confirmed.refreshToken, REFRESH_TOKEN_TTL_SECONDS, secureCookies));
          }
          ctx.res.setHeader('Set-Cookie', cookiesToSet);
        }
        ctx.sendJson(200, {
          success: true,
          data: {
            mfaEnabled: confirmed.mfaEnabled,
            mfaRecoveryCodesRemaining: confirmed.mfaRecoveryCodesRemaining,
            ...(isNative && confirmed.refreshToken
              ? { accessToken: confirmed.token, refreshToken: confirmed.refreshToken, expiresIn: confirmed.expiresIn }
              : {}),
          },
        });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/auth/mfa/disable') {
        const isNative = isNativeAndroidClient(ctx.req.headers);
        const body = parseWithSchema(mfaDisableBodySchema, await ctx.readJson(), 'MFA disable request');
        const disabled = await useCases.disableMfa(
          effectiveUserId,
          body.currentPassword,
          { totpCode: body.totpCode, recoveryCode: body.recoveryCode },
          accessToken,
          true
        );
        if (!isNative) {
          const cookiesToSet = [formatSessionCookie(disabled.token, disabled.expiresIn, secureCookies)];
          if (disabled.refreshToken) {
            cookiesToSet.push(formatRefreshCookie(disabled.refreshToken, REFRESH_TOKEN_TTL_SECONDS, secureCookies));
          }
          ctx.res.setHeader('Set-Cookie', cookiesToSet);
        }
        ctx.sendJson(200, {
          success: true,
          data: {
            mfaEnabled: disabled.mfaEnabled,
            ...(isNative && disabled.refreshToken
              ? { accessToken: disabled.token, refreshToken: disabled.refreshToken, expiresIn: disabled.expiresIn }
              : {}),
          },
        });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/contacts') {
        ctx.sendJson(200, { success: true, data: await useCases.listContacts(effectiveUserId) });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/contacts') {
        const body = parseWithSchema(createContactBodySchema, await ctx.readJson(), 'contact creation');
        const created = await useCases.createContact(effectiveUserId, {
          contactName: body.contactName,
          contactPhone: body.contactPhone ?? undefined,
          contactEmail: body.contactEmail ?? undefined,
          priorityLevel: body.priorityLevel,
        });
        ctx.sendJson(201, { success: true, data: created });
        return true;
      }

      if (ctx.method === 'PUT' && ctx.pathname === '/contacts/reorder') {
        const body = parseWithSchema(reorderContactsBodySchema, await ctx.readJson(), 'contact reorder request');
        const reordered = await useCases.reorderContacts(effectiveUserId, body.orderedContactIds);
        ctx.sendJson(200, { success: true, data: reordered });
        return true;
      }

      const contactMatch = ctx.pathname.match(/^\/contacts\/([^/]+)$/);
      if (contactMatch) {
        const contactId = decodeURIComponent(contactMatch[1]!);
        if (ctx.method === 'PATCH') {
          const body = parseWithSchema(updateContactBodySchema, await ctx.readJson(), 'contact update');
          const updated = await useCases.updateContact(effectiveUserId, contactId, body);
          ctx.sendJson(200, { success: true, data: updated });
          return true;
        }
        if (ctx.method === 'DELETE') {
          await useCases.deleteContact(effectiveUserId, contactId);
          ctx.sendJson(200, { success: true, data: { deleted: true } });
          return true;
        }
      }

      return false;
    }
  );

  if (publisher) {
    outboxRelay = new OutboxRelayWorker(outbox, publisher, {
      serviceName: 'identity-service',
      now: options.now,
      pollIntervalMs:
        options.outboxPollIntervalMs ?? parseInt(process.env.OUTBOX_POLL_INTERVAL_MS ?? '1000', 10),
      maxAttempts: options.outboxMaxAttempts ?? parseInt(process.env.OUTBOX_MAX_ATTEMPTS ?? '10', 10),
      baseBackoffMs:
        options.outboxBaseBackoffMs ?? parseInt(process.env.OUTBOX_BASE_BACKOFF_MS ?? '250', 10),
      maxBackoffMs:
        options.outboxMaxBackoffMs ?? parseInt(process.env.OUTBOX_MAX_BACKOFF_MS ?? '30000', 10),
      logger: server.logger,
      onDeadLetter: publisher.publishDeadLetter
        ? async (record, reason) => {
            await publisher.publishDeadLetter!({
              dlqId: crypto.randomUUID(),
              originalTopic: record.topic,
              deadLetterTopic: toDeadLetterTopic(record.topic),
              failedAt: new Date().toISOString(),
              reason,
              attempts: record.attempts,
              sourceService: 'identity-service',
              partitionKey: record.aggregateId,
              idempotencyKey: record.payload.idempotencyKey,
              traceparent: record.payload.traceparent,
              rawValue: JSON.stringify(record.payload),
              envelope: record.payload,
            });
          }
        : undefined,
    });
    if (options.autoStartRelay !== false) {
      outboxRelay.start();
    }
  }

  const startWorkers = () => {
    outboxRelay?.start();
  };

  const stopWorkers = () => {
    outboxRelay?.stop();
  };

  return { ...server, useCases, outbox, outboxRelay, startWorkers, stopWorkers };
}
