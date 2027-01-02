import {
  ADMIN_ROLE_DISPLAY_NAMES,
  ADMIN_ROLES,
  ADMIN_SESSION_MAX_TTL_SECONDS,
  adminAlertsQuerySchema,
  adminCreateGovernanceGrantBodySchema,
  adminCreateIncidentBodySchema,
  adminCreateSupportTicketBodySchema,
  adminEscalationsQuerySchema,
  adminGovernanceGrantsQuerySchema,
  adminIncidentsQuerySchema,
  adminJourneysQuerySchema,
  adminLoginBodySchema,
  adminPatchGovernanceGrantBodySchema,
  adminPatchIncidentBodySchema,
  adminPatchSupportTicketBodySchema,
  adminResolveAlertBodySchema,
  adminSupportTicketsQuerySchema,
  adminSuspendUserBodySchema,
  adminUpdateUserBodySchema,
  adminUsersQuerySchema,
  adminVerifyZoneBodySchema,
  adminZonesQuerySchema,
  applyApiSecurityHeaders,
  auditLogsQuerySchema,
  computeEffectiveGrantStatus,
  ConflictError,
  createMicroserviceServer,
  createWebhookBodySchema,
  evidenceListQuerySchema,
  ForbiddenError,
  forgotPasswordBodySchema,
  hasAdminPermission,
  isAdminRole,
  isGrantableRole,
  listAdminPermissions,
  MfaRequiredError,
  normalizeAdminRole,
  NotFoundError,
  parseCookies,
  parseQueryWithSchema,
  parseWithSchema,
  RateLimitError,
  recordAuditBodySchema,
  requiredApproverCount,
  setFeatureFlagBodySchema,
  toggleWebhookBodySchema,
  UnauthorizedError,
  ValidationError,
  type AdminPermission,
  type AdminRole,
  type AuditEventPayload,
  type SqlExecutor,
} from '@saferoam/contracts';
import { OperationsApplicationService } from './application/operations.service.js';
import type { OperationsRepository } from './domain/models.js';
import {
  OperationsUpstreamClients,
  type OperationsUpstreamRegistry,
} from './infrastructure/clients.js';
import { InMemoryOperationsRepository } from './infrastructure/repositories.js';

export interface OperationsAppOptions {
  readonly port?: number;
  readonly version?: string;
  readonly internalAuthSecret?: string;
  readonly repository?: OperationsRepository;
  readonly db?: SqlExecutor;
  readonly upstreams?: OperationsUpstreamRegistry;
  readonly upstreamTimeoutMs?: number;
  readonly now?: () => number;
}

interface AdminLoginUpstreamResult {
  readonly token: string;
  readonly refreshToken?: string;
  readonly expiresIn: number;
  readonly admin: {
    readonly id: string;
    readonly email: string;
    readonly name: string;
    readonly role: AdminRole;
    readonly mfaEnabled: boolean;
    readonly permissions: readonly AdminPermission[];
  };
}

interface AdminRefreshUpstreamResult {
  readonly token: string;
  readonly refreshToken: string;
  readonly expiresIn: number;
}

interface AdminUserSummary {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly phone?: string;
  readonly role: string;
  readonly mfaEnabled?: boolean;
  readonly isSuspended?: boolean;
  readonly suspensionReason?: string | null;
  readonly createdAt?: string;
}

function extractClientIp(headers: Record<string, string | string[] | undefined>, fallback?: string): string | null {
  const fwd = headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0]!.trim();
  }
  return fallback ?? null;
}

function extractToken(headers: Record<string, string | string[] | undefined>): string | null {
  const authHeader = headers.authorization;
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookies = parseCookies(typeof headers.cookie === 'string' ? headers.cookie : undefined);
  return cookies.sr_admin_access ?? cookies.sr_access ?? null;
}

function extractAdminToken(headers: Record<string, string | string[] | undefined>): string | null {
  const authHeader = headers.authorization;
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookies = parseCookies(typeof headers.cookie === 'string' ? headers.cookie : undefined);
  return cookies.sr_admin_access ?? null;
}

function extractAdminRefreshCookie(headers: Record<string, string | string[] | undefined>): string | null {
  const cookies = parseCookies(typeof headers.cookie === 'string' ? headers.cookie : undefined);
  return cookies.sr_admin_refresh || null;
}

function formatAdminAccessCookie(token: string, maxAgeSec: number, secure: boolean): string {
  return `sr_admin_access=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}; Max-Age=${maxAgeSec}`;
}

function formatAdminRefreshCookie(token: string, maxAgeSec: number, secure: boolean): string {
  return `sr_admin_refresh=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}; Max-Age=${maxAgeSec}`;
}

function formatClearAdminCookie(name: string, secure: boolean): string {
  return `${name}=; Path=/; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}; Max-Age=0`;
}

function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function buildSearchParams(entries: Record<string, string | number | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(entries)) {
    if (v !== undefined && v !== null && String(v) !== '') {
      sp.set(k, String(v));
    }
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}

