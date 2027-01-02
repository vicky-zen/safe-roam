import crypto from 'node:crypto';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { OutboxFailureMetadata, OutboxStore } from './database.js';
import {
  ForbiddenError,
  PayloadTooLargeError,
  RateLimitError,
  toErrorResponse,
  ValidationError,
} from './errors.js';
import type { EventEnvelope, KafkaTopic, OutboxRecord } from './events.js';
import {
  applyApiSecurityHeaders,
  resolveInternalServiceSecret,
  verifyGatewayIdentityHeaders,
  verifyInternalServiceToken,
} from './security.js';
import {
  createChildTraceparent,
  escapePromLabelValue,
  OtelTelemetry,
} from './telemetry.js';

export interface ServiceConfig {
  readonly serviceName: string;
  readonly domain: 'edge' | 'core' | 'safety' | 'ops';
  readonly port: number;
  readonly version: string;
  readonly internalAuthSecret?: string;
  readonly otelEndpoint?: string;
  readonly otelFetchImpl?: typeof fetch;
  readonly readinessCheck?: () => Promise<boolean>;
  readonly onShutdown?: () => Promise<void>;
  readonly customMetrics?: () => string[];
}

export interface RouteContext {
  readonly req: IncomingMessage;
  readonly res: ServerResponse;
  readonly method: string;
  readonly pathname: string;
  readonly query: URLSearchParams;
  readonly requestId: string;
  readonly traceparent: string;
  readonly userId: string | null;
  readonly isAdmin: boolean;
  readonly isDuress: boolean;
  readonly mfaVerified: boolean;
  readonly role: string | null;
  readJson: <T = Record<string, unknown>>() => Promise<T>;
  sendJson: (status: number, body: unknown) => void;
}

export type RouteHandler = (ctx: RouteContext) => Promise<boolean> | boolean;

const REDACTED_KEYS = new Set([
  'password',
  'newpassword',
  'currentpassword',
  'duresspassword',
  'token',
  'accesstoken',
  'refreshtoken',
  'resettoken',
  'csrftoken',
  'secret',
  'mfasecret',
  'totpcode',
  'recoverycode',
  'recoverycodes',
  'authorization',
  'cookie',
  'set-cookie',
  'x-saferoam-internal-token',
  'x-saferoam-gateway-sig',
  'privatekey',
  'sharedsecret',
]);

export function sanitizeLogValue(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeLogValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = REDACTED_KEYS.has(k.toLowerCase()) ? '[REDACTED]' : sanitizeLogValue(v, depth + 1);
    }
    return out;
  }
  return value;
}

export function sanitizeLogObject(obj: Record<string, unknown>): Record<string, unknown> {
  return sanitizeLogValue(obj, 0) as Record<string, unknown>;
}

export function createStructuredLogger(serviceName: string, domain: string) {
  const emit = (level: 'info' | 'warn' | 'error', msg: string, fields: Record<string, unknown> = {}) => {
    if (process.env.SAFEROAM_LOG_SILENT === 'true') return;
    const entry = {
      timestamp: new Date().toISOString(),
      level,
      service: serviceName,
      domain,
      msg,
      ...sanitizeLogObject(fields),
    };
    const line = `${JSON.stringify(entry)}\n`;
    if (level === 'error') process.stderr.write(line);
    else process.stdout.write(line);
  };
  return {
    info: (msg: string, fields?: Record<string, unknown>) => emit('info', msg, fields),
    warn: (msg: string, fields?: Record<string, unknown>) => emit('warn', msg, fields),
    error: (msg: string, fields?: Record<string, unknown>) => emit('error', msg, fields),
  };
}

export class InMemoryOutbox implements OutboxStore {
  private readonly records: OutboxRecord[] = [];
  private readonly now: () => number;

  constructor(options: { readonly now?: () => number } = {}) {
    this.now = options.now ?? (() => Date.now());
  }

