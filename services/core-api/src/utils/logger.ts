import pino from 'pino';
import pinoHttp from 'pino-http';
import type { Request, Response } from 'express';
import { env } from '../config/env.js';

// Base Pino logger configuration
export const logger = pino({
  level: env.isDev ? 'debug' : 'info',
  formatters: {
    level: (label) => ({ level: label.toUpperCase() }),
  },
  timestamp: pino.stdTimeFunctions.isoTime,
});

// Express middleware for logging requests
export const loggerMiddleware: any = pinoHttp({
  logger,
  // Custom request identifier
  genReqId: (req: Request) => {
    return req.headers['x-request-id'] || req.id || crypto.randomUUID();
  },
  // Custom request details to log
  customProps: (req: Request) => {
    return {
      userId: req.user?.id || req.admin?.id || 'anonymous',
      ip: req.ip || req.socket.remoteAddress || 'unknown',
    };
  },
  // Customize log serializer for success
  customSuccessMessage: (req: Request, res: Response, responseTime: number) => {
    return `${req.method} ${req.originalUrl} completed in ${responseTime}ms with status ${res.statusCode}`;
  },
  // Customize log serializer for error
  customErrorMessage: (req: Request, res: Response, err: Error) => {
    return `${req.method} ${req.originalUrl} failed with status ${res.statusCode}: ${err.message}`;
  },
  // Format serializers
  serializers: {
    req: (req) => ({
      method: req.method,
      url: req.url,
      headers: env.isDev ? req.headers : { host: req.headers.host }, // omit headers in production
    }),
    res: (res) => ({
      statusCode: res.statusCode,
    }),
  },
});
