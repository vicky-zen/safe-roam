/**
 * packages/shared/src/types/common.ts
 *
 * Universal API response contracts shared between the Node.js backend
 * and the React PWA.
 *
 * IMPORTANT: param interfaces use `readonly [key: string]: string` (not `undefined`)
 * to satisfy Express's ParamsDictionary index signature constraint.
 */

// ── Core response shapes ────────────────────────────────────────

export interface SuccessResponse<T = void> {
  readonly success: true;
  readonly status: number;
  readonly data: T;
  readonly message?: string;
}

export interface ErrorResponse {
  readonly success: false;
  readonly status: number;
  readonly message: string;
  readonly errors: Record<string, string[]> | null;
}

export type ApiResponse<T> = SuccessResponse<T> | ErrorResponse;

// ── Pagination ──────────────────────────────────────────────────

export interface PaginationQuery {
  readonly page?:  string;
  readonly limit?: string;
  readonly [key: string]: string | string[] | undefined;
}

export interface PaginationMeta {
  readonly total: number;
  readonly page:  number;
  readonly limit: number;
  readonly pages: number;
}

export interface PaginatedResponse<T> {
  readonly success: true;
  readonly status: number;
  readonly data:    readonly T[];
  readonly meta:    PaginationMeta;
}

// ── Request param shapes ────────────────────────────────────────
// Index signature `[key: string]: string` is REQUIRED to satisfy
// Express's ParamsDictionary type when using TypedRequest<Params, ...>.

export interface EmptyParams {
  readonly [key: string]: string;
}

export interface EmptyQuery {
  readonly [key: string]: string | string[] | undefined;
}

export interface UUIDParams {
  readonly id: string;
  readonly [key: string]: string;
}

export interface TokenParams {
  readonly token: string;
  readonly [key: string]: string;
}

// ── Primitive helpers ───────────────────────────────────────────

export type Nullable<T>         = T | null;
export type Optional<T>         = T | undefined;
export type NullableOptional<T> = T | null | undefined;

/** ISO 8601 date-time string */
export type ISODateString = string;

/** UUID v4 string */
export type UUID = string;
