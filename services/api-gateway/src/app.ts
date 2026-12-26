import crypto from 'node:crypto';
import http from 'node:http';
import { Transform, type TransformCallback } from 'node:stream';
import {
  applyApiSecurityHeaders,
  CircuitBreaker,
  CircuitOpenError,
  closeRedisClient,
  createMicroserviceServer,
  createRedisClient,
  ForbiddenError,
  GATEWAY_IDENTITY_HEADERS,
  isAdminRole,
  MAX_EVIDENCE_UPLOAD_BYTES,
  MfaRequiredError,
  parseCookies,
  PayloadTooLargeError,
  RateLimitError,
  RedisSlidingWindowRateLimiter,
  resolveInternalServiceSecret,
  resolveRedisOutageMode,
  resolveRequiredSecret,
  ServiceUnavailableError,
  signGatewayIdentityHeaders,
  SlidingWindowRateLimiter,
  timingSafeEqualString,
  UpstreamTimeoutError,
  verifySignedSessionToken,
  withRetry,
  type RateLimiter,
  type RedisOutageMode,
  type RedisScriptExecutor,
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
  readonly signingSecret?: string;
  readonly internalAuthSecret?: string;
  readonly allowedOrigins?: readonly string[];
  readonly upstreams?: Partial<UpstreamRegistry>;
  readonly rateLimiter?: RateLimiter;
  readonly redis?: RedisScriptExecutor;
  readonly redisUrl?: string | null;
  readonly redisOutageMode?: RedisOutageMode;
  readonly now?: () => number;
  readonly upstreamTimeoutMs?: number;
  readonly circuitFailureThreshold?: number;
  readonly circuitResetTimeoutMs?: number;
  readonly maxBodyBytes?: number;
}

