/**
 * src/app.ts
 *
 * Express application factory — creates and returns a configured
 * Express app WITHOUT binding a port. Keeping the factory separate
 * from server.ts makes the app trivially testable with supertest.
 *
 * Middleware stack (order is intentional):
 *   1. Compression     — gzip responses (before heavy processing)
 *   2. Helmet          — security HTTP headers
 *   3. CORS            — explicit origin whitelist + credentials
 *   4. Cookie parser   — for httpOnly JWT refresh tokens
 *   5. Rate limiting   — reject early before parsing body
 *   6. Body parsers    — JSON (256 KB limit) + URL-encoded
 *   7. Trust proxy     — correct IP behind Railway/Render/Vercel
 *   8. Sanitization    — strip HTML from all inputs
 *   9. Observability   — request tracing
 *   10. Routes         — all domain routers via /api
 *   11. 404 handler    — catch-all for unmatched routes
 *   12. Error handler  — global 4-arg error middleware (last)
 */

import path from 'path';
import express, { type Application, type Request, type Response, type NextFunction } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import swaggerUi from 'swagger-ui-express';
import compression from 'compression';

import { env } from './config/env.js';
import { defaultLimiter } from './middleware/rateLimiter.js';
import { notFound } from './middleware/notFound.js';
import { errorHandler } from './middleware/errorHandler.js';
import { swaggerDocument } from './config/swagger.js';
import apiRouter      from './routes/index.js';
import internalRouter from './routes/internal.routes.js';
import { observabilityMiddleware } from './middleware/observability.middleware.js';
import { sanitizeMiddleware } from './middleware/sanitize.middleware.js';
import { getMetrics } from './utils/metrics.js';
import { csrfProtection } from './middleware/csrf.middleware.js';

export function createApp(): Application {
  const app = express();

  // ── 1. Response compression (gzip) ─────────────────────────
  // Must be before any routes to compress responses
  app.use(compression({
    filter: (req, res) => {
      // Don't compress if client doesn't accept gzip
      if (req.headers['x-no-compression']) {
        return false;
      }
      // Use compression for text-based responses
      const contentType = res.getHeader('Content-Type') as string;
      if (contentType && !contentType.startsWith('text/') && !contentType.includes('json')) {
        return false;
      }
      return compression.filter(req, res);
    },
    level: 6, // Balanced compression level
    threshold: 1024, // Only compress responses > 1KB
  }));

  // ── 2. Observability Middleware ─────────────────────────────
  app.use(observabilityMiddleware);

  // ── 3. Metrics Route ────────────────────────────────────────
  app.get('/metrics', getMetrics);

  // ── 4. Helmet ───────────────────────────────────────────────
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
          fontSrc: ["'self'", "https://fonts.gstatic.com"],
          imgSrc: ["'self'", "data:", "https:", "blob:"],
          connectSrc: ["'self'"],
          frameSrc: ["'none'"],
          objectSrc: ["'none'"],
          mediaSrc: ["'self'", "https:"],
        },
      },
      hsts: {
        maxAge: 31536000,
        includeSubDomains: true,
        preload: true,
      },
      frameguard: {
        action: 'deny',
      },
      referrerPolicy: {
        policy: 'strict-origin-when-cross-origin',
      },
      noSniff: true,
      xssFilter: true,
    })
  );

  // ── 5. XSS Protection (legacy browser) ─────────────────────
  app.use((_req, res, next) => {
    res.setHeader('X-XSS-Protection', '1; mode=block');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Permissions-Policy', 'geolocation=(self), microphone=(self)');
    next();
  });

  // ── 6. CORS ─────────────────────────────────────────────────
  // Architecture mandate: no wildcard origin — only PWA + Admin.
  // credentials:true is required for the httpOnly cookie exchange.
  app.use(
    cors({
      origin(origin, callback) {
        // Allow server-to-server / Postman / curl requests (no Origin header)
        if (origin === undefined) {
          callback(null, true);
          return;
        }
        if ((env.ALLOWED_ORIGINS as readonly string[]).includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new Error(`CORS: Origin "${origin}" is not allowed.`));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'X-Request-ID', 'X-Idempotency-Key'],
      exposedHeaders: ['X-Request-ID', 'X-Cache', 'X-RateLimit-Remaining', 'X-RateLimit-Reset', 'Deprecation', 'Sunset'],
      maxAge: 86400, // Cache preflight for 24 hours
    })
  );

  // ── 7. Cookie parser ────────────────────────────────────────
  // Required to read the httpOnly refresh-token cookie on /api/auth/refresh
  app.use(cookieParser());

  // ── 8. Rate limiting ────────────────────────────────────────
  app.use('/api', defaultLimiter);

  // ── 9. Body parsers ─────────────────────────────────────────
  app.use(express.json({
    limit: '256kb',
    verify: (req, _res, buffer) => {
      (req as Request & { rawBody?: Buffer }).rawBody = Buffer.from(buffer);
    },
  }));
  app.use(express.urlencoded({ extended: false, limit: '256kb' }));
  app.use('/api', csrfProtection);

  // ── 10. Input sanitization ──────────────────────────────────
  app.use(sanitizeMiddleware);

  // ── 11. Trust proxy ────────────────────────────────────────
  // '1' = trust exactly one proxy hop (Railway/Render reverse proxy).
  app.set('trust proxy', 1);

  // ── Serve static uploads and exports folders ────────────────
  const publicDir = path.resolve(__dirname, '../public');
  app.use('/uploads', express.static(path.join(publicDir, 'uploads'), {
    maxAge: '1d',
    etag: true,
  }));
  app.use('/exports', express.static(path.join(publicDir, 'exports'), {
    maxAge: '1h',
    etag: true,
  }));

  // ── Serve Swagger API Docs ──────────────────────────────────
  app.use(
    '/api-docs',
    (_req: Request, res: Response, next: NextFunction) => {
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; img-src 'self' data: https://validator.swagger.io; script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com;"
      );
      next();
    },
    swaggerUi.serve,
    swaggerUi.setup(swaggerDocument, {
      customSiteTitle: 'SafeRoam API Documentation',
      customCss: '.topbar { display: none }',
    })
  );

  // ── 12. Routes ───────────────────────────────────────────────
  app.use('/api/v1', apiRouter);
  app.use('/api', (_req, res, next) => {
    res.setHeader('Deprecation', 'true');
    res.setHeader('Sunset', 'Tue, 01 Dec 2026 00:00:00 GMT');
    next();
  }, apiRouter);

  // ── 13. Internal M2M routes (Java Anomaly Engine) ────────────
  // Mounted at /internal — separate from /api.
  // HMAC-SHA256 authentication is enforced inside internalRouter.
  app.use('/internal', internalRouter);

  // ── 14. 404 ──────────────────────────────────────────────────
  app.use(notFound);

  // ── 15. Global error handler (must be last) ──────────────────
  app.use(errorHandler);

  return app;
}
