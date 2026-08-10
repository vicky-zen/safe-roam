import type { Request, Response, NextFunction } from 'express';
import sanitizeHtml from 'sanitize-html';

const sanitizeOptions = {
  allowedTags: [], // Strip all HTML tags
  allowedAttributes: {},
};

function sanitizeValue(val: unknown): unknown {
  if (typeof val === 'string') {
    return sanitizeHtml(val, sanitizeOptions).trim();
  }
  if (val !== null && typeof val === 'object') {
    if (Array.isArray(val)) {
      return val.map(sanitizeValue);
    }
    const sanitizedObj: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val)) {
      sanitizedObj[k] = sanitizeValue(v);
    }
    return sanitizedObj;
  }
  return val;
}

export function sanitizeMiddleware(req: Request, _res: Response, next: NextFunction): void {
  if (req.body) {
    req.body = sanitizeValue(req.body);
  }
  if (req.query) {
    Object.assign(req.query, sanitizeValue(req.query) as any);
  }
  if (req.params) {
    Object.assign(req.params, sanitizeValue(req.params) as any);
  }
  next();
}
