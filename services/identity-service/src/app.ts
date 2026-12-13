import crypto from 'node:crypto';
import {
  createMicroserviceServer,
  InMemoryOutbox,
  parseCookies,
  UnauthorizedError,
  type OutboxStore,
  type SqlExecutor,
} from '@saferoam/contracts';
import { IdentityApplicationService } from './application/identity.service.js';
import type { IdentityRepository } from './domain/models.js';
import { InMemoryIdentityRepository } from './infrastructure/repositories.js';

export interface IdentityAppOptions {
  readonly port?: number;
  readonly version?: string;
  readonly signingSecret?: string;
  readonly internalAuthSecret?: string;
  readonly repository?: IdentityRepository;
  readonly outbox?: OutboxStore;
  readonly db?: SqlExecutor;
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
  const signingSecret =
    options.signingSecret ?? process.env.JWT_SIGNING_SECRET ?? crypto.randomBytes(32).toString('hex');
  const repository = options.repository ?? new InMemoryIdentityRepository();
  const outbox = options.outbox ?? new InMemoryOutbox();
  const useCases = new IdentityApplicationService(repository, outbox, signingSecret);

  const server = createMicroserviceServer(
    {
      serviceName: 'identity-service',
      domain: 'core',
      port,
      version,
      internalAuthSecret: options.internalAuthSecret,
      readinessCheck: options.db ? () => options.db!.ping() : undefined,
      onShutdown: options.db ? () => options.db!.close() : undefined,
    },
    async (ctx) => {
      // ── Public Auth Endpoints ───────────────────────────────────
      if (ctx.method === 'POST' && ctx.pathname === '/auth/register') {
        const body = await ctx.readJson<{
          name?: string;
          email?: string;
          phone?: string;
          password?: string;
          duressPassword?: string;
          termsAccepted?: boolean;
          privacyAccepted?: boolean;
        }>();
        const created = await useCases.register(body);
        ctx.sendJson(201, { success: true, data: created });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/auth/login') {
        const body = await ctx.readJson<{
          email?: string;
          password?: string;
          totpCode?: string;
          recoveryCode?: string;
        }>();
        const clientIp =
          (ctx.req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ||
          ctx.req.socket.remoteAddress;
        const result = await useCases.login({
          email: body.email,
          password: body.password,
          totpCode: body.totpCode,
          recoveryCode: body.recoveryCode,
          remoteAddress: clientIp,
          traceparent: ctx.traceparent,
        });
        ctx.res.setHeader(
          'Set-Cookie',
          `sr_access=${encodeURIComponent(result.token)}; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=${result.expiresIn}`
        );
        ctx.sendJson(200, {
          success: true,
          data: { expiresIn: result.expiresIn, user: result.user },
        });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/auth/refresh') {
        const token = extractAccessToken(ctx.req.headers);
        const refreshed = await useCases.refreshSession(token);
        ctx.res.setHeader(
          'Set-Cookie',
          `sr_access=${encodeURIComponent(refreshed.token)}; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=${refreshed.expiresIn}`
        );
        ctx.sendJson(200, { success: true, data: { expiresIn: refreshed.expiresIn } });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/auth/logout') {
        await useCases.logout(extractAccessToken(ctx.req.headers));
        ctx.res.setHeader('Set-Cookie', 'sr_access=; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=0');
        ctx.sendJson(200, { success: true, data: { ok: true } });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/auth/password/forgot') {
        const body = await ctx.readJson<{ email?: string }>();
        const info = await useCases.requestPasswordReset(String(body.email ?? ''));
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
        const body = await ctx.readJson<{ token?: string; newPassword?: string }>();
        await useCases.resetPassword(String(body.token ?? ''), String(body.newPassword ?? ''));
        ctx.sendJson(200, { success: true, data: { reset: true } });
        return true;
      }

      // ── Internal Service Endpoints (token-verified by service-kit) ──
      const internalContactMatch = ctx.pathname.match(/^\/internal\/v1\/contacts\/([^/]+)$/);
      if (ctx.method === 'GET' && internalContactMatch) {
        const activeContacts = await useCases.listContacts(internalContactMatch[1]!);
        ctx.sendJson(200, { success: true, data: activeContacts });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/internal/v1/outbox/pending') {
        ctx.sendJson(200, { success: true, data: await outbox.listPending(50) });
        return true;
      }

      // ── Authenticated User, MFA & Contacts Endpoints ────────────
      const accessToken = extractAccessToken(ctx.req.headers);
      const claims = accessToken ? await useCases.verifyAccessToken(accessToken) : null;
      const effectiveUserId = claims?.sub ?? ctx.userId;
      if (!effectiveUserId) {
        throw new UnauthorizedError('Authentication required.');
      }

      if (ctx.method === 'GET' && ctx.pathname === '/users/me') {
        ctx.sendJson(200, { success: true, data: await useCases.getProfile(effectiveUserId) });
        return true;
      }

      if (ctx.method === 'PUT' && ctx.pathname === '/users/fcm-token') {
        const body = await ctx.readJson<{ fcmToken?: string | null }>();
        await useCases.updateFcmToken(effectiveUserId, body.fcmToken ?? null);
        ctx.sendJson(200, { success: true, data: { updated: true } });
        return true;
      }

      if (ctx.method === 'PUT' && ctx.pathname === '/users/duress-password') {
        const body = await ctx.readJson<{ currentPassword?: string; duressPassword?: string | null }>();
        const result = await useCases.setDuressPassword(
          effectiveUserId,
          String(body.currentPassword ?? ''),
          body.duressPassword ? String(body.duressPassword) : null
        );
        ctx.sendJson(200, { success: true, data: result });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/auth/password/change') {
        const body = await ctx.readJson<{ currentPassword?: string; newPassword?: string }>();
        await useCases.changePassword(
          effectiveUserId,
          String(body.currentPassword ?? ''),
          String(body.newPassword ?? ''),
          accessToken
        );
        ctx.res.setHeader('Set-Cookie', 'sr_access=; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=0');
        ctx.sendJson(200, { success: true, data: { updated: true } });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/auth/mfa/enroll') {
        const enrollment = await useCases.enrollMfa(effectiveUserId);
        ctx.sendJson(200, { success: true, data: enrollment });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/auth/mfa/confirm') {
        const body = await ctx.readJson<{ totpCode?: string }>();
        const confirmed = await useCases.confirmMfa(effectiveUserId, String(body.totpCode ?? ''));
        ctx.sendJson(200, { success: true, data: confirmed });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/auth/mfa/disable') {
        const body = await ctx.readJson<{ currentPassword?: string; totpCode?: string }>();
        const disabled = await useCases.disableMfa(
          effectiveUserId,
          String(body.currentPassword ?? ''),
          String(body.totpCode ?? '')
        );
        ctx.sendJson(200, { success: true, data: disabled });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/contacts') {
        ctx.sendJson(200, { success: true, data: await useCases.listContacts(effectiveUserId) });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/contacts') {
        const body = await ctx.readJson<{
          contactName?: string;
          contactPhone?: string;
          contactEmail?: string;
          priorityLevel?: number;
        }>();
        const created = await useCases.createContact(effectiveUserId, body);
        ctx.sendJson(201, { success: true, data: created });
        return true;
      }

      if (ctx.method === 'PUT' && ctx.pathname === '/contacts/reorder') {
        const body = await ctx.readJson<{ orderedContactIds?: string[] }>();
        const reordered = await useCases.reorderContacts(effectiveUserId, body.orderedContactIds ?? []);
        ctx.sendJson(200, { success: true, data: reordered });
        return true;
      }

      const contactMatch = ctx.pathname.match(/^\/contacts\/([^/]+)$/);
      if (contactMatch) {
        const contactId = decodeURIComponent(contactMatch[1]!);
        if (ctx.method === 'PATCH') {
          const body = await ctx.readJson<{
            contactName?: string;
            contactPhone?: string | null;
            contactEmail?: string | null;
            priorityLevel?: number;
          }>();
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

  return { ...server, useCases, outbox };
}