  public enqueue<T>(
    sourceService: string,
    topic: KafkaTopic,
    eventType: string,
    aggregateType: string,
    aggregateId: string,
    payload: T,
    idempotencyKey: string,
    traceparent?: string
  ): OutboxRecord<T> {
    const nowIso = new Date(this.now()).toISOString();
    const envelope: EventEnvelope<T> = {
      eventId: crypto.randomUUID(),
      eventType,
      schemaVersion: '1.0',
      sourceService,
      occurredAt: nowIso,
      idempotencyKey,
      traceparent,
      partitionKey: aggregateId,
      payload,
    };
    const record: OutboxRecord<T> = {
      id: envelope.eventId,
      aggregateType,
      aggregateId,
      topic,
      eventType,
      payload: envelope,
      status: 'pending',
      attempts: 0,
      createdAt: envelope.occurredAt,
      publishedAt: null,
      nextAttemptAt: envelope.occurredAt,
      lastError: null,
      deadLetteredAt: null,
    };
    this.records.push(record);
    return record;
  }

  public pending(): OutboxRecord[] {
    const now = this.now();
    return this.records.filter(
      (r) => r.status === 'pending' && (!r.nextAttemptAt || Date.parse(r.nextAttemptAt) <= now)
    );
  }

  public claimPending(limit = 50, leaseMs = 30_000): OutboxRecord[] {
    const now = this.now();
    const due = this.pending().slice(0, limit);
    const leaseUntil = new Date(now + Math.max(1_000, leaseMs)).toISOString();
    for (const rec of due) {
      rec.nextAttemptAt = leaseUntil;
    }
    return due;
  }

  public listPending(limit = 50, options: { readonly includeScheduled?: boolean } = {}): OutboxRecord[] {
    if (options.includeScheduled) {
      return this.records.filter((r) => r.status === 'pending').slice(0, limit);
    }
    return this.pending().slice(0, limit);
  }

  public listFailed(limit = 50): OutboxRecord[] {
    return this.records.filter((r) => r.status === 'failed').slice(0, limit);
  }

  public markPublished(id: string): void {
    const rec = this.records.find((r) => r.id === id);
    if (rec) {
      rec.status = 'published';
      rec.publishedAt = new Date().toISOString();
      rec.lastError = null;
    }
  }

  public markAttemptFailed(
    id: string,
    maxAttempts: number,
    meta: OutboxFailureMetadata = {}
  ): void {
    const rec = this.records.find((r) => r.id === id);
    if (rec) {
      rec.attempts += 1;
      rec.lastError = meta.errorMessage ?? rec.lastError ?? null;
      rec.nextAttemptAt = meta.nextAttemptAt ?? new Date().toISOString();
      if (rec.attempts >= maxAttempts) {
        rec.status = 'failed';
        rec.deadLetteredAt = meta.deadLetteredAt ?? new Date().toISOString();
      }
    }
  }

  public pendingCount(): number {
    return this.records.filter((r) => r.status === 'pending').length;
  }

  public failedCount(): number {
    return this.records.filter((r) => r.status === 'failed').length;
  }

  public getByIdempotencyKey(idempotencyKey: string): OutboxRecord | null {
    for (let i = this.records.length - 1; i >= 0; i -= 1) {
      if (this.records[i]!.payload.idempotencyKey === idempotencyKey) {
        return this.records[i]!;
      }
    }
    return null;
  }

  public all(): OutboxRecord[] {
    return [...this.records];
  }

  public size(): number {
    return this.records.length;
  }
}

function normalizeSpanRoute(pathname: string): string {
  return pathname
    .replace(/\/sessions\/track\/[^/]+/g, '/sessions/track/:shareToken')
    .replace(/\/alerts\/emergency\/[^/]+/g, '/alerts/emergency/:token')
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '/:id')
    .replace(/\/[0-9a-f]{24,}/gi, '/:token');
}