interface BufferedResponse {
  statusCode: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

const DEFAULT_MAX_BODY_BYTES = 262_144; // 256 KiB
const MULTIPART_HEADER_OVERHEAD_BYTES = 64 * 1024; // 64 KiB envelope overhead for multipart boundaries

async function readIncomingBody(req: http.IncomingMessage, maxBytes: number): Promise<Buffer> {
  const declaredLen = Number(req.headers['content-length'] ?? 0);
  if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
    req.resume();
    throw new PayloadTooLargeError(`Request body exceeds limit of ${maxBytes} bytes.`);
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
    total += buf.length;
    if (total > maxBytes) {
      req.resume();
      throw new PayloadTooLargeError(`Request body exceeds limit of ${maxBytes} bytes.`);
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

function forwardStreamingHttpCall(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  method: string,
  upstreamBase: string,
  forwardPath: string,
  headers: Record<string, string | string[] | undefined>,
  options: {
    readonly streamRequestBody: boolean;
    readonly maxRequestBytes: number;
    readonly timeoutMs: number;
    readonly requestId: string;
    readonly traceparent: string;
  }
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (options.streamRequestBody) {
      const declaredLen = Number(req.headers['content-length'] ?? 0);
      if (Number.isFinite(declaredLen) && declaredLen > options.maxRequestBytes) {
        req.resume();
        reject(new PayloadTooLargeError(`Request body exceeds limit of ${options.maxRequestBytes} bytes.`));
        return;
      }
    }

    const targetUrl = new URL(forwardPath, upstreamBase);
    const sanitizedHeaders: Record<string, string | string[]> = {};
    for (const [k, v] of Object.entries(headers)) {
      const lower = k.toLowerCase();
      if (v !== undefined && lower !== 'host' && lower !== 'connection') {
        sanitizedHeaders[k] = v;
      }
    }
    sanitizedHeaders.host = targetUrl.host;

    let settled = false;
    const finish = (err?: unknown) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve();
    };

    const proxyReq = http.request(
      {
        protocol: targetUrl.protocol,
        hostname: targetUrl.hostname,
        port: targetUrl.port,
        path: `${targetUrl.pathname}${targetUrl.search}`,
        method,
        headers: sanitizedHeaders,
        timeout: options.timeoutMs,
      },
      (proxyRes) => {
        const statusCode = proxyRes.statusCode ?? 502;
        if (statusCode >= 502 && statusCode <= 504 && !res.headersSent) {
          proxyRes.resume();
          finish(new ServiceUnavailableError(`Upstream returned HTTP ${statusCode}`));
          return;
        }
        for (const [k, v] of Object.entries(proxyRes.headers)) {
          if (v !== undefined && k.toLowerCase() !== 'transfer-encoding') {
            res.setHeader(k, v);
          }
        }
        applyApiSecurityHeaders(res);
        res.setHeader('X-Request-ID', options.requestId);
        res.setHeader('traceparent', options.traceparent);
        res.statusCode = statusCode;

        proxyRes.on('error', (err) => {
          if (!res.headersSent) {
            finish(new ServiceUnavailableError(err.message));
          } else {
            res.destroy(err);
            finish();
          }
        });
        res.on('finish', () => finish());
        res.on('close', () => finish());
        proxyRes.pipe(res);
      }
    );

    proxyReq.on('error', (err) => {
      if (settled) return;
      finish(new ServiceUnavailableError(err.message));
    });
    proxyReq.on('timeout', () => {
      proxyReq.destroy();
      finish(new UpstreamTimeoutError(forwardPath, options.timeoutMs));
    });

    if (options.streamRequestBody) {
      let streamedBytes = 0;
      const limitGuard = new Transform({
        transform(chunk: Buffer, _encoding: BufferEncoding, callback: TransformCallback) {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          streamedBytes += buf.length;
          if (streamedBytes > options.maxRequestBytes) {
            callback(
              new PayloadTooLargeError(`Request body exceeds limit of ${options.maxRequestBytes} bytes.`)
            );
            return;
          }
          callback(null, buf);
        },
      });
      limitGuard.on('error', (err) => {
        req.unpipe(limitGuard);
        req.resume();
        proxyReq.destroy();
        finish(err);
      });
      req.on('error', (err) => {
        proxyReq.destroy();
        finish(err);
      });
      req.pipe(limitGuard).pipe(proxyReq);
    } else {
      proxyReq.end();
    }
  });
}

