import crypto from 'node:crypto';
import {
  adminJourneysQuerySchema,
  batchPingsBodySchema,
  createCheckinBodySchema,
  createMicroserviceServer,
  geocodeSearchQuerySchema,
  InMemoryOutbox,
  KafkaEventPublisher,
  OutboxRelayWorker,
  parseKafkaBrokers,
  parseQueryWithSchema,
  parseWithSchema,
  pingBodySchema,
  resolveAes256KeyBase64,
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
  readonly contactVerifier?: ContactOwnershipVerifier | null;
  readonly now?: () => number;
  readonly defaultReminderLeadSeconds?: number;
  readonly checkinPollIntervalMs?: number;
  readonly autoStartScheduler?: boolean;
  readonly publisher?: EventBusPublisher & Partial<DeadLetterPublisher>;
  readonly kafkaBrokers?: readonly string[];
  readonly outboxPollIntervalMs?: number;
  readonly outboxMaxAttempts?: number;
  readonly outboxBaseBackoffMs?: number;
  readonly outboxMaxBackoffMs?: number;
  readonly autoStartRelay?: boolean;
}

export function createJourneyApp(options: JourneyAppOptions = {}) {
  const port = options.port ?? parseInt(process.env.PORT ?? '4002', 10);
  const version = options.version ?? process.env.APP_VERSION ?? '2.0.0';
  const key = resolveAes256KeyBase64('DATA_ENCRYPTION_KEY_BASE64', {
    explicitKey: options.encryptionKey,
  });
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
  const ownedKafkaPublisher =
    !options.publisher && configuredBrokers.length > 0
      ? new KafkaEventPublisher({ clientId: 'journey-service', brokers: configuredBrokers })
      : null;
  const publisher: (EventBusPublisher & Partial<DeadLetterPublisher>) | null =
    options.publisher ?? ownedKafkaPublisher;

  let outboxRelay: OutboxRelayWorker | null = null;
  let checkinScheduler: CheckinSchedulerWorker | null = null;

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
      readinessCheck: options.db ? () => options.db!.ping() : undefined,
      onShutdown: async () => {
        outboxRelay?.stop();
        checkinScheduler?.stop();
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
          const stats = outboxRelay.getStats();
          lines.push(
            `# HELP saferoam_outbox_published_total Outbox events published to Kafka`,
            `# TYPE saferoam_outbox_published_total counter`,
            `saferoam_outbox_published_total{service="journey-service"} ${stats.publishedTotal}`,
            `# HELP saferoam_outbox_failed_attempts_total Outbox publish attempts that failed`,
            `# TYPE saferoam_outbox_failed_attempts_total counter`,
            `saferoam_outbox_failed_attempts_total{service="journey-service"} ${stats.failedAttemptsTotal}`,
            `# HELP saferoam_outbox_dead_lettered_total Outbox events moved to failed/DLQ state`,
            `# TYPE saferoam_outbox_dead_lettered_total counter`,
            `saferoam_outbox_dead_lettered_total{service="journey-service"} ${stats.deadLetteredTotal}`
          );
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

      // ── Allowlisted geocoding proxy ─────────────────────────────
      if (ctx.method === 'GET' && ctx.pathname === '/geocode/search') {
        const query = parseQueryWithSchema(geocodeSearchQuerySchema, ctx.query, 'geocode query');
        const q = query.q;
        if (!q) {
          ctx.sendJson(200, { success: true, data: [] });
          return true;
        }
        const countrycodes = query.countrycodes;
        const limit = query.limit;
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
      pollIntervalMs:
        options.outboxPollIntervalMs ?? parseInt(process.env.OUTBOX_POLL_INTERVAL_MS ?? '1000', 10),
      maxAttempts: options.outboxMaxAttempts ?? parseInt(process.env.OUTBOX_MAX_ATTEMPTS ?? '10', 10),
      baseBackoffMs:
        options.outboxBaseBackoffMs ?? parseInt(process.env.OUTBOX_BASE_BACKOFF_MS ?? '250', 10),
      maxBackoffMs:
        options.outboxMaxBackoffMs ?? parseInt(process.env.OUTBOX_MAX_BACKOFF_MS ?? '15000', 10),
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
  }

  const startWorkers = () => {
    outboxRelay?.start();
    checkinScheduler?.start();
  };

  const stopWorkers = () => {
    outboxRelay?.stop();
    checkinScheduler?.stop();
  };

  return { ...server, useCases, outbox, outboxRelay, checkinScheduler, startWorkers, stopWorkers };
}
