import crypto from 'node:crypto';
import {
  createMicroserviceServer,
  InMemoryOutbox,
  UnauthorizedError,
  type OutboxStore,
  type SqlExecutor,
} from '@saferoam/contracts';
import { JourneyApplicationService } from './application/journey.service.js';
import { CoordinateCipher, type JourneyRepository } from './domain/models.js';
import { InMemoryJourneyRepository } from './infrastructure/repositories.js';

export interface JourneyAppOptions {
  readonly port?: number;
  readonly version?: string;
  readonly internalAuthSecret?: string;
  readonly encryptionKey?: Buffer;
  readonly repository?: JourneyRepository;
  readonly outbox?: OutboxStore;
  readonly db?: SqlExecutor;
}

export function createJourneyApp(options: JourneyAppOptions = {}) {
  const port = options.port ?? parseInt(process.env.PORT ?? '4002', 10);
  const version = options.version ?? process.env.APP_VERSION ?? '2.0.0';
  const key =
    options.encryptionKey ??
    (process.env.DATA_ENCRYPTION_KEY_BASE64
      ? Buffer.from(process.env.DATA_ENCRYPTION_KEY_BASE64, 'base64')
      : crypto.randomBytes(32));
  const repository = options.repository ?? new InMemoryJourneyRepository();
  const outbox = options.outbox ?? new InMemoryOutbox();
  const cipher = new CoordinateCipher(key);
  const useCases = new JourneyApplicationService(repository, outbox, cipher);

  const server = createMicroserviceServer(
    {
      serviceName: 'journey-service',
      domain: 'safety',
      port,
      version,
      internalAuthSecret: options.internalAuthSecret,
      readinessCheck: options.db ? () => options.db!.ping() : undefined,
      onShutdown: options.db ? () => options.db!.close() : undefined,
    },
    async (ctx) => {
      // ── Public single-session tracking link ─────────────────────
      const trackMatch = ctx.pathname.match(/^\/sessions\/track\/([^/]+)$/);
      if (ctx.method === 'GET' && trackMatch) {
        const data = await useCases.getPublicTrackingView(decodeURIComponent(trackMatch[1]!));
        ctx.sendJson(200, { success: true, data });
        return true;
      }

      // ── Internal mTLS endpoints ─────────────────────────────────
      if (ctx.method === 'GET' && ctx.pathname === '/internal/v1/sessions/active') {
        ctx.sendJson(200, { success: true, data: await useCases.listInternalActiveSessions() });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/internal/v1/outbox/pending') {
        ctx.sendJson(200, { success: true, data: await outbox.listPending(50) });
        return true;
      }

      if (!ctx.userId) {
        throw new UnauthorizedError('Authentication required.');
      }

      // ── Allowlisted geocoding proxy ─────────────────────────────
      if (ctx.method === 'GET' && ctx.pathname === '/geocode/search') {
        const q = ctx.query.get('q')?.trim() ?? '';
        if (!q) {
          ctx.sendJson(200, { success: true, data: [] });
          return true;
        }
        const countrycodes = (ctx.query.get('countrycodes') ?? 'in').replace(/[^a-z,]/gi, '');
        const limit = Math.min(Math.max(parseInt(ctx.query.get('limit') ?? '1', 10) || 1, 1), 5);
        const safeUrl = new URL('https://nominatim.openstreetmap.org/search');
        safeUrl.searchParams.set('format', 'json');
        safeUrl.searchParams.set('q', q);
        safeUrl.searchParams.set('countrycodes', countrycodes);
        safeUrl.searchParams.set('limit', String(limit));
        try {
          const upstream = await fetch(safeUrl.toString(), {
            headers: { 'User-Agent': 'SafeRoam-Journey-Service/2.0' },
            signal: AbortSignal.timeout(4000),
          });
          if (upstream.ok) {
            ctx.sendJson(200, { success: true, data: await upstream.json() });
            return true;
          }
        } catch {
          // Controlled fallback
        }
        ctx.sendJson(200, { success: true, data: [] });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/sessions/active') {
        ctx.sendJson(200, { success: true, data: await useCases.getActiveSession(ctx.userId) });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/sessions/history') {
        ctx.sendJson(200, { success: true, data: await useCases.getSessionHistory(ctx.userId) });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/sessions/start') {
        const body = await ctx.readJson<{
          originLat?: number;
          originLng?: number;
          destAddress?: string;
          expectedDurationS?: number;
          metadata?: { clientPlatform?: 'android' | 'ios_pwa' | 'web' };
        }>();
        const created = await useCases.startSession(
          ctx.userId,
          {
            originLat: body.originLat,
            originLng: body.originLng,
            destAddress: body.destAddress,
            expectedDurationS: body.expectedDurationS,
            clientPlatform: body.metadata?.clientPlatform,
          },
          ctx.traceparent
        );
        ctx.sendJson(201, { success: true, data: created });
        return true;
      }

      const pingMatch = ctx.pathname.match(/^\/sessions\/([^/]+)\/ping$/);
      if (ctx.method === 'POST' && pingMatch) {
        const body = await ctx.readJson<{
          lat?: number;
          lng?: number;
          accuracy?: number;
          speed?: number;
          heading?: number;
        }>();
        const key = (ctx.req.headers['x-idempotency-key'] as string | undefined) || crypto.randomUUID();
        const result = await useCases.recordPing(ctx.userId, pingMatch[1]!, key, body, ctx.traceparent);
        ctx.sendJson(200, { success: true, data: result });
        return true;
      }

      const batchMatch = ctx.pathname.match(/^\/sessions\/([^/]+)\/pings\/batch$/);
      if (ctx.method === 'POST' && batchMatch) {
        const body = await ctx.readJson<{
          pings?: Array<{
            lat?: number;
            lng?: number;
            idempotencyKey?: string;
            accuracy?: number;
            speed?: number;
            heading?: number;
          }>;
        }>();
        const result = await useCases.recordBatchPings(
          ctx.userId,
          batchMatch[1]!,
          Array.isArray(body.pings) ? body.pings : [],
          ctx.traceparent
        );
        ctx.sendJson(200, { success: true, data: result });
        return true;
      }

      const snoozeMatch = ctx.pathname.match(/^\/sessions\/([^/]+)\/snooze$/);
      if (ctx.method === 'POST' && snoozeMatch) {
        const body = await ctx.readJson<{ durationMinutes?: number }>();
        const result = await useCases.snoozeSession(
          ctx.userId,
          snoozeMatch[1]!,
          Number(body.durationMinutes ?? 15),
          ctx.traceparent
        );
        ctx.sendJson(200, { success: true, data: result });
        return true;
      }

      const sosMatch = ctx.pathname.match(/^\/sessions\/([^/]+)\/sos$/);
      if (ctx.method === 'POST' && sosMatch) {
        const result = await useCases.triggerManualSos(ctx.userId, sosMatch[1]!, ctx.traceparent);
        ctx.sendJson(201, { success: true, data: result });
        return true;
      }

      const tokenMatch = ctx.pathname.match(/^\/sessions\/([^/]+)\/tracking-token$/);
      if (ctx.method === 'POST' && tokenMatch) {
        const result = await useCases.rotateTrackingToken(ctx.userId, tokenMatch[1]!);
        ctx.sendJson(200, { success: true, data: result });
        return true;
      }

      const endMatch = ctx.pathname.match(/^\/sessions\/([^/]+)\/end$/);
      if (ctx.method === 'POST' && endMatch) {
        await useCases.endSession(ctx.userId, endMatch[1]!, ctx.traceparent);
        ctx.sendJson(200, { success: true, data: { ok: true } });
        return true;
      }

      // ── Scheduled Check-ins ─────────────────────────────────────
      if (ctx.method === 'GET' && ctx.pathname === '/checkins') {
        ctx.sendJson(200, { success: true, data: await useCases.listCheckins(ctx.userId) });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/checkins') {
        const body = await ctx.readJson<{ deadline?: string; message?: string | null; contactIds?: string[] }>();
        const created = await useCases.createCheckin(ctx.userId, body);
        ctx.sendJson(201, { success: true, data: created });
        return true;
      }

      const checkinAction = ctx.pathname.match(/^\/checkins\/([^/]+)\/(confirm|cancel)$/);
      if (ctx.method === 'POST' && checkinAction) {
        const updated = await useCases.updateCheckin(
          ctx.userId,
          checkinAction[1]!,
          checkinAction[2] as 'confirm' | 'cancel'
        );
        ctx.sendJson(200, { success: true, data: updated });
        return true;
      }

      return false;
    }
  );

  return { ...server, useCases, outbox };
}
