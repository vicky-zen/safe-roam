import type { Request, Response, NextFunction, RequestHandler } from 'express';
import crypto from 'crypto';
import { loggerMiddleware } from '../utils/logger.js';
import { metricsMiddleware } from '../utils/metrics.js';

export function requestInterceptor(req: Request, res: Response, next: NextFunction): void {
  // 1. Assign or generate request ID
  const requestId = (req.headers['x-request-id'] || req.id || crypto.randomUUID()) as string;
  req.id = requestId;
  res.setHeader('X-Request-ID', requestId);

  // 2. Intercept res.json to enforce standard envelope
  const originalJson = res.json;
  res.json = function (body: any) {
    if (res.headersSent) {
      return this;
    }

    let formattedBody = body;
    if (body && typeof body === 'object') {
      const isEnvelope = 'success' in body && ('data' in body || 'error' in body);
      if (!isEnvelope) {
        formattedBody = {
          success: res.statusCode >= 200 && res.statusCode < 300,
          data: body,
          meta: {},
          requestId,
        };
      } else {
        if (!('requestId' in body)) {
          body.requestId = requestId;
        }
        if (!('meta' in body)) {
          body.meta = {};
        }
      }
    } else {
      formattedBody = {
        success: res.statusCode >= 200 && res.statusCode < 300,
        data: body,
        meta: {},
        requestId,
      };
    }

    return originalJson.call(this, formattedBody);
  };

  next();
}

export const observabilityMiddleware: RequestHandler[] = [
  requestInterceptor,
  loggerMiddleware as any,
  metricsMiddleware,
];
