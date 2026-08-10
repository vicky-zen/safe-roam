/**
 * src/types/common/index.ts
 *
 * Backend-only Express type utilities.
 *
 * Key export: TypedRequest<P, ResBody, ReqBody, Query>
 *   — a strict alias for Express Request with all 4 generics explicit
 *     so every controller has zero untyped req.body/params/query access.
 *
 * Usage in controllers:
 *
 *   import type { TypedRequest } from '../types/common/index.js';
 *   import type { LoginRequest, LoginResponseData } from '@saferoam/shared';
 *   import type { SuccessResponse, EmptyParams, EmptyQuery } from '@saferoam/shared';
 *
 *   async function login(
 *     req: TypedRequest<EmptyParams, SuccessResponse<LoginResponseData>, LoginRequest, EmptyQuery>,
 *     res: Response,
 *     next: NextFunction
 *   ): Promise<void> {
 *     const { email, password } = req.body;  // ← fully typed, no ['x']
 *   }
 */

import type { Request } from 'express';

// ── Core Express typed request alias ────────────────────────────

export type TypedRequest<
  Params  = Record<string, string>,
  ResBody = unknown,
  ReqBody = unknown,
  Query   = Record<string, string | string[] | undefined>,
> = Request<Params, ResBody, ReqBody, Query & { [key: string]: string | string[] | undefined }>;

// ── HTTP error helpers ─────────────────────────────────────────

export interface HttpError extends Error {
  status: number;
}

export function makeHttpError(status: number, message: string): HttpError {
  return Object.assign(new Error(message), { status }) as HttpError;
}

// ── Pagination ─────────────────────────────────────────────────

export interface ParsedPagination {
  page:  number;
  limit: number;
  skip:  number;
}

export function parsePagination(
  page?:    string | string[],
  limit?:   string | string[],
  maxLimit = 100
): ParsedPagination {
  const pStr = Array.isArray(page) ? page[0] : page;
  const lStr = Array.isArray(limit) ? limit[0] : limit;
  const p = Math.max(1, parseInt(pStr  ?? '1',  10) || 1);
  const l = Math.min(maxLimit, Math.max(1, parseInt(lStr ?? '20', 10) || 20));
  return { page: p, limit: l, skip: (p - 1) * l };
}

// ── UUID validation ────────────────────────────────────────────

export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUUID(value: string): boolean {
  return uuidPattern.test(value);
}

export function assertValidUUID(value: string, fieldName = 'id'): void {
  if (!isValidUUID(value)) {
    throw makeHttpError(400, `Invalid UUID for field '${fieldName}': "${value}"`);
  }
}

// ── requireUserId factory ─────────────────────────────────────

import type { Request as ExpressRequest } from 'express';

export function requireUserId(req: ExpressRequest): string {
  const id = req.user?.id;
  if (!id) throw makeHttpError(401, 'Unauthorized.');
  return id;
}