export function createMicroserviceServer(config: ServiceConfig, handleRoute: RouteHandler) {
  const logger = createStructuredLogger(config.serviceName, config.domain);
  const telemetry = new OtelTelemetry({
    serviceName: config.serviceName,
    serviceVersion: config.version,
    endpoint: config.otelEndpoint,
    fetchImpl: config.otelFetchImpl,
  });
  const startedAt = Date.now();
  let requestsTotal = 0;
  let errorsTotal = 0;
  let durationMsSum = 0;
  let shuttingDown = false;

  const internalAuthSecret = resolveInternalServiceSecret(config.internalAuthSecret);

  const sendJson = (res: ServerResponse, status: number, body: unknown, requestId: string, traceparent: string) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('X-Request-ID', requestId);
    res.setHeader('traceparent', traceparent);
    res.setHeader('X-Service-Name', config.serviceName);
    applyApiSecurityHeaders(res);
    res.end(JSON.stringify(body));
  };

  const server = http.createServer((req, res) => {
    const reqStart = Date.now();
    requestsTotal += 1;
    res.on('finish', () => {
      durationMsSum += Date.now() - reqStart;
    });

    const method = (req.method ?? 'GET').toUpperCase();
    const parsedUrl = new URL(req.url ?? '/', 'http://localhost');
    const pathname = parsedUrl.pathname;
    const requestId = (req.headers['x-request-id'] as string | undefined) || crypto.randomUUID();
    const inboundTraceparent = req.headers['traceparent'] as string | undefined;
    const childTrace = createChildTraceparent(inboundTraceparent);
    const traceparent = childTrace.traceparent;

    if (method === 'GET' && pathname === '/health/live') {
      sendJson(res, 200, { status: 'ok', service: config.serviceName, uptimeMs: Date.now() - startedAt }, requestId, traceparent);
      return;
    }

    if (method === 'GET' && pathname === '/health/ready') {
      if (shuttingDown) {
        sendJson(res, 503, { status: 'draining', service: config.serviceName }, requestId, traceparent);
        return;
      }
      void (async () => {
        const ready = config.readinessCheck ? await config.readinessCheck() : true;
        sendJson(
          res,
          ready ? 200 : 503,
          { status: ready ? 'ready' : 'not_ready', service: config.serviceName, version: config.version },
          requestId,
          traceparent
        );
      })();
      return;
    }

    if (method === 'GET' && pathname === '/metrics') {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
      const svcLabel = escapePromLabelValue(config.serviceName);
      const domLabel = escapePromLabelValue(config.domain);
      const lines = [
        `# HELP saferoam_http_requests_total Total HTTP requests handled by this microservice`,
        `# TYPE saferoam_http_requests_total counter`,
        `saferoam_http_requests_total{service="${svcLabel}",domain="${domLabel}"} ${requestsTotal}`,
        `# HELP saferoam_http_errors_total Total HTTP 5xx errors`,
        `# TYPE saferoam_http_errors_total counter`,
        `saferoam_http_errors_total{service="${svcLabel}",domain="${domLabel}"} ${errorsTotal}`,
        `# HELP saferoam_http_request_duration_ms_sum Cumulative HTTP request duration in ms`,
        `# TYPE saferoam_http_request_duration_ms_sum counter`,
        `saferoam_http_request_duration_ms_sum{service="${svcLabel}"} ${durationMsSum}`,
        `# HELP saferoam_process_uptime_seconds Service uptime in seconds`,
        `# TYPE saferoam_process_uptime_seconds gauge`,
        `saferoam_process_uptime_seconds{service="${svcLabel}"} ${Math.floor((Date.now() - startedAt) / 1000)}`,
        ...(config.customMetrics ? config.customMetrics() : []),
        '',
      ];
      res.end(lines.join('\n'));
      return;
    }

    const spanRoute = normalizeSpanRoute(pathname);
    const serverSpan = telemetry.startSpan(`${method} ${spanRoute}`, {
      parentTraceparent: inboundTraceparent,
      kind: 'SERVER',
      attributes: {
        'http.method': method,
        'http.route': spanRoute,
        'saferoam.service': config.serviceName,
        'saferoam.domain': config.domain,
        'saferoam.request_id': requestId,
      },
    });
    const spanTraceparent = serverSpan.traceparent;
    res.once('finish', () => {
      serverSpan.setAttribute('http.status_code', res.statusCode);
      serverSpan.setStatus(res.statusCode >= 500 ? 'ERROR' : 'OK');
      serverSpan.end();
    });

    const readJson = async <T = Record<string, unknown>>(): Promise<T> => {
      const chunks: Buffer[] = [];
      let total = 0;
      for await (const chunk of req) {
        const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
        total += buf.length;
        if (total > 262_144) throw new PayloadTooLargeError();
        chunks.push(buf);
      }
      if (!chunks.length) return {} as T;
      try {
        return JSON.parse(Buffer.concat(chunks).toString('utf8')) as T;
      } catch {
        throw new ValidationError('Invalid JSON request payload.');
      }
    };

    if (pathname.startsWith('/internal/')) {
      if (!verifyInternalServiceToken(req.headers, internalAuthSecret)) {
        const mapped = toErrorResponse(
          new ForbiddenError('Valid internal service authentication is required.'),
          requestId
        );
        sendJson(res, mapped.statusCode, mapped.body, requestId, spanTraceparent);
        return;
      }
    }

    const verifiedIdentity = verifyGatewayIdentityHeaders(req.headers, internalAuthSecret);

    const ctx: RouteContext = {
      req,
      res,
      method,
      pathname,
      query: parsedUrl.searchParams,
      requestId,
      traceparent: spanTraceparent,
      userId: verifiedIdentity?.userId ?? null,
      isAdmin: verifiedIdentity?.isAdmin ?? false,
      isDuress: verifiedIdentity?.isDuress ?? false,
      mfaVerified: verifiedIdentity?.mfaVerified ?? false,
      role: verifiedIdentity?.role || null,
      readJson,
      sendJson: (status, body) => sendJson(res, status, body, requestId, spanTraceparent),
    };

    void Promise.resolve(handleRoute(ctx))
      .then((handled) => {
        if (!handled && !res.writableEnded) {
          sendJson(
            res,
            404,
            { success: false, code: 'NOT_FOUND', message: `Not found: ${method} ${pathname}`, requestId },
            requestId,
            spanTraceparent
          );
        }
      })
      .catch((err) => {
        const mapped = toErrorResponse(err, requestId);
        if (err instanceof RateLimitError && !res.headersSent) {
          res.setHeader('Retry-After', String(err.retryAfterSeconds));
        }
        if (mapped.statusCode >= 500) {
          errorsTotal += 1;
          serverSpan.recordException(err);
          logger.error('Unhandled microservice request error', {
            requestId,
            method,
            pathname,
            code: mapped.body.code,
            error: err instanceof Error ? err.message : String(err),
          });
        }
        if (!res.writableEnded) {
          sendJson(res, mapped.statusCode, mapped.body, requestId, spanTraceparent);
        }
      });
  });

  const listen = async (port = config.port): Promise<number> => {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '0.0.0.0', () => {
        server.off('error', reject);
        resolve();
      });
    });
    const addr = server.address() as AddressInfo | null;
    const boundPort = addr?.port ?? port;
    logger.info('Microservice listening', { port: boundPort, version: config.version });
    return boundPort;
  };

  const stop = async (): Promise<void> => {
    shuttingDown = true;
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    if (config.onShutdown) {
      await config.onShutdown();
    }
    await telemetry.shutdown();
  };

  const start = () => {
    void listen(config.port);

    const shutdown = (signal: string) => {
      if (shuttingDown) return;
      shuttingDown = true;
      logger.info('Graceful shutdown initiated; failing readiness probe for drain', { signal });
      setTimeout(() => {
        void stop().then(() => {
          logger.info('HTTP server and dependencies closed cleanly');
          process.exit(0);
        });
      }, 2_000);
      setTimeout(() => process.exit(1), 15_000).unref();
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
  };

  return { server, logger, telemetry, listen, stop, start };
}