export function createOperationsApp(options: OperationsAppOptions = {}) {
  const port = options.port ?? parseInt(process.env.PORT ?? '4006', 10);
  const version = options.version ?? process.env.APP_VERSION ?? '2.0.0';
  const repository = options.repository ?? new InMemoryOperationsRepository();
  const useCases = new OperationsApplicationService(repository, { now: options.now });
  const secureCookies = true;
  const upstreams = new OperationsUpstreamClients(options.upstreams, {
    internalAuthSecret: options.internalAuthSecret,
    timeoutMs: options.upstreamTimeoutMs,
  });

  const recordSafeAudit = async (payload: AuditEventPayload) => {
    try {
      await useCases.recordAudit(payload);
    } catch {
      // Never swallow caller's auth/RBAC error if audit persistence fails transiently.
    }
  };

  let auditChainValidGauge = 1;
  let auditChainHeadSeqGauge = 0;

  const server = createMicroserviceServer(
    {
      serviceName: 'operations-service',
      domain: 'ops',
      port,
      version,
      internalAuthSecret: options.internalAuthSecret,
      readinessCheck: options.db ? () => options.db!.ping() : undefined,
      onShutdown: options.db ? () => options.db!.close() : undefined,
      customMetrics: () => [
        `# HELP saferoam_audit_chain_valid Whether the latest audit log hash-chain verification passed (1=valid, 0=broken)`,
        `# TYPE saferoam_audit_chain_valid gauge`,
        `saferoam_audit_chain_valid{service="operations-service"} ${auditChainValidGauge}`,
        `# HELP saferoam_audit_chain_head_seq Latest verified sequence number in the audit log hash chain`,
        `# TYPE saferoam_audit_chain_head_seq gauge`,
        `saferoam_audit_chain_head_seq{service="operations-service"} ${auditChainHeadSeqGauge}`,
      ],
    },
    async (ctx) => {
      const clientIp = extractClientIp(ctx.req.headers, ctx.req.socket.remoteAddress);

      // Internal audit ingestion from peer domain services
      if (ctx.method === 'POST' && ctx.pathname === '/internal/v1/audit') {
        const payload = parseWithSchema(recordAuditBodySchema, await ctx.readJson(), 'audit event');
        const data = await useCases.recordAudit(payload as AuditEventPayload);
        ctx.sendJson(201, { success: true, data });
        return true;
      }

      // ── Public Admin Auth Routes (CSRF-enforced at API gateway) ──
      if (ctx.method === 'POST' && ctx.pathname === '/admin/login') {
        const body = parseWithSchema(adminLoginBodySchema, await ctx.readJson(), 'admin login request');
        try {
          const result = await upstreams.call<AdminLoginUpstreamResult>('identity', {
            method: 'POST',
            path: '/internal/v1/admin/login',
            body: {
              email: body.email,
              password: body.password,
              totpCode: body.totpCode,
              recoveryCode: body.recoveryCode,
            },
            clientIp,
            traceparent: ctx.traceparent,
          });
          const loginData = result.data!;
          await recordSafeAudit({
            actorId: loginData.admin.id,
            actorRole: loginData.admin.role,
            action: 'admin.login',
            resourceType: 'admin_session',
            resourceId: loginData.admin.id,
            outcome: 'success',
            metadata: {
              email: loginData.admin.email,
              mfaEnabled: loginData.admin.mfaEnabled,
              ip: clientIp,
            },
          });
          const cookiesToSet = [formatAdminAccessCookie(loginData.token, loginData.expiresIn, secureCookies)];
          if (loginData.refreshToken) {
            cookiesToSet.push(
              formatAdminRefreshCookie(loginData.refreshToken, ADMIN_SESSION_MAX_TTL_SECONDS, secureCookies)
            );
          }
          ctx.res.setHeader('Set-Cookie', cookiesToSet);
          ctx.sendJson(200, {
            success: true,
            data: {
              expiresIn: loginData.expiresIn,
              admin: loginData.admin,
            },
          });
          return true;
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : 'Admin login failed';
          const status = (err as { statusCode?: number }).statusCode ?? 401;
          await recordSafeAudit({
            actorId: 'anonymous',
            actorRole: 'unknown',
            action: 'admin.login',
            resourceType: 'admin_session',
            resourceId: body.email,
            outcome: status === 403 ? 'denied' : 'failure',
            metadata: {
              reason: errMsg,
              statusCode: status,
              ip: clientIp,
            },
          });
          throw err;
        }
      }

      if (ctx.method === 'POST' && ctx.pathname === '/admin/refresh') {
        // Strict rule: NO fallback to sr_admin_access or sr_access. Must present HttpOnly sr_admin_refresh cookie.
        const refreshToken = extractAdminRefreshCookie(ctx.req.headers);
        if (!refreshToken) {
          throw new UnauthorizedError('Admin refresh token required.');
        }
        const refreshed = await upstreams.call<AdminRefreshUpstreamResult>('identity', {
          method: 'POST',
          path: '/internal/v1/admin/refresh',
          body: { refreshToken },
          clientIp,
          traceparent: ctx.traceparent,
        });
        const refreshData = refreshed.data!;
        ctx.res.setHeader('Set-Cookie', [
          formatAdminAccessCookie(refreshData.token, refreshData.expiresIn, secureCookies),
          formatAdminRefreshCookie(refreshData.refreshToken, ADMIN_SESSION_MAX_TTL_SECONDS, secureCookies),
        ]);
        ctx.sendJson(200, {
          success: true,
          data: {
            expiresIn: refreshData.expiresIn,
          },
        });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/admin/logout') {
        // Strict isolation: only revoke admin token/cookie (sr_admin_access / sr_admin_refresh), never web sr_access.
        const token = extractAdminToken(ctx.req.headers);
        const refreshToken = extractAdminRefreshCookie(ctx.req.headers);
        if ((token || refreshToken) && upstreams.hasService('identity')) {
          await upstreams
            .call('identity', {
              method: 'POST',
              path: '/internal/v1/admin/logout',
              body: {
                ...(token ? { token } : {}),
                ...(refreshToken ? { refreshToken } : {}),
              },
              clientIp,
              traceparent: ctx.traceparent,
            })
            .catch(() => undefined);
        }
        await recordSafeAudit({
          actorId: ctx.userId ?? 'anonymous',
          actorRole: (normalizeAdminRole(ctx.role) ?? (ctx.isAdmin ? 'admin' : 'unknown')) as AuditEventPayload['actorRole'],
          action: 'admin.logout',
          resourceType: 'admin_session',
          resourceId: ctx.userId ?? 'anonymous',
          outcome: 'success',
          metadata: { ip: clientIp },
        });
        ctx.res.setHeader('Set-Cookie', [
          formatClearAdminCookie('sr_admin_access', secureCookies),
          formatClearAdminCookie('sr_admin_refresh', secureCookies),
        ]);
        ctx.sendJson(200, { success: true, data: { ok: true } });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/admin/forgot-password') {
        const body = parseWithSchema(
          forgotPasswordBodySchema,
          await ctx.readJson(),
          'admin password reset request'
        );
        const result = await upstreams.call('identity', {
          method: 'POST',
          path: '/internal/v1/admin/forgot-password',
          body: { email: body.email },
          clientIp,
          traceparent: ctx.traceparent,
        });
        await recordSafeAudit({
          actorId: 'anonymous',
          actorRole: 'unknown',
          action: 'admin.forgot_password',
          resourceType: 'admin_account',
          resourceId: body.email,
          outcome: 'success',
          metadata: { ip: clientIp },
        });
        ctx.sendJson(200, {
          success: true,
          message:
            result.message ??
            'If an operator account matches that email, recovery instructions have been dispatched.',
        });
        return true;
      }

      // ── Admin RBAC & Mandatory MFA Enforcement ──────────────────
      const normalizedRole = normalizeAdminRole(ctx.role ?? (ctx.isAdmin ? 'admin' : null));
      if (!ctx.isAdmin || !normalizedRole || !isAdminRole(ctx.role ?? (ctx.isAdmin ? 'admin' : null))) {
        await recordSafeAudit({
          actorId: ctx.userId ?? 'anonymous',
          actorRole: (normalizeAdminRole(ctx.role) ?? (ctx.userId ? 'user' : 'unknown')) as AuditEventPayload['actorRole'],
          action: 'admin.access',
          resourceType: 'admin_route',
          resourceId: `${ctx.method} ${ctx.pathname}`,
          outcome: 'denied',
          metadata: { reason: 'not_admin', ip: clientIp },
        });
        throw new ForbiddenError('Administrator privileges required.');
      }

      if (!ctx.mfaVerified || ctx.isDuress) {
        await recordSafeAudit({
          actorId: ctx.userId ?? 'unknown',
          actorRole: normalizedRole,
          action: 'admin.access',
          resourceType: 'admin_route',
          resourceId: `${ctx.method} ${ctx.pathname}`,
          outcome: 'denied',
          metadata: {
            reason: ctx.isDuress ? 'duress_session' : 'mfa_not_verified',
            ip: clientIp,
          },
        });
        throw new MfaRequiredError(
          'Multi-factor authentication is required for administrator access.',
          403,
          { mfaRequired: true }
        );
      }

      const actorId = ctx.userId ?? 'admin';
      const initialActorRole: AdminRole = normalizedRole;
      let canReadSensitiveLocation = hasAdminPermission(initialActorRole, 'locations:read_sensitive');

      // Server-side revocation check so logged-out / revoked / suspended admin tokens fail closed.
      let verifiedAdminProfile: {
        readonly id: string;
        readonly email: string;
        readonly name: string;
        readonly role: AdminRole;
        readonly mfaEnabled: boolean;
        readonly permissions: readonly AdminPermission[];
      } | null = null;
      const rawSessionToken = extractToken(ctx.req.headers);
      if (rawSessionToken && upstreams.hasService('identity')) {
        try {
          const verifyRes = await upstreams.call<{
            id: string;
            email: string;
            name: string;
            role: AdminRole;
            mfaEnabled: boolean;
            permissions: AdminPermission[];
          }>('identity', {
            method: 'POST',
            path: '/internal/v1/admin/session/verify',
            body: { token: rawSessionToken },
            actorId,
            clientIp,
            traceparent: ctx.traceparent,
          });
          verifiedAdminProfile = verifyRes.data ?? null;
        } catch (err) {
          await recordSafeAudit({
            actorId,
            actorRole: initialActorRole,
            action: 'admin.session.verify',
            resourceType: 'admin_session',
            resourceId: `${ctx.method} ${ctx.pathname}`,
            outcome: 'denied',
            metadata: { reason: 'revoked_or_expired', ip: clientIp },
          });
          throw err;
        }
      }

      // Compute effective permissions live from verified base role + unexpired approved grants.
      // Fails safe to base permissions only if the grant lookup errors (Change 7).
      const actorRole: AdminRole = verifiedAdminProfile?.role ?? initialActorRole;
      canReadSensitiveLocation = hasAdminPermission(actorRole, 'locations:read_sensitive');
      const { permissions: effectivePermissions } = await useCases.getEffectivePermissionsForAdmin(
        actorId,
        actorRole
      );
      const effectivePermissionSet = new Set<AdminPermission>(effectivePermissions);

      const requirePermission = async (
        permission: AdminPermission,
        action: string,
        resourceType: string,
        resourceId: string
      ) => {
        if (!effectivePermissionSet.has(permission)) {
          await recordSafeAudit({
            actorId,
            actorRole,
            action,
            resourceType,
            resourceId,
            outcome: 'denied',
            metadata: { requiredPermission: permission, ip: clientIp },
          });
          throw new ForbiddenError(`Permission "${permission}" is required for role "${actorRole}".`);
        }
      };

      // ── Session & Role Metadata ─────────────────────────────────
      if (ctx.method === 'GET' && ctx.pathname === '/admin/session') {
        const permissions = [...effectivePermissions];
        let profile: AdminUserSummary | null = verifiedAdminProfile
          ? {
              id: verifiedAdminProfile.id,
              email: verifiedAdminProfile.email,
              name: verifiedAdminProfile.name,
              role: verifiedAdminProfile.role,
              mfaEnabled: verifiedAdminProfile.mfaEnabled,
            }
          : null;
        if (!profile && ctx.userId && upstreams.hasService('identity')) {
          try {
            const res = await upstreams.call<AdminUserSummary>('identity', {
              method: 'GET',
              path: `/internal/v1/admin/users/${encodeURIComponent(ctx.userId)}`,
              actorId,
              traceparent: ctx.traceparent,
            });
            profile = res.data ?? null;
          } catch {
            profile = null;
          }
        }
        await recordSafeAudit({
          actorId,
          actorRole,
          action: 'admin.session.read',
          resourceType: 'admin_session',
          resourceId: actorId,
          outcome: 'success',
        });
        ctx.sendJson(200, {
          success: true,
          data: {
            admin: {
              id: profile?.id ?? actorId,
              email: profile?.email ?? '',
              name: profile?.name ?? 'Administrator',
              role: actorRole,
              mfaEnabled: Boolean(profile?.mfaEnabled ?? true),
              permissions,
            },
          },
        });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/admin/roles') {
        await requirePermission('dashboard:read', 'admin.roles.read', 'admin_roles', 'all');
        const roles = ADMIN_ROLES.map((role) => ({
          id: role,
          role,
          name: ADMIN_ROLE_DISPLAY_NAMES[role],
          grantable: isGrantableRole(role),
          permissions: [...listAdminPermissions(role)],
        }));
        ctx.sendJson(200, { success: true, data: roles });
        return true;
      }

      // ── Dashboard ───────────────────────────────────────────────
      if (ctx.method === 'GET' && ctx.pathname === '/admin/dashboard') {
        await requirePermission('dashboard:read', 'admin.dashboard.read', 'dashboard', 'summary');
        const base = await useCases.getDashboardSummary();
        const [usersRes, activeJourneysRes, openAlertsRes, pendingZonesRes, activeEscRes] =
          await Promise.all([
            upstreams.hasService('identity')
              ? upstreams
                  .call<unknown[]>('identity', {
                    method: 'GET',
                    path: '/internal/v1/admin/users?limit=1',
                    actorId,
                    traceparent: ctx.traceparent,
                  })
                  .catch(() => null)
              : Promise.resolve(null),
            upstreams.hasService('journey')
              ? upstreams
                  .call<unknown[]>('journey', {
                    method: 'GET',
                    path: '/internal/v1/admin/journeys?status=active&limit=1&includeLocation=false',
                    actorId,
                    traceparent: ctx.traceparent,
                  })
                  .catch(() => null)
              : Promise.resolve(null),
            upstreams.hasService('alerting')
              ? upstreams
                  .call<unknown[]>('alerting', {
                    method: 'GET',
                    path: '/internal/v1/admin/alerts?status=active&limit=1&includeLocation=false',
                    actorId,
                    traceparent: ctx.traceparent,
                  })
                  .catch(() => null)
              : Promise.resolve(null),
            upstreams.hasService('community')
              ? upstreams
                  .call<unknown[]>('community', {
                    method: 'GET',
                    path: '/internal/v1/admin/zones?status=pending&limit=1',
                    actorId,
                    traceparent: ctx.traceparent,
                  })
                  .catch(() => null)
              : Promise.resolve(null),
            upstreams.hasService('alerting')
              ? upstreams
                  .call<unknown[]>('alerting', {
                    method: 'GET',
                    path: '/internal/v1/admin/escalations/active?limit=1&includeLocation=false',
                    actorId,
                    traceparent: ctx.traceparent,
                  })
                  .catch(() => null)
              : Promise.resolve(null),
          ]);

        await recordSafeAudit({
          actorId,
          actorRole,
          action: 'admin.dashboard.read',
          resourceType: 'dashboard',
          resourceId: 'summary',
          outcome: 'success',
        });
        ctx.sendJson(200, {
          success: true,
          data: {
            ...base,
            totalUsers: Number(usersRes?.meta?.total ?? 0),
            activeJourneys: Number(activeJourneysRes?.meta?.total ?? 0),
            openAlerts: Number(openAlertsRes?.meta?.total ?? 0),
            pendingZones: Number(pendingZonesRes?.meta?.total ?? 0),
            activeEscalations: Number(activeEscRes?.meta?.total ?? 0),
          },
        });
        return true;
      }

      // ── Users ───────────────────────────────────────────────────
      if (ctx.method === 'GET' && ctx.pathname === '/admin/users/export') {
        await requirePermission('users:export', 'admin.users.export', 'user', 'all');
        const res = await upstreams.call<AdminUserSummary[]>('identity', {
          method: 'GET',
          path: '/internal/v1/admin/users/export',
          actorId,
          traceparent: ctx.traceparent,
        });
        const rows = res.data ?? [];
        const header = ['id', 'name', 'email', 'phone', 'role', 'mfaEnabled', 'isSuspended', 'createdAt']
          .map(escapeCsvCell)
          .join(',');
        const lines = rows.map((u) =>
          [u.id, u.name, u.email, u.phone ?? '', u.role, Boolean(u.mfaEnabled), Boolean(u.isSuspended), u.createdAt ?? '']
            .map(escapeCsvCell)
            .join(',')
        );
        const csv = [header, ...lines].join('\n');

        await recordSafeAudit({
          actorId,
          actorRole,
          action: 'admin.users.export',
          resourceType: 'user',
          resourceId: 'all',
          outcome: 'success',
          metadata: { rowCount: rows.length, ip: clientIp },
        });
        applyApiSecurityHeaders(ctx.res);
        ctx.res.statusCode = 200;
        ctx.res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        ctx.res.setHeader('Content-Disposition', 'attachment; filename="saferoam-users-export.csv"');
        ctx.res.setHeader('Cache-Control', 'no-store');
        ctx.res.end(csv);
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/admin/users') {
        await requirePermission('users:read', 'admin.users.list', 'user', 'collection');
        const query = parseQueryWithSchema(adminUsersQuerySchema, ctx.query, 'admin users query');
        const qs = buildSearchParams({
          limit: query.limit,
          cursor: query.cursor,
          search: query.search,
          suspended: query.suspended,
        });
        const res = await upstreams.call('identity', {
          method: 'GET',
          path: `/internal/v1/admin/users${qs}`,
          actorId,
          traceparent: ctx.traceparent,
        });
        await recordSafeAudit({
          actorId,
          actorRole,
          action: 'admin.users.list',
          resourceType: 'user',
          resourceId: 'collection',
          outcome: 'success',
          metadata: { search: query.search ?? null, suspended: query.suspended ?? null, limit: query.limit },
        });
        ctx.sendJson(200, { success: true, data: res.data ?? [], meta: res.meta });
        return true;
      }

      const userSubMatch = ctx.pathname.match(
        /^\/admin\/users\/([^/]+)\/(journeys|alerts|contacts|zone-reports|evidence|suspend)$/
      );
      if (userSubMatch) {
        const targetUserId = decodeURIComponent(userSubMatch[1]!);
        const sub = userSubMatch[2]!;

        if (sub === 'journeys' && ctx.method === 'GET') {
          await requirePermission('journeys:read', 'admin.user.journeys.read', 'journey', targetUserId);
          const query = parseQueryWithSchema(adminJourneysQuerySchema, ctx.query, 'admin journeys query');
          const qs = buildSearchParams({
            userId: targetUserId,
            status: query.status,
            limit: query.limit,
            cursor: query.cursor,
            includeLocation: canReadSensitiveLocation ? 'true' : 'false',
          });
          const res = await upstreams.call('journey', {
            method: 'GET',
            path: `/internal/v1/admin/journeys${qs}`,
            actorId,
            traceparent: ctx.traceparent,
          });
          await recordSafeAudit({
            actorId,
            actorRole,
            action: 'admin.user.journeys.read',
            resourceType: 'journey',
            resourceId: targetUserId,
            outcome: 'success',
            metadata: { includeLocation: canReadSensitiveLocation },
          });
          ctx.sendJson(200, { success: true, data: res.data ?? [], meta: res.meta });
          return true;
        }

        if (sub === 'alerts' && ctx.method === 'GET') {
          await requirePermission('alerts:read', 'admin.user.alerts.read', 'alert', targetUserId);
          const query = parseQueryWithSchema(adminAlertsQuerySchema, ctx.query, 'admin alerts query');
          const qs = buildSearchParams({
            userId: targetUserId,
            status: query.status,
            limit: query.limit,
            cursor: query.cursor,
            includeLocation: canReadSensitiveLocation ? 'true' : 'false',
          });
          const res = await upstreams.call('alerting', {
            method: 'GET',
            path: `/internal/v1/admin/alerts${qs}`,
            actorId,
            traceparent: ctx.traceparent,
          });
          await recordSafeAudit({
            actorId,
            actorRole,
            action: 'admin.user.alerts.read',
            resourceType: 'alert',
            resourceId: targetUserId,
            outcome: 'success',
            metadata: { includeLocation: canReadSensitiveLocation },
          });
          ctx.sendJson(200, { success: true, data: res.data ?? [], meta: res.meta });
          return true;
        }

        if (sub === 'contacts' && ctx.method === 'GET') {
          await requirePermission('users:contacts:read', 'admin.user.contacts.read', 'contact', targetUserId);
          const res = await upstreams.call('identity', {
            method: 'GET',
            path: `/internal/v1/admin/users/${encodeURIComponent(targetUserId)}/contacts`,
            actorId,
            traceparent: ctx.traceparent,
          });
          await recordSafeAudit({
            actorId,
            actorRole,
            action: 'admin.user.contacts.read',
            resourceType: 'contact',
            resourceId: targetUserId,
            outcome: 'success',
          });
          ctx.sendJson(200, { success: true, data: res.data ?? [] });
          return true;
        }

        if (sub === 'zone-reports' && ctx.method === 'GET') {
          await requirePermission('zones:read', 'admin.user.zones.read', 'unsafe_zone', targetUserId);
          const query = parseQueryWithSchema(adminZonesQuerySchema, ctx.query, 'admin zones query');
          const qs = buildSearchParams({
            reporterUserId: targetUserId,
            status: query.status,
            limit: query.limit,
            cursor: query.cursor,
          });
          const res = await upstreams.call('community', {
            method: 'GET',
            path: `/internal/v1/admin/zones${qs}`,
            actorId,
            traceparent: ctx.traceparent,
          });
          await recordSafeAudit({
            actorId,
            actorRole,
            action: 'admin.user.zones.read',
            resourceType: 'unsafe_zone',
            resourceId: targetUserId,
            outcome: 'success',
          });
          ctx.sendJson(200, { success: true, data: res.data ?? [], meta: res.meta });
          return true;
        }

        if (sub === 'evidence' && ctx.method === 'GET') {
          await requirePermission('users:evidence:read', 'admin.user.evidence.read', 'evidence', targetUserId);
          const query = parseQueryWithSchema(evidenceListQuerySchema, ctx.query, 'admin evidence query');
          const qs = buildSearchParams({ limit: query.limit, cursor: query.cursor });
          const res = await upstreams.call('evidence', {
            method: 'GET',
            path: `/internal/v1/admin/users/${encodeURIComponent(targetUserId)}/evidence${qs}`,
            actorId,
            traceparent: ctx.traceparent,
          });
          await recordSafeAudit({
            actorId,
            actorRole,
            action: 'admin.user.evidence.read',
            resourceType: 'evidence',
            resourceId: targetUserId,
            outcome: 'success',
            metadata: { metadataOnly: true },
          });
          ctx.sendJson(200, { success: true, data: res.data ?? [], meta: res.meta });
          return true;
        }

        if (sub === 'suspend' && ctx.method === 'PUT') {
          await requirePermission('users:suspend', 'admin.user.suspend', 'user', targetUserId);
          const body = parseWithSchema(adminSuspendUserBodySchema, await ctx.readJson(), 'admin suspend user');
          const res = await upstreams.call('identity', {
            method: 'PUT',
            path: `/internal/v1/admin/users/${encodeURIComponent(targetUserId)}/suspend`,
            body,
            actorId,
            traceparent: ctx.traceparent,
          });
          await recordSafeAudit({
            actorId,
            actorRole,
            action: body.suspend ? 'admin.user.suspend' : 'admin.user.unsuspend',
            resourceType: 'user',
            resourceId: targetUserId,
            outcome: 'success',
            metadata: { reason: body.reason ?? null },
          });
          ctx.sendJson(200, { success: true, data: res.data });
          return true;
        }
      }

      const userIdMatch = ctx.pathname.match(/^\/admin\/users\/([^/]+)$/);
      if (userIdMatch) {
        const targetUserId = decodeURIComponent(userIdMatch[1]!);
        if (ctx.method === 'GET') {
          await requirePermission('users:read', 'admin.user.read', 'user', targetUserId);
          const userRes = await upstreams.call<AdminUserSummary>('identity', {
            method: 'GET',
            path: `/internal/v1/admin/users/${encodeURIComponent(targetUserId)}`,
            actorId,
            traceparent: ctx.traceparent,
          });
          const [journeysRes, alertsRes, contactsRes, zonesRes, evidenceRes] = await Promise.all([
            upstreams.hasService('journey')
              ? upstreams
                  .call('journey', {
                    method: 'GET',
                    path: `/internal/v1/admin/journeys?userId=${encodeURIComponent(targetUserId)}&limit=1&includeLocation=false`,
                    actorId,
                    traceparent: ctx.traceparent,
                  })
                  .catch(() => null)
              : Promise.resolve(null),
            upstreams.hasService('alerting')
              ? upstreams
                  .call('alerting', {
                    method: 'GET',
                    path: `/internal/v1/admin/alerts?userId=${encodeURIComponent(targetUserId)}&limit=1&includeLocation=false`,
                    actorId,
                    traceparent: ctx.traceparent,
                  })
                  .catch(() => null)
              : Promise.resolve(null),
            effectivePermissionSet.has('users:contacts:read')
              ? upstreams
                  .call<unknown[]>('identity', {
                    method: 'GET',
                    path: `/internal/v1/admin/users/${encodeURIComponent(targetUserId)}/contacts`,
                    actorId,
                    traceparent: ctx.traceparent,
                  })
                  .catch(() => null)
              : Promise.resolve(null),
            upstreams.hasService('community')
              ? upstreams
                  .call('community', {
                    method: 'GET',
                    path: `/internal/v1/admin/zones?reporterUserId=${encodeURIComponent(targetUserId)}&limit=1`,
                    actorId,
                    traceparent: ctx.traceparent,
                  })
                  .catch(() => null)
              : Promise.resolve(null),
            effectivePermissionSet.has('users:evidence:read') && upstreams.hasService('evidence')
              ? upstreams
                  .call('evidence', {
                    method: 'GET',
                    path: `/internal/v1/admin/users/${encodeURIComponent(targetUserId)}/evidence?limit=1`,
                    actorId,
                    traceparent: ctx.traceparent,
                  })
                  .catch(() => null)
              : Promise.resolve(null),
          ]);
          await recordSafeAudit({
            actorId,
            actorRole,
            action: 'admin.user.read',
            resourceType: 'user',
            resourceId: targetUserId,
            outcome: 'success',
          });
          ctx.sendJson(200, {
            success: true,
            data: {
              ...userRes.data,
              stats: {
                journeyCount: Number(journeysRes?.meta?.total ?? 0),
                alertCount: Number(alertsRes?.meta?.total ?? 0),
                contactCount: Array.isArray(contactsRes?.data) ? contactsRes.data.length : 0,
                zoneReportCount: Number(zonesRes?.meta?.total ?? 0),
                evidenceCount: Number(evidenceRes?.meta?.total ?? 0),
              },
            },
          });
          return true;
        }
        if (ctx.method === 'PUT') {
          await requirePermission('users:update', 'admin.user.update', 'user', targetUserId);
          const body = parseWithSchema(adminUpdateUserBodySchema, await ctx.readJson(), 'admin user update');
          const res = await upstreams.call('identity', {
            method: 'PUT',
            path: `/internal/v1/admin/users/${encodeURIComponent(targetUserId)}`,
            body,
            actorId,
            traceparent: ctx.traceparent,
          });
          await recordSafeAudit({
            actorId,
            actorRole,
            action: 'admin.user.update',
            resourceType: 'user',
            resourceId: targetUserId,
            outcome: 'success',
            metadata: { updatedFields: Object.keys(body).join(',') },
          });
          ctx.sendJson(200, { success: true, data: res.data });
          return true;
        }
        if (ctx.method === 'DELETE') {
          await requirePermission('users:delete', 'admin.user.delete', 'user', targetUserId);
          await upstreams.call('identity', {
            method: 'DELETE',
            path: `/internal/v1/admin/users/${encodeURIComponent(targetUserId)}`,
            actorId,
            traceparent: ctx.traceparent,
          });
          await recordSafeAudit({
            actorId,
            actorRole,
            action: 'admin.user.delete',
            resourceType: 'user',
            resourceId: targetUserId,
            outcome: 'success',
          });
          ctx.sendJson(200, { success: true, data: { deleted: true } });
          return true;
        }
      }

      // ── Journeys ────────────────────────────────────────────────
      if (ctx.method === 'GET' && ctx.pathname === '/admin/journeys') {
        await requirePermission('journeys:read', 'admin.journeys.list', 'journey', 'collection');
        const query = parseQueryWithSchema(adminJourneysQuerySchema, ctx.query, 'admin journeys query');
        const qs = buildSearchParams({
          status: query.status,
          limit: query.limit,
          cursor: query.cursor,
          includeLocation: canReadSensitiveLocation ? 'true' : 'false',
        });
        const res = await upstreams.call<Array<Record<string, unknown>>>('journey', {
          method: 'GET',
          path: `/internal/v1/admin/journeys${qs}`,
          actorId,
          traceparent: ctx.traceparent,
        });
        const rawItems = res.data ?? [];
        const userMap = await upstreams.lookupUsersByIds(
          rawItems.map((j) => String(j.userId ?? '')),
          ctx.traceparent
        );
        const enriched = rawItems.map((j) => {
          const user = userMap.get(String(j.userId ?? ''));
          return {
            ...j,
            userName: user?.name ?? null,
            userEmail: user?.email ?? null,
          };
        });
        await recordSafeAudit({
          actorId,
          actorRole,
          action: 'admin.journeys.list',
          resourceType: 'journey',
          resourceId: 'collection',
          outcome: 'success',
          metadata: {
            status: query.status ?? null,
            includeLocation: canReadSensitiveLocation,
            count: enriched.length,
          },
        });
        ctx.sendJson(200, { success: true, data: enriched, meta: res.meta });
        return true;
      }

      const endJourneyMatch = ctx.pathname.match(/^\/admin\/journeys\/([^/]+)\/end$/);
      if (ctx.method === 'POST' && endJourneyMatch) {
        const sessionId = decodeURIComponent(endJourneyMatch[1]!);
        await requirePermission('journeys:end', 'admin.journey.end', 'journey', sessionId);
        const res = await upstreams.call('journey', {
          method: 'POST',
          path: `/internal/v1/admin/journeys/${encodeURIComponent(sessionId)}/end`,
          actorId,
          traceparent: ctx.traceparent,
        });
        await recordSafeAudit({
          actorId,
          actorRole,
          action: 'admin.journey.end',
          resourceType: 'journey',
          resourceId: sessionId,
          outcome: 'success',
        });
        ctx.sendJson(200, { success: true, data: res.data });
        return true;
      }

      // ── Alerts ──────────────────────────────────────────────────
      if (ctx.method === 'GET' && ctx.pathname === '/admin/alerts') {
        await requirePermission('alerts:read', 'admin.alerts.list', 'alert', 'collection');
        const query = parseQueryWithSchema(adminAlertsQuerySchema, ctx.query, 'admin alerts query');
        const qs = buildSearchParams({
          status: query.status,
          limit: query.limit,
          cursor: query.cursor,
          includeLocation: canReadSensitiveLocation ? 'true' : 'false',
        });
        const res = await upstreams.call<Array<Record<string, unknown>>>('alerting', {
          method: 'GET',
          path: `/internal/v1/admin/alerts${qs}`,
          actorId,
          traceparent: ctx.traceparent,
        });
        const rawItems = res.data ?? [];
        const userMap = await upstreams.lookupUsersByIds(
          rawItems.map((a) => String(a.userId ?? '')),
          ctx.traceparent
        );
        const enriched = rawItems.map((a) => {
          const user = userMap.get(String(a.userId ?? ''));
          return {
            ...a,
            userName: user?.name ?? a.userName ?? null,
            userEmail: user?.email ?? null,
          };
        });
        await recordSafeAudit({
          actorId,
          actorRole,
          action: 'admin.alerts.list',
          resourceType: 'alert',
          resourceId: 'collection',
          outcome: 'success',
          metadata: {
            status: query.status ?? null,
            includeLocation: canReadSensitiveLocation,
            count: enriched.length,
          },
        });
        ctx.sendJson(200, { success: true, data: enriched, meta: res.meta });
        return true;
      }

      const resolveAlertMatch = ctx.pathname.match(/^\/admin\/alerts\/([^/]+)\/resolve$/);
      if (ctx.method === 'PUT' && resolveAlertMatch) {
        const alertId = decodeURIComponent(resolveAlertMatch[1]!);
        await requirePermission('alerts:resolve', 'admin.alert.resolve', 'alert', alertId);
        const body = parseWithSchema(
          adminResolveAlertBodySchema,
          await ctx.readJson().catch(() => ({})),
          'admin resolve alert'
        );
        const res = await upstreams.call('alerting', {
          method: 'PUT',
          path: `/internal/v1/admin/alerts/${encodeURIComponent(alertId)}/resolve`,
          body,
          actorId,
          traceparent: ctx.traceparent,
        });
        await recordSafeAudit({
          actorId,
          actorRole,
          action: 'admin.alert.resolve',
          resourceType: 'alert',
          resourceId: alertId,
          outcome: 'success',
          metadata: { note: body.note ?? null },
        });
        ctx.sendJson(200, { success: true, data: res.data });
        return true;
      }

      // ── Zones ───────────────────────────────────────────────────
      if (ctx.method === 'GET' && ctx.pathname === '/admin/zones') {
        await requirePermission('zones:read', 'admin.zones.list', 'unsafe_zone', 'collection');
        const query = parseQueryWithSchema(adminZonesQuerySchema, ctx.query, 'admin zones query');
        const qs = buildSearchParams({
          status: query.status,
          limit: query.limit,
          cursor: query.cursor,
        });
        const res = await upstreams.call('community', {
          method: 'GET',
          path: `/internal/v1/admin/zones${qs}`,
          actorId,
          traceparent: ctx.traceparent,
        });
        await recordSafeAudit({
          actorId,
          actorRole,
          action: 'admin.zones.list',
          resourceType: 'unsafe_zone',
          resourceId: 'collection',
          outcome: 'success',
          metadata: { status: query.status ?? null },
        });
        ctx.sendJson(200, { success: true, data: res.data ?? [], meta: res.meta });
        return true;
      }

      const verifyZoneMatch = ctx.pathname.match(/^\/admin\/zones\/([^/]+)\/verify$/);
      if (ctx.method === 'PUT' && verifyZoneMatch) {
        const zoneId = decodeURIComponent(verifyZoneMatch[1]!);
        await requirePermission('zones:verify', 'admin.zone.verify', 'unsafe_zone', zoneId);
        const body = parseWithSchema(adminVerifyZoneBodySchema, await ctx.readJson(), 'admin verify zone');
        const res = await upstreams.call('community', {
          method: 'PUT',
          path: `/internal/v1/admin/zones/${encodeURIComponent(zoneId)}/verify`,
          body,
          actorId,
          traceparent: ctx.traceparent,
        });
        await recordSafeAudit({
          actorId,
          actorRole,
          action: `admin.zone.${body.status}`,
          resourceType: 'unsafe_zone',
          resourceId: zoneId,
          outcome: 'success',
          metadata: { status: body.status },
        });
        ctx.sendJson(200, { success: true, data: res.data });
        return true;
      }

      const deleteZoneMatch = ctx.pathname.match(/^\/admin\/zones\/([^/]+)$/);
      if (ctx.method === 'DELETE' && deleteZoneMatch) {
        const zoneId = decodeURIComponent(deleteZoneMatch[1]!);
        await requirePermission('zones:delete', 'admin.zone.delete', 'unsafe_zone', zoneId);
        await upstreams.call('community', {
          method: 'DELETE',
          path: `/internal/v1/admin/zones/${encodeURIComponent(zoneId)}`,
          actorId,
          traceparent: ctx.traceparent,
        });
        await recordSafeAudit({
          actorId,
          actorRole,
          action: 'admin.zone.delete',
          resourceType: 'unsafe_zone',
          resourceId: zoneId,
          outcome: 'success',
        });
        ctx.sendJson(200, { success: true, data: { deleted: true } });
        return true;
      }

      // ── Escalations ─────────────────────────────────────────────
      if (ctx.method === 'GET' && ctx.pathname === '/admin/escalations/active') {
        await requirePermission('escalations:read', 'admin.escalations.list', 'escalation', 'active');
        const query = parseQueryWithSchema(adminEscalationsQuerySchema, ctx.query, 'admin escalations query');
        const qs = buildSearchParams({
          limit: query.limit,
          cursor: query.cursor,
          includeLocation: canReadSensitiveLocation ? 'true' : 'false',
        });
        const res = await upstreams.call<Array<Record<string, unknown>>>('alerting', {
          method: 'GET',
          path: `/internal/v1/admin/escalations/active${qs}`,
          actorId,
          traceparent: ctx.traceparent,
        });
        const rawItems = res.data ?? [];
        const userMap = await upstreams.lookupUsersByIds(
          rawItems.map((e) => String(e.userId ?? '')),
          ctx.traceparent
        );
        const enriched = rawItems.map((e) => {
          const user = userMap.get(String(e.userId ?? ''));
          return {
            ...e,
            userName: user?.name ?? e.userName ?? null,
            userEmail: user?.email ?? null,
          };
        });
        await recordSafeAudit({
          actorId,
          actorRole,
          action: 'admin.escalations.list',
          resourceType: 'escalation',
          resourceId: 'active',
          outcome: 'success',
          metadata: { includeLocation: canReadSensitiveLocation, count: enriched.length },
        });
        ctx.sendJson(200, { success: true, data: enriched, meta: res.meta });
        return true;
      }

      const escalateMatch = ctx.pathname.match(/^\/admin\/escalations\/([^/]+)\/escalate$/);
      if (ctx.method === 'POST' && escalateMatch) {
        const alertId = decodeURIComponent(escalateMatch[1]!);
        await requirePermission('escalations:escalate', 'admin.escalation.escalate', 'escalation', alertId);
        const res = await upstreams.call('alerting', {
          method: 'POST',
          path: `/internal/v1/admin/escalations/${encodeURIComponent(alertId)}/escalate`,
          actorId,
          traceparent: ctx.traceparent,
        });
        await recordSafeAudit({
          actorId,
          actorRole,
          action: 'admin.escalation.escalate',
          resourceType: 'escalation',
          resourceId: alertId,
          outcome: 'success',
        });
        ctx.sendJson(200, { success: true, data: res.data });
        return true;
      }

      const resolveEscalationMatch = ctx.pathname.match(/^\/admin\/escalations\/([^/]+)\/resolve$/);
      if (ctx.method === 'POST' && resolveEscalationMatch) {
        const alertId = decodeURIComponent(resolveEscalationMatch[1]!);
        await requirePermission('escalations:resolve', 'admin.escalation.resolve', 'escalation', alertId);
        const body = parseWithSchema(
          adminResolveAlertBodySchema,
          await ctx.readJson().catch(() => ({})),
          'admin resolve escalation'
        );
        const res = await upstreams.call('alerting', {
          method: 'POST',
          path: `/internal/v1/admin/escalations/${encodeURIComponent(alertId)}/resolve`,
          body,
          actorId,
          traceparent: ctx.traceparent,
        });
        await recordSafeAudit({
          actorId,
          actorRole,
          action: 'admin.escalation.resolve',
          resourceType: 'escalation',
          resourceId: alertId,
          outcome: 'success',
          metadata: { note: body.note ?? null },
        });
        ctx.sendJson(200, { success: true, data: res.data });
        return true;
      }

      // ── UI Metadata (built from shared CHECK constants) ─────────
      if (ctx.method === 'GET' && ctx.pathname === '/admin/ui/metadata') {
        await requirePermission('dashboard:read', 'admin.ui_metadata.read', 'ui_metadata', 'all');
        await recordSafeAudit({
          actorId,
          actorRole,
          action: 'admin.ui_metadata.read',
          resourceType: 'ui_metadata',
          resourceId: 'all',
          outcome: 'success',
        });
        ctx.sendJson(200, { success: true, data: useCases.getUiMetadata() });
        return true;
      }

      // Helper: validate that every supplied admin ID is an existing, active admin account
      const validateActiveAdmins = async (ids: readonly string[], fieldLabel: string) => {
        const unique = [...new Set(ids.filter(Boolean))];
        if (unique.length === 0) return;
        if (!upstreams.hasService('identity')) {
          throw new ValidationError(`Cannot validate ${fieldLabel}: identity-service is unavailable.`);
        }
        const userMap = await upstreams.lookupUsersByIds(unique, ctx.traceparent);
        for (const id of unique) {
          const account = userMap.get(id);
          if (!account || account.isSuspended || !isAdminRole(account.role)) {
            throw new ValidationError(
              `Invalid ${fieldLabel}: "${id}" is not an active administrator account.`
            );
          }
        }
      };

      const validateExistingUser = async (userId: string) => {
        if (!upstreams.hasService('identity')) {
          throw new ValidationError('Cannot validate userId: identity-service is unavailable.');
        }
        try {
          await upstreams.call('identity', {
            method: 'GET',
            path: `/internal/v1/admin/users/${encodeURIComponent(userId)}`,
            actorId,
            traceparent: ctx.traceparent,
          });
        } catch (err) {
          if ((err as { statusCode?: number }).statusCode === 404) {
            throw new ValidationError(`Referenced user "${userId}" does not exist.`);
          }
          throw err;
        }
      };

      const validateLinkedAlert = async (alertId: string) => {
        if (!upstreams.hasService('alerting')) {
          throw new ValidationError('Cannot validate linkedAlertId: alerting-service is unavailable.');
        }
        try {
          await upstreams.call('alerting', {
            method: 'GET',
            path: `/internal/v1/admin/alerts/${encodeURIComponent(alertId)}?includeLocation=false`,
            actorId,
            traceparent: ctx.traceparent,
          });
        } catch (err) {
          if ((err as { statusCode?: number }).statusCode === 404) {
            throw new ValidationError(`Linked alert "${alertId}" does not exist.`);
          }
          throw err;
        }
      };

      const validateLinkedSession = async (sessionId: string) => {
        if (!upstreams.hasService('journey')) {
          throw new ValidationError('Cannot validate linkedSessionId: journey-service is unavailable.');
        }
        try {
          await upstreams.call('journey', {
            method: 'GET',
            path: `/internal/v1/admin/journeys/${encodeURIComponent(sessionId)}?includeLocation=false`,
            actorId,
            traceparent: ctx.traceparent,
          });
        } catch (err) {
          if ((err as { statusCode?: number }).statusCode === 404) {
            throw new ValidationError(`Linked session "${sessionId}" does not exist.`);
          }
          throw err;
        }
      };

      const enrichIncident = async (
        incident: Awaited<ReturnType<typeof useCases.createIncident>>['incident'],
        events: Awaited<ReturnType<typeof useCases.createIncident>>['events'],
        userMap: Map<string, { id: string; name: string; email: string; role: string; isSuspended: boolean }>
      ) => {
        let linkedAlertStatus: 'none' | 'available' | 'unavailable' = 'none';
        let linkedSessionStatus: 'none' | 'available' | 'unavailable' = 'none';
        let lastLat: string | null = null;
        let lastLng: string | null = null;

        if (incident.linkedAlertId) {
          if (!upstreams.hasService('alerting')) {
            linkedAlertStatus = 'unavailable';
          } else {
            try {
              const alertRes = await upstreams.call<{ lastLat?: string | null; lastLng?: string | null }>(
                'alerting',
                {
                  method: 'GET',
                  path: `/internal/v1/admin/alerts/${encodeURIComponent(incident.linkedAlertId)}?includeLocation=${canReadSensitiveLocation ? 'true' : 'false'}`,
                  actorId,
                  traceparent: ctx.traceparent,
                }
              );
              linkedAlertStatus = 'available';
              if (canReadSensitiveLocation && alertRes.data?.lastLat != null && alertRes.data?.lastLng != null) {
                lastLat = String(alertRes.data.lastLat);
                lastLng = String(alertRes.data.lastLng);
              }
            } catch {
              linkedAlertStatus = 'unavailable';
            }
          }
        }

        if (incident.linkedSessionId) {
          if (!upstreams.hasService('journey')) {
            linkedSessionStatus = 'unavailable';
          } else {
            try {
              const sessionRes = await upstreams.call<{ lastLat?: string | null; lastLng?: string | null }>(
                'journey',
                {
                  method: 'GET',
                  path: `/internal/v1/admin/journeys/${encodeURIComponent(incident.linkedSessionId)}?includeLocation=${canReadSensitiveLocation ? 'true' : 'false'}`,
                  actorId,
                  traceparent: ctx.traceparent,
                }
              );
              linkedSessionStatus = 'available';
              if (
                canReadSensitiveLocation &&
                lastLat === null &&
                sessionRes.data?.lastLat != null &&
                sessionRes.data?.lastLng != null
              ) {
                lastLat = String(sessionRes.data.lastLat);
                lastLng = String(sessionRes.data.lastLng);
              }
            } catch {
              linkedSessionStatus = 'unavailable';
            }
          }
        }

        const hasLink = Boolean(incident.linkedAlertId || incident.linkedSessionId);
        return {
          ...incident,
          responderDetails: incident.responders.map((id) => ({
            id,
            name: userMap.get(id)?.name ?? id,
          })),
          events: events.map((ev) => ({
            ...ev,
            actorName: userMap.get(ev.actorId)?.name ?? ev.actorId,
          })),
          linkedAlertStatus,
          linkedSessionStatus,
          lastLat: canReadSensitiveLocation ? lastLat : null,
          lastLng: canReadSensitiveLocation ? lastLng : null,
          locationRedacted: hasLink ? !canReadSensitiveLocation : false,
        };
      };

      // ── Incidents (no hard-delete; moderators denied; auditors read-only) ──
      if (ctx.method === 'GET' && ctx.pathname === '/admin/incidents') {
        await requirePermission('incidents:read', 'admin.incidents.list', 'incident', 'collection');
        const query = parseQueryWithSchema(adminIncidentsQuerySchema, ctx.query, 'admin incidents query');
        const page = await useCases.listIncidents({
          status: query.status,
          severity: query.severity,
          responder: query.responder,
          limit: query.limit,
          cursor: query.cursor,
        });
        const adminIdsToLookup = new Set<string>();
        for (const item of page.items) {
          for (const rid of item.responders) adminIdsToLookup.add(rid);
          for (const ev of item.events) adminIdsToLookup.add(ev.actorId);
        }
        const userMap = await upstreams.lookupUsersByIds([...adminIdsToLookup], ctx.traceparent);
        const enriched = await Promise.all(
          page.items.map((item) => {
            const { events, ...incident } = item;
            return enrichIncident(incident, events, userMap);
          })
        );
        await recordSafeAudit({
          actorId,
          actorRole,
          action: 'admin.incidents.list',
          resourceType: 'incident',
          resourceId: 'collection',
          outcome: 'success',
          metadata: {
            count: enriched.length,
            status: query.status ?? null,
            severity: query.severity ?? null,
            responder: query.responder ?? null,
            includeLocation: canReadSensitiveLocation,
          },
        });
        ctx.sendJson(200, { success: true, data: enriched, meta: page.meta });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/admin/incidents') {
        await requirePermission('incidents:write', 'admin.incident.create', 'incident', 'new');
        const body = parseWithSchema(
          adminCreateIncidentBodySchema,
          await ctx.readJson(),
          'admin create incident'
        );
        if (body.responders && body.responders.length > 0) {
          await validateActiveAdmins(body.responders, 'responders');
        }
        if (body.userId) {
          await validateExistingUser(body.userId);
        }
        if (body.linkedAlertId) {
          await validateLinkedAlert(body.linkedAlertId);
        }
        if (body.linkedSessionId) {
          await validateLinkedSession(body.linkedSessionId);
        }
        const created = await useCases.createIncident(body, { id: actorId, role: actorRole });
        const idsToLookup = new Set<string>([...created.incident.responders, actorId]);
        const userMap = await upstreams.lookupUsersByIds([...idsToLookup], ctx.traceparent);
        const data = await enrichIncident(created.incident, created.events, userMap);

        // Audit logs record IDs and field names only — never description, title, RCA, postmortem, or event text.
        await recordSafeAudit({
          actorId,
          actorRole,
          action: 'admin.incident.create',
          resourceType: 'incident',
          resourceId: created.incident.id,
          outcome: 'success',
          metadata: {
            fields: Object.keys(body).sort().join(','),
            severity: created.incident.severity,
            status: created.incident.status,
            linkedAlertId: created.incident.linkedAlertId,
            linkedSessionId: created.incident.linkedSessionId,
          },
        });
        ctx.sendJson(201, { success: true, data });
        return true;
      }

      const incidentMatch = ctx.pathname.match(/^\/admin\/incidents\/([^/]+)$/);
      if (ctx.method === 'PATCH' && incidentMatch) {
        const incidentId = decodeURIComponent(incidentMatch[1]!);
        await requirePermission('incidents:write', 'admin.incident.update', 'incident', incidentId);
        const body = parseWithSchema(
          adminPatchIncidentBodySchema,
          await ctx.readJson(),
          'admin update incident'
        );
        if (body.responders !== undefined && body.responders.length > 0) {
          await validateActiveAdmins(body.responders, 'responders');
        }
        const updated = await useCases.patchIncident(incidentId, body, {
          id: actorId,
          role: actorRole,
        });
        const idsToLookup = new Set<string>(updated.incident.responders);
        for (const ev of updated.events) idsToLookup.add(ev.actorId);
        const userMap = await upstreams.lookupUsersByIds([...idsToLookup], ctx.traceparent);
        const data = await enrichIncident(updated.incident, updated.events, userMap);

        // Audit logs record IDs and changed field names only — never notes/text.
        await recordSafeAudit({
          actorId,
          actorRole,
          action: 'admin.incident.update',
          resourceType: 'incident',
          resourceId: incidentId,
          outcome: 'success',
          metadata: {
            changedFields: updated.changedFields.sort().join(','),
            version: updated.incident.version,
          },
        });
        ctx.sendJson(200, { success: true, data });
        return true;
      }

      // ── Support Tickets (no hard-delete; moderators denied; auditors read-only) ──
      if (ctx.method === 'GET' && ctx.pathname === '/admin/support/tickets') {
        await requirePermission(
          'support_tickets:read',
          'admin.support_tickets.list',
          'support_ticket',
          'collection'
        );
        const query = parseQueryWithSchema(
          adminSupportTicketsQuerySchema,
          ctx.query,
          'admin support tickets query'
        );
        const page = await useCases.listSupportTickets({
          status: query.status,
          priority: query.priority,
          assignedTo: query.assignedTo,
          limit: query.limit,
          cursor: query.cursor,
        });
        const lookupIds = new Set<string>();
        for (const t of page.items) {
          if (t.userId) lookupIds.add(t.userId);
          if (t.assignedTo) lookupIds.add(t.assignedTo);
        }
        const userMap = await upstreams.lookupUsersByIds([...lookupIds], ctx.traceparent);
        const data = page.items.map((t) => {
          const citizen = t.userId ? userMap.get(t.userId) : undefined;
          const assignee = t.assignedTo ? userMap.get(t.assignedTo) : undefined;
          return {
            ...t,
            // Ticket user enrichment returns ONLY name and account status.
            user: t.userId
              ? citizen
                ? {
                    id: citizen.id,
                    name: citizen.name,
                    accountStatus: citizen.isSuspended ? 'suspended' : 'active',
                  }
                : null
              : null,
            userLinkStatus: t.userId ? (citizen ? 'available' : 'unavailable') : 'none',
            assignee: t.assignedTo
              ? { id: t.assignedTo, name: assignee?.name ?? t.assignedTo }
              : null,
          };
        });
        await recordSafeAudit({
          actorId,
          actorRole,
          action: 'admin.support_tickets.list',
          resourceType: 'support_ticket',
          resourceId: 'collection',
          outcome: 'success',
          metadata: {
            count: data.length,
            status: query.status ?? null,
            priority: query.priority ?? null,
            assignedTo: query.assignedTo ?? null,
          },
        });
        ctx.sendJson(200, { success: true, data, meta: page.meta });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/admin/support/tickets') {
        await requirePermission(
          'support_tickets:write',
          'admin.support_ticket.create',
          'support_ticket',
          'new'
        );
        const body = parseWithSchema(
          adminCreateSupportTicketBodySchema,
          await ctx.readJson(),
          'admin create support ticket'
        );
        if (body.assignedTo) {
          await validateActiveAdmins([body.assignedTo], 'assignedTo');
        }
        if (body.userId) {
          await validateExistingUser(body.userId);
        }
        const created = await useCases.createSupportTicket(body, actorId);
        const lookupIds = [created.userId, created.assignedTo].filter(Boolean) as string[];
        const userMap = await upstreams.lookupUsersByIds(lookupIds, ctx.traceparent);
        const citizen = created.userId ? userMap.get(created.userId) : undefined;
        const assignee = created.assignedTo ? userMap.get(created.assignedTo) : undefined;

        await recordSafeAudit({
          actorId,
          actorRole,
          action: 'admin.support_ticket.create',
          resourceType: 'support_ticket',
          resourceId: created.id,
          outcome: 'success',
          metadata: {
            fields: Object.keys(body).sort().join(','),
            priority: created.priority,
            status: created.status,
          },
        });
        ctx.sendJson(201, {
          success: true,
          data: {
            ...created,
            user: created.userId
              ? citizen
                ? {
                    id: citizen.id,
                    name: citizen.name,
                    accountStatus: citizen.isSuspended ? 'suspended' : 'active',
                  }
                : null
              : null,
            userLinkStatus: created.userId ? (citizen ? 'available' : 'unavailable') : 'none',
            assignee: created.assignedTo
              ? { id: created.assignedTo, name: assignee?.name ?? created.assignedTo }
              : null,
          },
        });
        return true;
      }

      const ticketMatch = ctx.pathname.match(/^\/admin\/support\/tickets\/([^/]+)$/);
      if (ctx.method === 'PATCH' && ticketMatch) {
        const ticketId = decodeURIComponent(ticketMatch[1]!);
        await requirePermission(
          'support_tickets:write',
          'admin.support_ticket.update',
          'support_ticket',
          ticketId
        );
        const body = parseWithSchema(
          adminPatchSupportTicketBodySchema,
          await ctx.readJson(),
          'admin update support ticket'
        );
        if (body.assignedTo) {
          await validateActiveAdmins([body.assignedTo], 'assignedTo');
        }
        const result = await useCases.patchSupportTicket(ticketId, body);
        const lookupIds = [result.ticket.userId, result.ticket.assignedTo].filter(
          Boolean
        ) as string[];
        const userMap = await upstreams.lookupUsersByIds(lookupIds, ctx.traceparent);
        const citizen = result.ticket.userId ? userMap.get(result.ticket.userId) : undefined;
        const assignee = result.ticket.assignedTo ? userMap.get(result.ticket.assignedTo) : undefined;

        await recordSafeAudit({
          actorId,
          actorRole,
          action: result.slaRecalculated
            ? 'admin.support_ticket.priority_sla_recalculated'
            : 'admin.support_ticket.update',
          resourceType: 'support_ticket',
          resourceId: ticketId,
          outcome: 'success',
          metadata: {
            changedFields: result.changedFields.sort().join(','),
            version: result.ticket.version,
            slaRecalculated: result.slaRecalculated,
          },
        });
        ctx.sendJson(200, {
          success: true,
          data: {
            ...result.ticket,
            user: result.ticket.userId
              ? citizen
                ? {
                    id: citizen.id,
                    name: citizen.name,
                    accountStatus: citizen.isSuspended ? 'suspended' : 'active',
                  }
                : null
              : null,
            userLinkStatus: result.ticket.userId
              ? citizen
                ? 'available'
                : 'unavailable'
              : 'none',
            assignee: result.ticket.assignedTo
              ? { id: result.ticket.assignedTo, name: assignee?.name ?? result.ticket.assignedTo }
              : null,
          },
        });
        return true;
      }

      // ── Governance Grants (role-only, step-up MFA, dual approval for safety_operator, no hard-delete) ──
      const verifyStepUpMfa = async (
        totpCode: string | undefined,
        recoveryCode: string | undefined,
        action: string,
        resourceId: string
      ) => {
        if (!upstreams.hasService('identity')) {
          await recordSafeAudit({
            actorId,
            actorRole,
            action,
            resourceType: 'access_grant',
            resourceId,
            outcome: 'denied',
            metadata: { reason: 'identity_unavailable', ip: clientIp },
          });
          throw new ValidationError('Cannot verify step-up MFA: identity-service is unavailable.');
        }
        try {
          await upstreams.call('identity', {
            method: 'POST',
            path: '/internal/v1/admin/mfa/verify',
            body: { userId: actorId, totpCode, recoveryCode },
            actorId,
            clientIp,
            traceparent: ctx.traceparent,
          });
        } catch (err) {
          await recordSafeAudit({
            actorId,
            actorRole,
            action,
            resourceType: 'access_grant',
            resourceId,
            outcome: 'denied',
            metadata: { reason: 'step_up_mfa_failed', ip: clientIp },
          });
          throw err;
        }
      };

      const fetchActiveSuperAdmins = async () => {
        if (!upstreams.hasService('identity')) {
          throw new ConflictError(
            'Cannot verify eligible super_admin approvers: identity-service is unavailable.'
          );
        }
        const res = await upstreams.call<
          Array<{ id: string; email: string; name: string; role: string }>
        >('identity', {
          method: 'GET',
          path: '/internal/v1/admin/super-admins',
          actorId,
          traceparent: ctx.traceparent,
        });
        return res.data ?? [];
      };

      const notifySuperAdmins = async (
        eventKey: string,
        subject: string,
        textBody: string
      ): Promise<{ status: string; recipientCount: number }> => {
        if (!upstreams.hasService('alerting') || !upstreams.hasService('identity')) {
          return { status: 'unavailable', recipientCount: 0 };
        }
        try {
          const superAdmins = await fetchActiveSuperAdmins();
          const recipients = superAdmins
            .filter((admin) => Boolean(admin.email))
            .map((admin) => ({ email: admin.email, name: admin.name }));
          if (recipients.length === 0) {
            return { status: 'not_configured', recipientCount: 0 };
          }
          const res = await upstreams.call<{
            status?: string;
            sent?: number;
            failed?: number;
          }>('alerting', {
            method: 'POST',
            path: '/internal/v1/notifications/admin-alert',
            body: { recipients, subject, textBody, eventKey },
            actorId,
            traceparent: ctx.traceparent,
          });
          return {
            status: res.data?.status ?? 'unavailable',
            recipientCount: recipients.length,
          };
        } catch (err) {
          console.error(
            `[operations-service] Non-blocking super_admin notification failed (${eventKey}).`,
            err instanceof Error ? err.message : String(err)
          );
          return { status: 'failed', recipientCount: 0 };
        }
      };

      const enrichAccessGrant = (
        grant: {
          readonly id: string;
          readonly requesterId: string;
          readonly targetAdminId: string;
          readonly targetRole: string;
          readonly durationHours: number;
          readonly reason: string;
          readonly status: string;
          readonly requestedAt: string;
          readonly expiresAt: string;
          readonly approvedBy: string | null;
          readonly approvedAt: string | null;
          readonly secondApprovedBy: string | null;
          readonly secondApprovedAt: string | null;
          readonly rejectedBy: string | null;
          readonly rejectedAt: string | null;
          readonly revokedBy: string | null;
          readonly revokedAt: string | null;
          readonly decisionNote: string | null;
          readonly version: number;
          readonly updatedAt: string;
          readonly requiredApprovals?: number;
        },
        events: ReadonlyArray<{
          readonly id: string;
          readonly grantId: string;
          readonly event: string;
          readonly actorId: string;
          readonly actorRole: string;
          readonly recordedAt: string;
        }>,
        userMap: Map<string, { id: string; name: string; email: string; role: string; isSuspended: boolean }>
      ) => {
        const person = (id: string | null) =>
          id
            ? {
                id,
                name: userMap.get(id)?.name ?? id,
                email: userMap.get(id)?.email ?? '',
              }
            : null;
        return {
          ...grant,
          role: {
            id: grant.targetRole,
            name:
              ADMIN_ROLE_DISPLAY_NAMES[grant.targetRole as AdminRole] ?? grant.targetRole,
          },
          requiredApprovals:
            grant.requiredApprovals ??
            (isGrantableRole(grant.targetRole) ? requiredApproverCount(grant.targetRole) : 1),
          requester: person(grant.requesterId),
          targetAdmin: person(grant.targetAdminId),
          approver: person(grant.approvedBy),
          secondApprover: person(grant.secondApprovedBy),
          rejector: person(grant.rejectedBy),
          revoker: person(grant.revokedBy),
          events: events.map((ev) => ({
            ...ev,
            actorName: userMap.get(ev.actorId)?.name ?? ev.actorId,
          })),
        };
      };

      if (ctx.method === 'GET' && ctx.pathname === '/admin/governance/grants') {
        await requirePermission(
          'governance:read',
          'admin.governance_grants.list',
          'access_grant',
          'collection'
        );
        const query = parseQueryWithSchema(
          adminGovernanceGrantsQuerySchema,
          ctx.query,
          'admin governance grants query'
        );
        const canViewAll = actorRole === 'super_admin' || actorRole === 'auditor';
        const page = await useCases.listAccessGrants({
          status: query.status,
          targetRole: query.targetRole,
          requesterId: query.requesterId,
          targetAdminId: query.targetAdminId,
          visibleToAdminId: canViewAll ? undefined : actorId,
          limit: query.limit,
          cursor: query.cursor,
        });
        const lookupIds = new Set<string>();
        for (const g of page.items) {
          lookupIds.add(g.requesterId);
          lookupIds.add(g.targetAdminId);
          if (g.approvedBy) lookupIds.add(g.approvedBy);
          if (g.secondApprovedBy) lookupIds.add(g.secondApprovedBy);
          if (g.rejectedBy) lookupIds.add(g.rejectedBy);
          if (g.revokedBy) lookupIds.add(g.revokedBy);
          for (const ev of g.events) lookupIds.add(ev.actorId);
        }
        const userMap = await upstreams.lookupUsersByIds([...lookupIds], ctx.traceparent);
        const data = page.items.map((item) => {
          const { events, ...grant } = item;
          return enrichAccessGrant(grant, events, userMap);
        });
        await recordSafeAudit({
          actorId,
          actorRole,
          action: 'admin.governance_grants.list',
          resourceType: 'access_grant',
          resourceId: 'collection',
          outcome: 'success',
          metadata: {
            count: data.length,
            scopedToSelf: !canViewAll,
            status: query.status ?? null,
            targetRole: query.targetRole ?? null,
          },
        });
        ctx.sendJson(200, { success: true, data, meta: page.meta });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/admin/governance/grants') {
        await requirePermission(
          'governance:request',
          'admin.governance_grant.create',
          'access_grant',
          'new'
        );
        const body = parseWithSchema(
          adminCreateGovernanceGrantBodySchema,
          await ctx.readJson(),
          'admin create governance grant'
        );
        const targetAdminId = body.targetAdminId ?? actorId;

        // Q1: Only super_admin may request a grant for another administrator.
        if (targetAdminId !== actorId && actorRole !== 'super_admin') {
          await recordSafeAudit({
            actorId,
            actorRole,
            action: 'admin.governance_grant.create',
            resourceType: 'access_grant',
            resourceId: targetAdminId,
            outcome: 'denied',
            metadata: { reason: 'cannot_request_for_other_admin', ip: clientIp },
          });
          throw new ForbiddenError(
            'Only super_admin may request an access grant for another administrator.'
          );
        }

        // Change 9: Persistent per-admin rate limit (5 requests/hour).
        const recentCount = await useCases.countRecentGrantRequests(actorId);
        if (recentCount >= 5) {
          await recordSafeAudit({
            actorId,
            actorRole,
            action: 'admin.governance_grant.create',
            resourceType: 'access_grant',
            resourceId: targetAdminId,
            outcome: 'denied',
            metadata: { reason: 'rate_limited', recentCount, ip: clientIp },
          });
          throw new RateLimitError(
            'Rate limit exceeded: maximum 5 access grant requests per hour.',
            3600
          );
        }

        // Change 5: Fresh inline step-up MFA required on every grant request.
        await verifyStepUpMfa(
          body.totpCode,
          body.recoveryCode,
          'admin.governance_grant.create',
          targetAdminId
        );

        // Change 4: Target must be an existing, active, non-super_admin admin account.
        if (!upstreams.hasService('identity')) {
          throw new ValidationError('Cannot validate target admin: identity-service is unavailable.');
        }
        const targetLookup = await upstreams.lookupUsersByIds([targetAdminId], ctx.traceparent);
        const targetAccount = targetLookup.get(targetAdminId);
        if (!targetAccount || targetAccount.isSuspended || !isAdminRole(targetAccount.role)) {
          throw new ValidationError(
            `Invalid targetAdminId: "${targetAdminId}" is not an active administrator account.`
          );
        }
        if (normalizeAdminRole(targetAccount.role) === 'super_admin') {
          throw new ValidationError(
            'Governance grants cannot target an existing super_admin account.'
          );
        }

        // Q3: Verify enough distinct eligible super_admin approvers exist (excluding requester & target).
        const superAdmins = await fetchActiveSuperAdmins();
        const eligibleApprovers = superAdmins.filter(
          (sa) => sa.id !== actorId && sa.id !== targetAdminId
        );
        const neededApprovers = requiredApproverCount(body.targetRole);
        if (eligibleApprovers.length < neededApprovers) {
          await recordSafeAudit({
            actorId,
            actorRole,
            action: 'admin.governance_grant.create',
            resourceType: 'access_grant',
            resourceId: targetAdminId,
            outcome: 'denied',
            metadata: {
              reason: 'insufficient_eligible_approvers',
              neededApprovers,
              availableApprovers: eligibleApprovers.length,
            },
          });
          throw new ConflictError(
            `Not enough eligible super_admin approvers to fulfill a "${body.targetRole}" grant: requires ${neededApprovers} distinct approver(s) excluding requester and target, found ${eligibleApprovers.length}.`
          );
        }

        const created = await useCases.createAccessGrant(
          {
            targetAdminId,
            targetRole: body.targetRole,
            durationHours: body.durationHours,
            reason: body.reason,
          },
          { id: actorId, role: actorRole }
        );

        // Q6: Non-blocking isolated email notification (NEVER includes reason, decisionNote, or MFA codes).
        const notification = await notifySuperAdmins(
          `grant:${created.grant.id}:requested:v${created.grant.version}`,
          `[SafeRoam Governance] Access grant requested (${created.grant.targetRole})`,
          `An access grant (${created.grant.id}) for role "${created.grant.targetRole}" (${created.grant.durationHours}h) was requested by admin ${actorId} for target admin ${targetAdminId}. Approvals required: ${created.requiredApprovals}. Pending request expires at ${created.grant.expiresAt}. Review in the Governance Console.`
        );

        const userMap = await upstreams.lookupUsersByIds(
          [created.grant.requesterId, created.grant.targetAdminId],
          ctx.traceparent
        );
        const enriched = enrichAccessGrant(
          { ...created.grant, requiredApprovals: created.requiredApprovals },
          created.events,
          userMap
        );

        // Audit logs record IDs and field names only — NEVER reason or MFA codes.
        await recordSafeAudit({
          actorId,
          actorRole,
          action: 'admin.governance_grant.create',
          resourceType: 'access_grant',
          resourceId: created.grant.id,
          outcome: 'success',
          metadata: {
            fields: 'durationHours,reason,targetAdminId,targetRole',
            targetAdminId: created.grant.targetAdminId,
            targetRole: created.grant.targetRole,
            durationHours: created.grant.durationHours,
            requiredApprovals: created.requiredApprovals,
            notificationStatus: notification.status,
            notificationRecipients: notification.recipientCount,
          },
        });
        ctx.sendJson(201, {
          success: true,
          data: {
            ...enriched,
            notificationStatus: notification.status,
          },
        });
        return true;
      }

      const grantMatch = ctx.pathname.match(/^\/admin\/governance\/grants\/([^/]+)$/);
      if (ctx.method === 'PATCH' && grantMatch) {
        const grantId = decodeURIComponent(grantMatch[1]!);
        const body = parseWithSchema(
          adminPatchGovernanceGrantBodySchema,
          await ctx.readJson(),
          'admin update governance grant'
        );

        const existing = await useCases.getAccessGrantById(grantId);
        if (!existing) {
          throw new NotFoundError('Access grant not found.');
        }

        const isPendingStatus =
          existing.status === 'pending' || existing.status === 'pending_second_approval';
        if (body.status === 'approved' || body.status === 'rejected') {
          await requirePermission(
            'governance:approve',
            `admin.governance_grant.${body.status}`,
            'access_grant',
            grantId
          );
          if (actorId === existing.requesterId || actorId === existing.targetAdminId) {
            await recordSafeAudit({
              actorId,
              actorRole,
              action: `admin.governance_grant.${body.status}`,
              resourceType: 'access_grant',
              resourceId: grantId,
              outcome: 'denied',
              metadata: { reason: 'separation_of_duties', ip: clientIp },
            });
            throw new ForbiddenError(
              'Separation of duties: the requester and target administrator cannot decide this grant.'
            );
          }
          if (
            body.status === 'approved' &&
            existing.status === 'pending_second_approval' &&
            actorId === existing.approvedBy
          ) {
            await recordSafeAudit({
              actorId,
              actorRole,
              action: 'admin.governance_grant.approved',
              resourceType: 'access_grant',
              resourceId: grantId,
              outcome: 'denied',
              metadata: { reason: 'same_approver_dual_control', ip: clientIp },
            });
            throw new ForbiddenError(
              'Separation of duties: the second approver must be a different super_admin from the first approver.'
            );
          }
        } else if (body.status === 'revoked') {
          const isRequesterWithdrawing = actorId === existing.requesterId && isPendingStatus;
          if (!isRequesterWithdrawing) {
            await requirePermission(
              'governance:revoke',
              'admin.governance_grant.revoked',
              'access_grant',
              grantId
            );
          }
        }

        // Reject expired grants before consuming a step-up MFA code.
        const currentEffectiveStatus = computeEffectiveGrantStatus(
          existing.status,
          existing.expiresAt,
          useCases.currentNowMs()
        );
        if (currentEffectiveStatus === 'expired') {
          throw new ConflictError(
            'This access grant has already expired and can no longer be updated.'
          );
        }

        // Change 5: Fresh inline step-up MFA required on every approve, reject, or revoke.
        await verifyStepUpMfa(
          body.totpCode,
          body.recoveryCode,
          `admin.governance_grant.${body.status}`,
          grantId
        );

        const updated = await useCases.patchAccessGrant(grantId, body, {
          id: actorId,
          role: actorRole,
        });

        // Q5: Immediate session revocation when an active approved grant is revoked.
        let sessionsRevoked = false;
        if (updated.wasActiveApprovedRevoked && upstreams.hasService('identity')) {
          await upstreams.call('identity', {
            method: 'POST',
            path: `/internal/v1/admin/users/${encodeURIComponent(updated.grant.targetAdminId)}/revoke-sessions`,
            actorId,
            traceparent: ctx.traceparent,
          });
          sessionsRevoked = true;
        }

        // Q6: Non-blocking isolated email notification (NEVER includes reason, decisionNote, or MFA codes).
        const notification = await notifySuperAdmins(
          `grant:${updated.grant.id}:${updated.grant.status}:v${updated.grant.version}`,
          `[SafeRoam Governance] Access grant ${updated.grant.status} (${updated.grant.targetRole})`,
          `Access grant ${updated.grant.id} for role "${updated.grant.targetRole}" targeting admin ${updated.grant.targetAdminId} transitioned from "${updated.previousStatus}" to "${updated.grant.status}" by admin ${actorId}.${sessionsRevoked ? ' Target administrator sessions were immediately revoked.' : ''}`
        );

        const lookupIds = new Set<string>([
          updated.grant.requesterId,
          updated.grant.targetAdminId,
        ]);
        if (updated.grant.approvedBy) lookupIds.add(updated.grant.approvedBy);
        if (updated.grant.secondApprovedBy) lookupIds.add(updated.grant.secondApprovedBy);
        if (updated.grant.rejectedBy) lookupIds.add(updated.grant.rejectedBy);
        if (updated.grant.revokedBy) lookupIds.add(updated.grant.revokedBy);
        for (const ev of updated.events) lookupIds.add(ev.actorId);
        const userMap = await upstreams.lookupUsersByIds([...lookupIds], ctx.traceparent);
        const enriched = enrichAccessGrant(updated.grant, updated.events, userMap);

        // Audit logs record IDs and changed field names only — NEVER reason, decisionNote, or MFA codes.
        await recordSafeAudit({
          actorId,
          actorRole,
          action: `admin.governance_grant.${updated.grant.status}`,
          resourceType: 'access_grant',
          resourceId: grantId,
          outcome: 'success',
          metadata: {
            changedFields: updated.changedFields.sort().join(','),
            previousStatus: updated.previousStatus,
            status: updated.grant.status,
            version: updated.grant.version,
            targetAdminId: updated.grant.targetAdminId,
            sessionsRevoked,
            notificationStatus: notification.status,
            notificationRecipients: notification.recipientCount,
          },
        });
        ctx.sendJson(200, {
          success: true,
          data: {
            ...enriched,
            sessionsRevoked,
            notificationStatus: notification.status,
          },
        });
        return true;
      }

      // ── Audit Logs, Feature Flags & Webhooks ────────────────────
      if (ctx.method === 'GET' && ctx.pathname === '/admin/audit-logs/verify') {
        await requirePermission('audit:read', 'admin.audit_logs.verify', 'audit_log', 'chain');
        const verification = await useCases.verifyAuditChain();
        auditChainValidGauge = verification.valid ? 1 : 0;
        auditChainHeadSeqGauge = verification.headSeq;
        ctx.sendJson(200, { success: true, data: verification });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/admin/audit-logs') {
        await requirePermission('audit:read', 'admin.audit_logs.read', 'audit_log', 'collection');
        const query = parseQueryWithSchema(auditLogsQuerySchema, ctx.query, 'audit logs query');
        const page = await useCases.listAuditLogs(query.limit, query.cursor);
        ctx.sendJson(200, { success: true, data: page.items, meta: page.meta });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/admin/feature-flags') {
        await requirePermission('flags:read', 'admin.feature_flags.read', 'feature_flag', 'collection');
        ctx.sendJson(200, { success: true, data: await useCases.listFeatureFlags() });
        return true;
      }

      const flagMatch = ctx.pathname.match(/^\/admin\/feature-flags\/([^/]+)$/);
      if (ctx.method === 'PATCH' && flagMatch) {
        const flagKey = decodeURIComponent(flagMatch[1]!);
        await requirePermission('flags:write', 'admin.feature_flag.update', 'feature_flag', flagKey);
        const body = parseWithSchema(setFeatureFlagBodySchema, await ctx.readJson(), 'feature flag update');
        const flag = await useCases.setFeatureFlag(flagKey, body.enabled, body.description);
        await recordSafeAudit({
          actorId,
          actorRole,
          action: 'admin.feature_flag.update',
          resourceType: 'feature_flag',
          resourceId: flagKey,
          outcome: 'success',
          metadata: { enabled: body.enabled },
        });
        ctx.sendJson(200, { success: true, data: flag });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/admin/webhooks') {
        await requirePermission('webhooks:read', 'admin.webhooks.read', 'webhook', 'collection');
        ctx.sendJson(200, { success: true, data: await useCases.listWebhooks() });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/admin/webhooks') {
        await requirePermission('webhooks:write', 'admin.webhook.create', 'webhook', 'new');
        const body = parseWithSchema(createWebhookBodySchema, await ctx.readJson(), 'webhook creation');
        const created = await useCases.createWebhook(body);
        await recordSafeAudit({
          actorId,
          actorRole,
          action: 'admin.webhook.create',
          resourceType: 'webhook',
          resourceId: created.id,
          outcome: 'success',
          metadata: { name: created.name, targetUrl: created.targetUrl },
        });
        ctx.sendJson(201, { success: true, data: created });
        return true;
      }

      const webhookMatch = ctx.pathname.match(/^\/admin\/webhooks\/([^/]+)$/);
      if (webhookMatch) {
        const webhookId = decodeURIComponent(webhookMatch[1]!);
        if (ctx.method === 'PATCH') {
          await requirePermission('webhooks:write', 'admin.webhook.update', 'webhook', webhookId);
          const body = parseWithSchema(toggleWebhookBodySchema, await ctx.readJson(), 'webhook update');
          const updated = await useCases.toggleWebhook(webhookId, body.enabled);
          await recordSafeAudit({
            actorId,
            actorRole,
            action: 'admin.webhook.update',
            resourceType: 'webhook',
            resourceId: webhookId,
            outcome: 'success',
            metadata: { enabled: body.enabled },
          });
          ctx.sendJson(200, { success: true, data: updated });
          return true;
        }
        if (ctx.method === 'DELETE') {
          await requirePermission('webhooks:write', 'admin.webhook.delete', 'webhook', webhookId);
          await useCases.deleteWebhook(webhookId);
          await recordSafeAudit({
            actorId,
            actorRole,
            action: 'admin.webhook.delete',
            resourceType: 'webhook',
            resourceId: webhookId,
            outcome: 'success',
          });
          ctx.sendJson(200, { success: true, data: { deleted: true } });
          return true;
        }
      }

      return false;
    }
  );

  return { ...server, useCases, upstreams };
}
