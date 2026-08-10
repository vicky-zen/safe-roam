import client from 'prom-client';
import type { Request, Response, NextFunction } from 'express';

// Enable default metrics collection
client.collectDefaultMetrics({ register: client.register });

// 1. API Latency Histogram
export const httpRequestDurationMicroseconds = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'Duration of HTTP requests in seconds',
  labelNames: ['method', 'route', 'code'],
  buckets: [0.1, 0.3, 0.5, 0.7, 1, 3, 5, 10],
});

// 2. Auth Failures Counter
export const authFailuresCounter = new client.Counter({
  name: 'auth_failures_total',
  help: 'Total number of failed authentication attempts',
  labelNames: ['type', 'reason'], // type: 'user' | 'admin', reason: 'password_invalid' | 'user_suspended' etc
});

// 3. Database Query Duration Histogram
export const dbQueryDurationHistogram = new client.Histogram({
  name: 'db_query_duration_seconds',
  help: 'Duration of database queries in seconds',
  labelNames: ['operation', 'entity'],
  buckets: [0.01, 0.05, 0.1, 0.3, 0.5, 1, 3],
});

// 4. Redis Operations Latency Histogram
export const redisDurationHistogram = new client.Histogram({
  name: 'redis_operation_duration_seconds',
  help: 'Duration of Redis operations in seconds',
  labelNames: ['command', 'status'],
  buckets: [0.001, 0.005, 0.01, 0.05, 0.1, 0.5],
});

// Middleware to track HTTP metrics
export function metricsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const end = httpRequestDurationMicroseconds.startTimer();
  res.on('finish', () => {
    const route = req.route ? req.route.path : req.originalUrl;
    end({
      method: req.method,
      route,
      code: res.statusCode.toString(),
    });
  });
  next();
}

// Endpoint to expose metrics
export async function getMetrics(_req: Request, res: Response): Promise<void> {
  res.set('Content-Type', client.register.contentType);
  res.send(await client.register.metrics());
}
