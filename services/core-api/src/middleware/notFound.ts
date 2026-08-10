/**
 * src/middleware/notFound.ts
 *
 * 404 handler — mounted AFTER all routes.
 * Always returns JSON so API clients receive a parseable response.
 */

import type { Request, Response } from 'express';

export function notFound(req: Request, res: Response): void {
  res.status(404).json({
    success: false,
    error: `Route not found: ${req.method} ${req.originalUrl}`,
  });
}
