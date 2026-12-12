import crypto from 'node:crypto';
import http from 'node:http';
import {
  CircuitBreaker,
  CircuitOpenError,
  createMicroserviceServer,
  ForbiddenError,
  RateLimitError,
  ServiceUnavailableError,
  SlidingWindowRateLimiter,
  UpstreamTimeoutError,
  withRetry,
  type RateLimiter,
} from '@saferoam/contracts';
import {
  CLIENT_CONFIG,
  DEFAULT_UPSTREAMS,
  resolveUpstreamRoute,
  type UpstreamName,
  type UpstreamRegistry,
} from './routing.js';

export interface ApiGatewayOptions {
  readonly port?: number;
  readonly version?: string;
  readonly allowedOrigins?: readonly string[];
  readonly upstreams?: Partial<UpstreamRegistry>;
  readonly rateLimiter?: RateLimiter;
  readonly upstreamTimeoutMs?: number;
  readonly circuitFailureThreshold?: number;
  readonly circuitResetTimeoutMs?: number;
}

interface BufferedResponse {
  statusCode: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

async function readIncomingBody(req: http.IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks);
}

function forwardHttpCall(
  method: string,
  upstreamBase: string,
  forwardPath: string,
  headers: Record<string, string | string[] | undefined>,
  body: Buffer,
  timeoutMs: number
): Promise<BufferedResponse> {
  return new Promise((resolve, reject) => {
    const targetUrl = new URL(forwardPath, upstreamBase);
    const sanitizedHeaders: Record<string, string | string[]> = {};
    for (const [k, v] of Object.entries(headers)) {
      if (v !== undefined && k.toLowerCase() !== 'host' && k.toLowerCase() !== 'content-length') {
        sanitizedHeaders[k] = v;
      }
    }
    sanitizedHeaders.host = targetUrl.host;
    if (body.length > 0) {
      sanitizedHeaders['content-length'] = String(body.length);
    }

    const proxyReq = http.request(
      {
        protocol: targetUrl.protocol,
        hostname: targetUrl.hostname,
        port: targetUrl.port,
        path: `${targetUrl.pathname}${targetUrl.search}`,
        method,
        headers: sanitizedHeaders,
        timeout: timeoutMs,
      },
      (proxyRes) => {
        const resChunks: Buffer[] = [];
        proxyRes.on('data', (chunk) => resChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        proxyRes.on('end', () => {
          const statusCode = proxyRes.statusCode ?? 502;
          if (statusCode >= 502 && statusCode <= 504) {
            reject(new ServiceUnavailableError(`Upstream returned HTTP ${statusCode}`));
            return;
          }
          resolve({
            statusCode,
            headers: proxyRes.headers,
            body: Buffer.concat(resChunks),
          });
        });
      }
    );

    proxyReq.on('error', (err) => reject(new ServiceUnavailableError(err.message)));
    proxyReq.on('timeout', () => {
      proxyReq.destroy();
      reject(new UpstreamTimeoutError(forwardPath, timeoutMs));
    });

    if (body.length > 0) {
      proxyReq.write(body);
    }
    proxyReq.end();
  });
}

export function createApiGatewayApp(options: ApiGatewayOptions = {}) {
  const port = options.port ?? parseInt(process.env.PORT ?? '4000', 10);
  const version = options.version ?? process.env.APP_VERSION ?? '2.0.0';
  const upstreamTimeoutMs = options.upstreamTimeoutMs ?? parseInt(process.env.UPSTREAM_TIMEOUT_MS ?? '10000', 10);

  const allowedOrigins = new Set(
    options.allowedOrigins ??
      (process.env.ALLOWED_ORIGINS ?? 'http://localhost:3000,http://localhost:5173,http://localhost:4200')
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean)
  );

  const upstreams: UpstreamRegistry = {
    ...DEFAULT_UPSTREAMS,
    ...options.upstreams,
  };

  const rateLimiter =
    options.rateLimiter ??
    new SlidingWindowRateLimiter(
      parseInt(process.env.RATE_LIMIT_MAX ?? '120', 10),
      parseInt(process.env.RATE_LIMIT_WINDOW_MS ?? '60000', 10)
    );

  const breakers: Record<UpstreamName, CircuitBreaker> = {
    identity: new CircuitBreaker({
      name: 'identity-service',
      failureThreshold: options.circuitFailureThreshold ?? 5,
      resetTimeoutMs: options.circuitResetTimeoutMs ?? 15_000,
    }),
    journey: new CircuitBreaker({
      name: 'journey-service',
      failureThreshold: options.circuitFailureThreshold ?? 5,
      resetTimeoutMs: options.circuitResetTimeoutMs ?? 15_000,
    }),
    alerting: new CircuitBreaker({
      name: 'alerting-service',
      failureThreshold: options.circuitFailureThreshold ?? 5,
      resetTimeoutMs: options.circuitResetTimeoutMs ?? 15_000,
    }),
    community: new CircuitBreaker({
      name: 'community-service',
      failureThreshold: options.circuitFailureThreshold ?? 5,
      resetTimeoutMs: options.circuitResetTimeoutMs ?? 15_000,
    }),
    evidence: new CircuitBreaker({
      name: 'evidence-service',
      failureThreshold: options.circuitFailureThreshold ?? 5,
      resetTimeoutMs: options.circuitResetTimeoutMs ?? 15_000,
    }),
    operations: new CircuitBreaker({
      name: 'operations-service',
      failureThreshold: options.circuitFailureThreshold ?? 5,
      resetTimeoutMs: options.circuitResetTimeoutMs ?? 15_000,
    }),
  };

  const app = createMicroserviceServer(
    {
      serviceName: 'api-gateway',
      domain: 'edge',
      port,
      version,
      customMetrics: () => {
        const lines = [
          `# HELP saferoam_circuit_breaker_open 1 if upstream circuit breaker is OPEN, 0 otherwise`,
          `# TYPE saferoam_circuit_breaker_open gauge`,
        ];
        for (const [name, breaker] of Object.entries(breakers)) {
          const val = breaker.getState() === 'OPEN' ? 1 : 0;
          lines.push(`saferoam_circuit_breaker_open{upstream="${name}"} ${val}`);
        }
        return lines;
      },
    },
    async (ctx) => {
      const origin = ctx.req.headers.origin;
      if (origin && allowedOrigins.has(origin)) {
        ctx.res.setHeader('Access-Control-Allow-Origin', origin);
        ctx.res.setHeader('Access-Control-Allow-Credentials', 'true');
        ctx.res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
        ctx.res.setHeader(
          'Access-Control-Allow-Headers',
          'Content-Type,X-CSRF-Token,X-Request-ID,X-Idempotency-Key,Authorization'
        );
      }

      if (ctx.method === 'OPTIONS') {
        ctx.res.statusCode = 204;
        ctx.res.end();
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/health/upstreams') {
        ctx.sendJson(200, {
          success: true,
          data: Object.fromEntries(
            Object.entries(breakers).map(([name, breaker]) => [name, breaker.getSnapshot()])
          ),
        });
        return true;
      }

      const clientIp =
        (ctx.req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ||
        ctx.req.socket.remoteAddress ||
        'unknown';

      const limit = await rateLimiter.consume(clientIp);
      ctx.res.setHeader('X-RateLimit-Remaining', String(limit.remaining));
      ctx.res.setHeader('X-RateLimit-Reset', String(Math.ceil(limit.resetAtMs / 1000)));
      if (!limit.allowed) {
        const retryAfter = Math.max(1, Math.ceil((limit.resetAtMs - Date.now()) / 1000));
        ctx.res.setHeader('Retry-After', String(retryAfter));
        throw new RateLimitError('Too many requests. Please slow down.', retryAfter);
      }

      // Normalize /api/v1 and deprecated /api alias
      let apiPath: string | null = null;
      if (ctx.pathname.startsWith('/api/v1/')) {
        apiPath = ctx.pathname.slice('/api/v1'.length);
      } else if (ctx.pathname.startsWith('/api/')) {
        ctx.res.setHeader('Deprecation', 'true');
        ctx.res.setHeader('Sunset', 'Tue, 01 Dec 2026 00:00:00 GMT');
        apiPath = ctx.pathname.slice('/api'.length);
      }

      if (!apiPath) return false;

      if (ctx.method === 'GET' && apiPath === '/config/client') {
        ctx.sendJson(200, { success: true, status: 200, data: CLIENT_CONFIG });
        return true;
      }

      if (ctx.method === 'GET' && apiPath === '/auth/csrf') {
        const csrfToken = crypto.randomBytes(24).toString('hex');
        ctx.res.setHeader('Set-Cookie', `sr_csrf=${csrfToken}; Path=/; SameSite=Strict; Secure`);
        ctx.sendJson(200, { success: true, status: 200, data: { csrfToken } });
        return true;
      }

      // Double-submit CSRF enforcement on browser mutations
      const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(ctx.method);
      const isNativeClient = ctx.req.headers['x-saferoam-client'] === 'android';
      if (isMutation && !isNativeClient && !apiPath.startsWith('/auth/csrf')) {
        const headerCsrf = ctx.req.headers['x-csrf-token'];
        if (typeof headerCsrf !== 'string' || headerCsrf.length < 16) {
          throw new ForbiddenError('Missing or invalid CSRF token.');
        }
      }

      const route = resolveUpstreamRoute(apiPath, upstreams);
      if (!route) return false;

      const body = isMutation ? await readIncomingBody(ctx.req) : Buffer.alloc(0);
      const search = ctx.query.toString() ? `?${ctx.query.toString()}` : '';
      const breaker = breakers[route.upstream];

      const upstreamHeaders: Record<string, string | string[] | undefined> = {
        ...ctx.req.headers,
        'x-request-id': ctx.requestId,
        traceparent: ctx.traceparent,
        'x-forwarded-for': clientIp,
      };

      const isIdempotentRead = ctx.method === 'GET' || ctx.method === 'HEAD';

      const upstreamRes = await breaker.execute(() =>
        withRetry(
          () =>
            forwardHttpCall(
              ctx.method,
              route.target,
              `${route.forwardPath}${search}`,
              upstreamHeaders,
              body,
              upstreamTimeoutMs
            ),
          {
            maxAttempts: isIdempotentRead ? 2 : 1,
            baseDelayMs: 60,
            maxDelayMs: 300,
            isRetryable: (err) => isIdempotentRead && !(err instanceof CircuitOpenError),
          }
        )
      );

      for (const [k, v] of Object.entries(upstreamRes.headers)) {
        if (v !== undefined && k.toLowerCase() !== 'transfer-encoding') {
          ctx.res.setHeader(k, v);
        }
      }
      ctx.res.setHeader('X-Request-ID', ctx.requestId);
      ctx.res.setHeader('traceparent', ctx.traceparent);
      ctx.res.statusCode = upstreamRes.statusCode;
      ctx.res.end(upstreamRes.body);
      return true;
    }
  );

  return { ...app, breakers };
}