function extractClientToken(
  headers: http.IncomingHttpHeaders,
  cookies: Record<string, string>
): string | null {
  if (cookies.sr_access) return cookies.sr_access;
  const auth = typeof headers.authorization === 'string' ? headers.authorization : '';
  if (auth.startsWith('Bearer ')) {
    const token = auth.slice('Bearer '.length).trim();
    return token || null;
  }
  return null;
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
  const signingSecret = resolveRequiredSecret('JWT_SIGNING_SECRET', {
    explicitValue: options.signingSecret,
  });
  const internalAuthSecret = resolveInternalServiceSecret(options.internalAuthSecret);
  const defaultMaxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;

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

  const rateLimitMax = parseInt(process.env.RATE_LIMIT_MAX ?? '120', 10);
  const rateLimitWindowMs = parseInt(process.env.RATE_LIMIT_WINDOW_MS ?? '60000', 10);
  const redisOutageMode = options.redisOutageMode ?? resolveRedisOutageMode();
  const clockNow = options.now ?? (() => Date.now());
  const configuredRedisUrl =
    options.redisUrl !== undefined ? (options.redisUrl ?? '').trim() : (process.env.REDIS_URL ?? '').trim();

  let ownedRedisClient: RedisScriptExecutor | null = null;
  let redisRateLimiter: RedisSlidingWindowRateLimiter | null = null;
  let lastRateLimitWarnAt = 0;

  let rateLimiter: RateLimiter;
  if (options.rateLimiter) {
    rateLimiter = options.rateLimiter;
  } else if (options.redis || configuredRedisUrl) {
    const redisClient =
      options.redis ??
      (ownedRedisClient = createRedisClient(configuredRedisUrl, {
        connectionName: 'api-gateway',
      }));
    redisRateLimiter = new RedisSlidingWindowRateLimiter(redisClient, rateLimitMax, rateLimitWindowMs, {
      now: clockNow,
      outageMode: redisOutageMode,
      onDegraded: (err, mode) => {
        const now = Date.now();
        if (now - lastRateLimitWarnAt >= 5000) {
          lastRateLimitWarnAt = now;
          app.logger.warn('Redis rate limiter degraded; applying outage policy', {
            mode,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      },
    });
    rateLimiter = redisRateLimiter;
  } else {
    if (process.env.NODE_ENV?.trim().toLowerCase() === 'production') {
      throw new Error(
        'Missing required REDIS_URL in production environment. Distributed rate limiting requires Redis outside development and test modes.'
      );
    }
    rateLimiter = new SlidingWindowRateLimiter(rateLimitMax, rateLimitWindowMs, clockNow);
  }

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
      internalAuthSecret,
      onShutdown: async () => {
        if (ownedRedisClient) {
          await closeRedisClient(ownedRedisClient);
        }
      },
      customMetrics: () => {
        const lines = [
          `# HELP saferoam_circuit_breaker_open 1 if upstream circuit breaker is OPEN, 0 otherwise`,
          `# TYPE saferoam_circuit_breaker_open gauge`,
        ];
        for (const [name, breaker] of Object.entries(breakers)) {
          const val = breaker.getState() === 'OPEN' ? 1 : 0;
          lines.push(`saferoam_circuit_breaker_open{upstream="${name}"} ${val}`);
        }
        if (redisRateLimiter) {
          const stats = redisRateLimiter.getStats();
          lines.push(
            `# HELP saferoam_redis_available 1 if Redis backend is reachable, 0 otherwise`,
            `# TYPE saferoam_redis_available gauge`,
            `saferoam_redis_available{service="api-gateway"} ${stats.redisHealthy ? 1 : 0}`,
            `# HELP saferoam_rate_limiter_redis_errors_total Redis errors encountered by the gateway rate limiter`,
            `# TYPE saferoam_rate_limiter_redis_errors_total counter`,
            `saferoam_rate_limiter_redis_errors_total ${stats.redisErrorsTotal}`,
            `# HELP saferoam_rate_limiter_degraded_total Rate-limit checks handled by Redis outage policy`,
            `# TYPE saferoam_rate_limiter_degraded_total counter`,
            `saferoam_rate_limiter_degraded_total{mode="${stats.mode}"} ${stats.degradedOperationsTotal}`
          );
        }
        return lines;
      },
    },
    async (ctx) => {
      const origin = ctx.req.headers.origin;
      ctx.res.setHeader('Vary', 'Origin');
      if (origin && allowedOrigins.has(origin)) {
        ctx.res.setHeader('Access-Control-Allow-Origin', origin);
        ctx.res.setHeader('Access-Control-Allow-Credentials', 'true');
        ctx.res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
        ctx.res.setHeader(
          'Access-Control-Allow-Headers',
          'Content-Type,X-CSRF-Token,X-Request-ID,X-Idempotency-Key,Authorization,X-SafeRoam-Client,X-SafeRoam-PQC-Key-Id,X-SafeRoam-Cipher,X-File-Name'
        );
        ctx.res.setHeader(
          'Access-Control-Expose-Headers',
          'Content-Disposition,X-Evidence-SHA256,X-SafeRoam-Cipher,X-SafeRoam-PQC-Key-Id,X-RateLimit-Remaining,X-RateLimit-Reset,X-RateLimit-Degraded,Retry-After'
        );
      }

      if (ctx.method === 'OPTIONS') {
        applyApiSecurityHeaders(ctx.res);
        ctx.res.statusCode = 204;
        ctx.res.end();
        return true;
      }

      if (ctx.method === 'GET' && ctx.pathname === '/health/upstreams') {
        ctx.sendJson(200, {
          success: true,
          data: {
            ...Object.fromEntries(
              Object.entries(breakers).map(([name, breaker]) => [name, breaker.getSnapshot()])
            ),
            ...(redisRateLimiter ? { rateLimiter: redisRateLimiter.getStats() } : {}),
          },
        });
        return true;
      }

      const clientIp =
        (ctx.req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ||
        ctx.req.socket.remoteAddress ||
        'unknown';

      const isManualSosRequest =
        ctx.method === 'POST' && /^\/api(?:\/v1)?\/sessions\/[^/]+\/sos$/.test(ctx.pathname);

      if (!isManualSosRequest) {
        const limit = await rateLimiter.consume(clientIp);
        ctx.res.setHeader('X-RateLimit-Remaining', String(limit.remaining));
        ctx.res.setHeader('X-RateLimit-Reset', String(Math.ceil(limit.resetAtMs / 1000)));
        if (limit.degraded) {
          ctx.res.setHeader('X-RateLimit-Degraded', 'true');
        }
        if (!limit.allowed) {
          const retryAfter = Math.max(1, Math.ceil((limit.resetAtMs - clockNow()) / 1000));
          ctx.res.setHeader('Retry-After', String(retryAfter));
          throw new RateLimitError('Too many requests. Please slow down.', retryAfter);
        }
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

      // Never expose internal microservice routes externally through the gateway
      if (apiPath.startsWith('/internal/') || apiPath === '/internal') {
        throw new ForbiddenError('Internal service endpoints are not publicly accessible.');
      }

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

      const cookies = parseCookies(ctx.req.headers.cookie);
      const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(ctx.method);

      // Strict Origin allowlist verification on cross-origin mutations
      if (isMutation && origin && !allowedOrigins.has(origin)) {
        throw new ForbiddenError('Untrusted request origin.');
      }

      // True double-submit CSRF enforcement on browser mutations.
      // Native Android clients skip cookie CSRF when no browser cookies are attached;
      // external provider webhooks authenticate via HMAC/shared-secret in alerting-service.
      const hasCookieHeader = Boolean(ctx.req.headers.cookie && ctx.req.headers.cookie.trim().length > 0);
      const isNativeTokenClient = ctx.req.headers['x-saferoam-client'] === 'android' && !hasCookieHeader;
      const isSignedProviderWebhook =
        ctx.method === 'POST' &&
        (apiPath === '/notifications/webhooks/twilio' || apiPath === '/notifications/webhooks/sendgrid');
      if (isMutation && !isNativeTokenClient && !isSignedProviderWebhook && !apiPath.startsWith('/auth/csrf')) {
        const headerCsrf = ctx.req.headers['x-csrf-token'];
        const cookieCsrf = cookies.sr_csrf;
        if (
          typeof headerCsrf !== 'string' ||
          typeof cookieCsrf !== 'string' ||
          headerCsrf.length < 16 ||
          cookieCsrf.length < 16 ||
          !timingSafeEqualString(headerCsrf, cookieCsrf)
        ) {
          throw new ForbiddenError('Missing or invalid CSRF token.');
        }
      }

      const route = resolveUpstreamRoute(apiPath, upstreams);
      if (!route) return false;

      const isEvidenceUpload = ctx.method === 'POST' && apiPath === '/evidence/upload';
      const isEvidenceDownload =
        ctx.method === 'GET' && /^\/evidence\/[^/]+\/download$/.test(apiPath);
      const isMultipartUpload =
        isEvidenceUpload &&
        String(ctx.req.headers['content-type'] ?? '')
          .toLowerCase()
          .startsWith('multipart/form-data');
      const maxBytes = isEvidenceUpload
        ? MAX_EVIDENCE_UPLOAD_BYTES + (isMultipartUpload ? MULTIPART_HEADER_OVERHEAD_BYTES : 0)
        : defaultMaxBodyBytes;

      const search = ctx.query.toString() ? `?${ctx.query.toString()}` : '';
      const breaker = breakers[route.upstream];

      // Strip ALL untrusted client-supplied identity and internal headers before proxying
      const upstreamHeaders: Record<string, string | string[] | undefined> = {};
      const strippedSet = new Set<string>(GATEWAY_IDENTITY_HEADERS);
      for (const [k, v] of Object.entries(ctx.req.headers)) {
        if (!strippedSet.has(k.toLowerCase())) {
          upstreamHeaders[k] = v;
        }
      }

      // Cryptographically verify client session token and mint HMAC-signed gateway identity headers
      const clientToken = extractClientToken(ctx.req.headers, cookies);
      const verifiedClaims = clientToken ? verifySignedSessionToken(clientToken, signingSecret) : null;
      const isPublicAdminAuthRoute =
        apiPath === '/admin/login' ||
        apiPath === '/admin/logout' ||
        apiPath === '/admin/forgot-password';
      const isAdminRoute = (apiPath === '/admin' || apiPath.startsWith('/admin/')) && !isPublicAdminAuthRoute;
      if (verifiedClaims) {
        const role = verifiedClaims.role ?? (verifiedClaims.isAdmin ? 'admin' : 'user');
        const isAdmin = Boolean(verifiedClaims.isAdmin || isAdminRole(role));
        const mfaVerified = Boolean(verifiedClaims.mfaVerified) && !Boolean(verifiedClaims.isDuress);
        if (isAdminRoute && isAdmin && !mfaVerified) {
          throw new MfaRequiredError(
            'Multi-factor authentication is required for administrator access.',
            403,
            { mfaRequired: true }
          );
        }
        const signedIdentity = signGatewayIdentityHeaders(
          {
            userId: verifiedClaims.sub,
            isAdmin,
            isDuress: Boolean(verifiedClaims.isDuress),
            mfaVerified,
            role,
          },
          internalAuthSecret
        );
        Object.assign(upstreamHeaders, signedIdentity);
      }

      upstreamHeaders['x-request-id'] = ctx.requestId;
      upstreamHeaders.traceparent = ctx.traceparent;
      upstreamHeaders['x-forwarded-for'] = clientIp;
      if (!upstreamHeaders['x-forwarded-host'] && ctx.req.headers.host) {
        upstreamHeaders['x-forwarded-host'] = ctx.req.headers.host;
      }
      if (!upstreamHeaders['x-forwarded-proto']) {
        upstreamHeaders['x-forwarded-proto'] = 'http';
      }
      upstreamHeaders['x-forwarded-path'] = ctx.req.url ?? ctx.pathname;

      if (isEvidenceUpload || isEvidenceDownload) {
        await breaker.execute(() =>
          forwardStreamingHttpCall(
            ctx.req,
            ctx.res,
            ctx.method,
            route.target,
            `${route.forwardPath}${search}`,
            upstreamHeaders,
            {
              streamRequestBody: isEvidenceUpload,
              maxRequestBytes: maxBytes,
              timeoutMs: Math.max(upstreamTimeoutMs, 60_000),
              requestId: ctx.requestId,
              traceparent: ctx.traceparent,
            }
          )
        );
        return true;
      }

      const body = isMutation ? await readIncomingBody(ctx.req, maxBytes) : Buffer.alloc(0);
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
      applyApiSecurityHeaders(ctx.res);
      ctx.res.setHeader('X-Request-ID', ctx.requestId);
      ctx.res.setHeader('traceparent', ctx.traceparent);
      ctx.res.statusCode = upstreamRes.statusCode;
      ctx.res.end(upstreamRes.body);
      return true;
    }
  );

  return { ...app, breakers, rateLimiter, redisRateLimiter };
}
