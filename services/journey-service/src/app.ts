import crypto from 'node:crypto';
import {
  adminJourneysQuerySchema,
  BadGatewayError,
  batchPingsBodySchema,
  CompositeAlertPublisher,
  createCheckinBodySchema,
  createMicroserviceServer,
  geocodeNearbyQuerySchema,
  geocodeReverseQuerySchema,
  geocodeSearchQuerySchema,
  HttpAlertFallbackPublisher,
  InMemoryOutbox,
  KafkaEventPublisher,
  NotFoundError,
  OutboxRelayWorker,
  parseKafkaBrokers,
  parseQueryWithSchema,
  parseWithSchema,
  pingBodySchema,
  resolveAes256KeyBase64,
  routingRouteQuerySchema,
  sessionHistoryQuerySchema,
  snoozeSessionBodySchema,
  startSessionBodySchema,
  toDeadLetterTopic,
  UnauthorizedError,
  type DeadLetterPublisher,
  type EventBusPublisher,
  type OutboxStore,
  type SqlExecutor,
} from '@saferoam/contracts';
import {
  CheckinSchedulerWorker,
  HttpIdentityContactVerifier,
  type ContactOwnershipVerifier,
} from './application/checkin-scheduler.js';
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
  readonly identityServiceUrl?: string;
  readonly alertingServiceUrl?: string;
  readonly alertFallbackTimeoutMs?: number;
  readonly contactVerifier?: ContactOwnershipVerifier | null;
  readonly now?: () => number;
  readonly defaultReminderLeadSeconds?: number;
  readonly checkinPollIntervalMs?: number;
  readonly endedTokenCleanupIntervalMs?: number;
  readonly autoStartScheduler?: boolean;
  readonly publisher?: EventBusPublisher & Partial<DeadLetterPublisher>;
  readonly kafkaBrokers?: readonly string[];
  readonly outboxPollIntervalMs?: number;
  readonly outboxMaxAttempts?: number;
  readonly outboxBaseBackoffMs?: number;
  readonly outboxMaxBackoffMs?: number;
  readonly autoStartRelay?: boolean;
  /** Optional fetch override for deterministic unit/contract tests. */
  readonly fetchFn?: typeof fetch;
  readonly otelEndpoint?: string;
  readonly otelFetchImpl?: typeof fetch;
}

const ALLOWED_GEO_ROUTING_HOSTS = new Set([
  'nominatim.openstreetmap.org',
  'overpass-api.de',
  'router.project-osrm.org',
]);

function assertAllowlistedUpstream(url: URL): string {
  if (url.protocol !== 'https:' || !ALLOWED_GEO_ROUTING_HOSTS.has(url.hostname)) {
    throw new BadGatewayError('Blocked disallowed upstream host.');
  }
  return url.toString();
}

function normalizeNominatimItem(raw: unknown): {
  name: string;
  lat: number;
  lon: number;
  displayName: string | null;
} | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const lat = Number(row.lat);
  const lon = Number(row.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const displayName =
    typeof row.display_name === 'string' && row.display_name.trim().length > 0
      ? row.display_name.trim()
      : null;
  const name =
    typeof row.name === 'string' && row.name.trim().length > 0
      ? row.name.trim()
      : displayName ?? `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
  return { name, lat, lon, displayName };
}

function mapOverpassAmenityType(amenity: string): 'police' | 'hospital' | 'pharmacy' | 'help_center' {
  switch (amenity) {
    case 'police':
      return 'police';
    case 'hospital':
      return 'hospital';
    case 'pharmacy':
      return 'pharmacy';
    default:
      return 'help_center';
  }
}

function formatOverpassAddress(tags: Record<string, unknown>): string | null {
  const full = typeof tags['addr:full'] === 'string' ? tags['addr:full'].trim() : '';
  if (full) return full;
  const parts = [tags['addr:housenumber'], tags['addr:street'], tags['addr:city']]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim());
  return parts.length > 0 ? parts.join(', ') : null;
}

function osrmProfileForMode(mode: 'walk' | 'driving' | 'cycling'): 'foot' | 'driving' | 'cycling' {
  if (mode === 'driving') return 'driving';
  if (mode === 'cycling') return 'cycling';
  return 'foot';
}

export function createJourneyApp(options: JourneyAppOptions = {}) {
  const port = options.port ?? parseInt(process.env.PORT ?? '4002', 10);
  const version = options.version ?? process.env.APP_VERSION ?? '2.0.0';
  const key = resolveAes256KeyBase64('DATA_ENCRYPTION_KEY_BASE64', {
    explicitKey: options.encryptionKey,
  });
  const fetchFn = options.fetchFn ?? fetch;
  const repository = options.repository ?? new InMemoryJourneyRepository();
  const outbox = options.outbox ?? new InMemoryOutbox();
  const cipher = new CoordinateCipher(key);

  const identityUrl = (options.identityServiceUrl ?? process.env.IDENTITY_SERVICE_URL ?? '').trim();
  const internalAuthSecret = options.internalAuthSecret ?? process.env.INTERNAL_SERVICE_TOKEN ?? '';
  const contactVerifier: ContactOwnershipVerifier | null =
    options.contactVerifier !== undefined
      ? options.contactVerifier
      : identityUrl
        ? new HttpIdentityContactVerifier({
            identityServiceUrl: identityUrl,
            internalAuthSecret,
          })
        : null;

  const configuredBrokers =
    options.kafkaBrokers !== undefined ? [...options.kafkaBrokers] : parseKafkaBrokers();
  const alertingServiceUrl = (options.alertingServiceUrl ?? process.env.ALERTING_SERVICE_URL ?? '')
    .trim()
    .replace(/\/+$/, '');
  const isProduction = process.env.NODE_ENV?.trim().toLowerCase() === 'production';

  const ownedKafkaPublisher =
    !options.publisher && configuredBrokers.length > 0
      ? new KafkaEventPublisher({ clientId: 'journey-service', brokers: configuredBrokers })
      : null;
  const primaryPublisher: (EventBusPublisher & Partial<DeadLetterPublisher>) | null =
    options.publisher ?? ownedKafkaPublisher;
  const httpFallbackPublisher = alertingServiceUrl
    ? new HttpAlertFallbackPublisher({
        alertingServiceUrl,
        internalAuthSecret,
        timeoutMs: options.alertFallbackTimeoutMs ?? 3_000,
        fetchImpl: options.fetchFn,
      })
    : null;

  if (isProduction && !primaryPublisher && !httpFallbackPublisher) {
    throw new Error(
      'Missing alert delivery transport in production environment. Set KAFKA_BROKERS and/or ALERTING_SERVICE_URL.'
    );
  }

  // Dual-path publisher: when both Kafka and ALERTING_SERVICE_URL are configured,
  // alert events (manual SOS, missed check-in) are ALSO delivered immediately via HTTP
  // so alerts are created even if Kafka accepts the event while the consumer is down.
  const publisher: (EventBusPublisher & Partial<DeadLetterPublisher>) | null =
    primaryPublisher && httpFallbackPublisher
      ? Object.assign(new CompositeAlertPublisher(primaryPublisher, httpFallbackPublisher), {
          publishDeadLetter: primaryPublisher.publishDeadLetter
            ? primaryPublisher.publishDeadLetter.bind(primaryPublisher)
            : undefined,
        })
      : primaryPublisher ?? httpFallbackPublisher;

  let outboxRelay: OutboxRelayWorker | null = null;
  let checkinScheduler: CheckinSchedulerWorker | null = null;
  let endedTokenCleanupTimer: NodeJS.Timeout | null = null;

  const stopEndedTokenCleanup = () => {
    if (endedTokenCleanupTimer) {
      clearInterval(endedTokenCleanupTimer);
      endedTokenCleanupTimer = null;
    }
  };

  const startEndedTokenCleanup = () => {
    if (endedTokenCleanupTimer) return;
    const intervalMs =
      options.endedTokenCleanupIntervalMs ??
      parseInt(process.env.ENDED_SHARE_TOKEN_CLEANUP_INTERVAL_MS ?? String(60 * 60 * 1000), 10);
    if (!Number.isFinite(intervalMs) || intervalMs <= 0) return;
    endedTokenCleanupTimer = setInterval(() => {
      void useCases.cleanupExpiredEndedShareTokens().catch(() => {
        // Non-fatal: lookup query enforces the 24h cutoff even before cleanup runs.
      });
    }, intervalMs);
    endedTokenCleanupTimer.unref?.();
  };

  const flushOutboxFn = publisher
    ? async () => {
        const result = await outboxRelay!.flushOnce();
        const lastError = outboxRelay!.getStats().lastError;
        return { ...result, ...(lastError ? { lastError } : {}) };
      }
    : undefined;

  const defaultReminderLeadSeconds =
    options.defaultReminderLeadSeconds ??
    parseInt(process.env.CHECKIN_REMINDER_LEAD_SECONDS ?? '900', 10);

  const useCases = new JourneyApplicationService(repository, outbox, cipher, {
    db: options.db,
    flushOutbox: flushOutboxFn,
    contactVerifier,
    now: options.now,
    defaultReminderLeadSeconds,
  });

  const server = createMicroserviceServer(
    {
      serviceName: 'journey-service',
      domain: 'safety',
      port,
      version,
      internalAuthSecret: options.internalAuthSecret,
      otelEndpoint: options.otelEndpoint,
      otelFetchImpl: options.otelFetchImpl,
      readinessCheck: options.db ? () => options.db!.ping() : undefined,
      onShutdown: async () => {
        outboxRelay?.stop();
        checkinScheduler?.stop();
        stopEndedTokenCleanup();
        if (ownedKafkaPublisher) {
          await ownedKafkaPublisher.disconnect();
        }
        if (options.db) {
          await options.db.close();
        }
      },
      customMetrics: () => {
        const lines: string[] = [];
        if (outboxRelay) {
          lines.push(...outboxRelay.getMetricLines('journey-service'));
        }
        if (checkinScheduler) {
          const cStats = checkinScheduler.getStats();
          lines.push(
            `# HELP saferoam_checkin_reminders_total Pre-deadline check-in reminders dispatched`,
            `# TYPE saferoam_checkin_reminders_total counter`,
            `saferoam_checkin_reminders_total{service="journey-service"} ${cStats.remindersSentTotal}`,
            `# HELP saferoam_checkin_missed_total Missed check-ins detected and escalated`,
            `# TYPE saferoam_checkin_missed_total counter`,
            `saferoam_checkin_missed_total{service="journey-service"} ${cStats.missedDetectedTotal}`
          );
        }
        return lines;
      },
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

      if (ctx.method === 'GET' && ctx.pathname === '/internal/v1/admin/journeys') {
        const query = parseQueryWithSchema(adminJourneysQuerySchema, ctx.query, 'admin journeys query');
        const userId = ctx.query.get('userId')?.trim() || undefined;
        const includeLocation = ctx.query.get('includeLocation') === 'true';
        const page = await useCases.listSessionsForAdmin({
          status: query.status,
          userId,
          limit: query.limit,
          cursor: query.cursor,
          includeLocation,
        });
        ctx.sendJson(200, { success: true, data: page.items, meta: page.meta });
        return true;
      }

      const internalAdminGetJourneyMatch = ctx.pathname.match(/^\/internal\/v1\/admin\/journeys\/([^/]+)$/);
      if (ctx.method === 'GET' && internalAdminGetJourneyMatch) {
        const includeLocation = ctx.query.get('includeLocation') === 'true';
        const data = await useCases.getSessionForAdmin(
          decodeURIComponent(internalAdminGetJourneyMatch[1]!),
          includeLocation
        );
        ctx.sendJson(200, { success: true, data });
        return true;
      }

      const internalAdminEndJourneyMatch = ctx.pathname.match(/^\/internal\/v1\/admin\/journeys\/([^/]+)\/end$/);
      if (ctx.method === 'POST' && internalAdminEndJourneyMatch) {
        const actorId = ctx.userId || (ctx.req.headers['x-saferoam-actor-id'] as string | undefined) || 'admin';
        const result = await useCases.endSessionAsAdmin(
          decodeURIComponent(internalAdminEndJourneyMatch[1]!),
          actorId,
          ctx.traceparent
        );
        ctx.sendJson(200, { success: true, data: result });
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

      if (!ctx.userId) {
        throw new UnauthorizedError('Authentication required.');
      }

      // ── Allowlisted geocoding & routing proxies ─────────────────
      if (ctx.method === 'GET' && ctx.pathname === '/geocode/search') {
        const query = parseQueryWithSchema(geocodeSearchQuerySchema, ctx.query, 'geocode query');
        const q = query.q;
        if (!q) {
          ctx.sendJson(200, { success: true, data: [] });
          return true;
        }
        const safeUrl = new URL('https://nominatim.openstreetmap.org/search');
        safeUrl.searchParams.set('format', 'json');
        safeUrl.searchParams.set('q', q);
        safeUrl.searchParams.set('countrycodes', query.countrycodes);
        safeUrl.searchParams.set('limit', String(query.limit));
        let upstream: Response;
        try {
          upstream = await fetchFn(assertAllowlistedUpstream(safeUrl), {
            headers: { 'User-Agent': 'SafeRoam-Journey-Service/2.0' },
            signal: AbortSignal.timeout(4000),
          });
        } catch {
          throw new BadGatewayError('Geocoding provider is temporarily unavailable.');
        }
        if (!upstream.ok) {
          throw new BadGatewayError('Geocoding provider returned an error.');
        }
        let payload: unknown;
        try {
          payload = await upstream.json();
        } catch {
          throw new BadGatewayError('Geocoding provider returned invalid JSON.');
        }
        const normalized = Array.isArray(payload)
          ? payload
              .map(normalizeNominatimItem)
              .filter((item): item is NonNullable<typeof item> => item !== null)
          : [];
        ctx.sendJson(200, { success: true, data: normalized });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/geocode/reverse') {
        const query = parseQueryWithSchema(
          geocodeReverseQuerySchema,
          ctx.query,
          'reverse geocode query'
        );
        const safeUrl = new URL('https://nominatim.openstreetmap.org/reverse');
        safeUrl.searchParams.set('format', 'json');
        safeUrl.searchParams.set('lat', String(query.lat));
        safeUrl.searchParams.set('lon', String(query.lng));
        let upstream: Response;
        try {
          upstream = await fetchFn(assertAllowlistedUpstream(safeUrl), {
            headers: { 'User-Agent': 'SafeRoam-Journey-Service/2.0' },
            signal: AbortSignal.timeout(4000),
          });
        } catch {
          throw new BadGatewayError('Reverse geocoding provider is temporarily unavailable.');
        }
        if (!upstream.ok) {
          throw new BadGatewayError('Reverse geocoding provider returned an error.');
        }
        let payload: unknown;
        try {
          payload = await upstream.json();
        } catch {
          throw new BadGatewayError('Reverse geocoding provider returned invalid JSON.');
        }
        const normalized = normalizeNominatimItem(payload);
        if (!normalized) {
          throw new NotFoundError('No address found for the supplied coordinates.');
        }
        ctx.sendJson(200, { success: true, data: normalized });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/geocode/nearby') {
        const query = parseQueryWithSchema(
          geocodeNearbyQuerySchema,
          ctx.query,
          'nearby services query'
        );
        // Strictly validated finite numbers only — zero Overpass query injection surface.
        const overpassQuery =
          `[out:json][timeout:5];` +
          `(node["amenity"~"^(police|hospital|pharmacy|fire_station)$"](around:${query.radius},${query.lat},${query.lng});` +
          `way["amenity"~"^(police|hospital|pharmacy|fire_station)$"](around:${query.radius},${query.lat},${query.lng}););` +
          `out center ${query.limit};`;
        const safeUrl = new URL('https://overpass-api.de/api/interpreter');
        let upstream: Response;
        try {
          upstream = await fetchFn(assertAllowlistedUpstream(safeUrl), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
              'User-Agent': 'SafeRoam-Journey-Service/2.0',
            },
            body: `data=${encodeURIComponent(overpassQuery)}`,
            signal: AbortSignal.timeout(6000),
          });
        } catch {
          throw new BadGatewayError('Nearby emergency services provider is temporarily unavailable.');
        }
        if (!upstream.ok) {
          throw new BadGatewayError('Nearby emergency services provider returned an error.');
        }
        let payload: unknown;
        try {
          payload = await upstream.json();
        } catch {
          throw new BadGatewayError('Nearby emergency services provider returned invalid JSON.');
        }
        const elements =
          payload && typeof payload === 'object' && Array.isArray((payload as Record<string, unknown>).elements)
            ? ((payload as Record<string, unknown>).elements as unknown[])
            : [];
        const services = elements
          .slice(0, query.limit)
          .map((el) => {
            if (!el || typeof el !== 'object') return null;
            const item = el as Record<string, unknown>;
            const center =
              item.center && typeof item.center === 'object'
                ? (item.center as Record<string, unknown>)
                : null;
            const lat = Number(item.lat ?? center?.lat);
            const lng = Number(item.lon ?? center?.lon);
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
            const tags =
              item.tags && typeof item.tags === 'object'
                ? (item.tags as Record<string, unknown>)
                : {};
            const amenity = typeof tags.amenity === 'string' ? tags.amenity : 'help_center';
            const type = mapOverpassAmenityType(amenity);
            const rawName = typeof tags.name === 'string' ? tags.name.trim() : '';
            const name = rawName || amenity.replace(/_/g, ' ');
            const phone =
              typeof tags.phone === 'string' && tags.phone.trim()
                ? tags.phone.trim()
                : typeof tags['contact:phone'] === 'string' && tags['contact:phone'].trim()
                  ? tags['contact:phone'].trim()
                  : null;
            const idPrefix = typeof item.type === 'string' ? item.type : 'node';
            const id = `${idPrefix}-${String(item.id ?? `${lat.toFixed(5)}_${lng.toFixed(5)}`)}`;
            return {
              id,
              name,
              type,
              lat,
              lng,
              phone,
              address: formatOverpassAddress(tags),
            };
          })
          .filter((svc): svc is NonNullable<typeof svc> => svc !== null);
        ctx.sendJson(200, { success: true, data: services });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/routing/route') {
        const query = parseQueryWithSchema(routingRouteQuerySchema, ctx.query, 'routing query');
        const profile = osrmProfileForMode(query.mode);
        const safeUrl = new URL(
          `https://router.project-osrm.org/route/v1/${profile}/${query.originLng},${query.originLat};${query.destLng},${query.destLat}`
        );
        safeUrl.searchParams.set('overview', 'full');
        safeUrl.searchParams.set('geometries', 'polyline');
        let upstream: Response;
        try {
          upstream = await fetchFn(assertAllowlistedUpstream(safeUrl), {
            headers: { 'User-Agent': 'SafeRoam-Journey-Service/2.0' },
            signal: AbortSignal.timeout(5000),
          });
        } catch {
          throw new BadGatewayError('Routing provider is temporarily unavailable.');
        }
        if (!upstream.ok) {
          throw new BadGatewayError('Routing provider returned an error.');
        }
        let payload: unknown;
        try {
          payload = await upstream.json();
        } catch {
          throw new BadGatewayError('Routing provider returned invalid JSON.');
        }
        const routes =
          payload && typeof payload === 'object' && Array.isArray((payload as Record<string, unknown>).routes)
            ? ((payload as Record<string, unknown>).routes as unknown[])
            : [];
        const first = routes[0] && typeof routes[0] === 'object' ? (routes[0] as Record<string, unknown>) : null;
        if (!first || typeof first.geometry !== 'string' || !first.geometry.length) {
          throw new NotFoundError('No route found between origin and destination.');
        }
        const distanceMeters = Math.round(Number(first.distance));
        const expectedDurationS = Math.round(Number(first.duration));
        if (!Number.isFinite(distanceMeters) || !Number.isFinite(expectedDurationS)) {
          throw new BadGatewayError('Routing provider returned invalid route metrics.');
        }
        ctx.sendJson(200, {
          success: true,
          data: {
            routePolyline: first.geometry,
            distanceMeters,
            expectedDurationS,
          },
        });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/sessions/active') {
        ctx.sendJson(200, { success: true, data: await useCases.getActiveSession(ctx.userId) });
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/sessions/history') {
        const query = parseQueryWithSchema(sessionHistoryQuerySchema, ctx.query, 'session history query');
        const page = await useCases.getSessionHistory(ctx.userId, query);
        ctx.sendJson(200, { success: true, data: page.items, meta: page.meta });
        return true;
      }

      if (ctx.method === 'POST' && ctx.pathname === '/sessions/start') {
        const body = parseWithSchema(startSessionBodySchema, await ctx.readJson(), 'session start');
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
        const body = parseWithSchema(pingBodySchema, await ctx.readJson(), 'location ping');
        const keyHeader = (ctx.req.headers['x-idempotency-key'] as string | undefined) || crypto.randomUUID();
        const result = await useCases.recordPing(ctx.userId, pingMatch[1]!, keyHeader, body, ctx.traceparent);
        ctx.sendJson(200, { success: true, data: result });
        return true;
      }

      const batchMatch = ctx.pathname.match(/^\/sessions\/([^/]+)\/pings\/batch$/);
      if (ctx.method === 'POST' && batchMatch) {
        const body = parseWithSchema(batchPingsBodySchema, await ctx.readJson(), 'batch location pings');
        const result = await useCases.recordBatchPings(
          ctx.userId,
          batchMatch[1]!,
          body.pings,
          ctx.traceparent
        );
        ctx.sendJson(200, { success: true, data: result });
        return true;
      }

      const snoozeMatch = ctx.pathname.match(/^\/sessions\/([^/]+)\/snooze$/);
      if (ctx.method === 'POST' && snoozeMatch) {
        const body = parseWithSchema(snoozeSessionBodySchema, await ctx.readJson(), 'session snooze');
        const result = await useCases.snoozeSession(
          ctx.userId,
          snoozeMatch[1]!,
          body.durationMinutes ?? 15,
          ctx.traceparent
        );
        ctx.sendJson(200, { success: true, data: result });
        return true;
      }

      const sosMatch = ctx.pathname.match(/^\/sessions\/([^/]+)\/sos$/);
      if (ctx.method === 'POST' && sosMatch) {
        const idempotencyKey = ctx.req.headers['x-idempotency-key'] as string | undefined;
        const result = await useCases.triggerManualSos(
          ctx.userId,
          sosMatch[1]!,
          ctx.traceparent,
          idempotencyKey
        );
        ctx.sendJson(result.deduplicated ? 200 : 201, { success: true, data: result });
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
        const body = parseWithSchema(createCheckinBodySchema, await ctx.readJson(), 'check-in creation');
        const created = await useCases.createCheckin(ctx.userId, body, ctx.traceparent);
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

  if (publisher) {
    outboxRelay = new OutboxRelayWorker(outbox, publisher, {
      serviceName: 'journey-service',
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
              sourceService: 'journey-service',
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

  checkinScheduler = new CheckinSchedulerWorker(repository, outbox, {
    db: options.db,
    flushOutbox: flushOutboxFn,
    now: options.now,
    pollIntervalMs:
      options.checkinPollIntervalMs ?? parseInt(process.env.CHECKIN_SCHEDULER_POLL_MS ?? '5000', 10),
    logger: server.logger,
  });

  if (options.autoStartScheduler !== false && (options.db || publisher)) {
    checkinScheduler.start();
    startEndedTokenCleanup();
  }

  const startWorkers = () => {
    outboxRelay?.start();
    checkinScheduler?.start();
    startEndedTokenCleanup();
  };

  const stopWorkers = () => {
    outboxRelay?.stop();
    checkinScheduler?.stop();
    stopEndedTokenCleanup();
  };

  return { ...server, useCases, outbox, outboxRelay, checkinScheduler, startWorkers, stopWorkers };
}
