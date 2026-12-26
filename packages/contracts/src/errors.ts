export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'MFA_REQUIRED'
  | 'PQC_REQUIRED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'GONE'
  | 'RATE_LIMITED'
  | 'PAYLOAD_TOO_LARGE'
  | 'CIRCUIT_OPEN'
  | 'UPSTREAM_TIMEOUT'
  | 'BAD_GATEWAY'
  | 'SERVICE_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export class DomainError extends Error {
  public readonly statusCode: number;
  public readonly code: ErrorCode;
  public readonly details?: Record<string, unknown>;
  public readonly isOperational: boolean;

  constructor(
    message: string,
    statusCode: number,
    code: ErrorCode,
    details?: Record<string, unknown>,
    isOperational = true
  ) {
    super(message);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = isOperational;
    Error.captureStackTrace?.(this, new.target);
  }
}

export class ValidationError extends DomainError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, 400, 'VALIDATION_ERROR', details);
  }
}

export class UnauthorizedError extends DomainError {
  constructor(message = 'Authentication required.') {
    super(message, 401, 'UNAUTHORIZED');
  }
}

export class MfaRequiredError extends DomainError {
  constructor(
    message = 'Multi-factor authentication code required.',
    statusCode: 401 | 403 = 401,
    details: Record<string, unknown> = { mfaRequired: true }
  ) {
    super(message, statusCode, 'MFA_REQUIRED', details);
  }
}

export class PqcRequiredError extends DomainError {
  constructor(
    message = 'Post-quantum ML-KEM encryption is required for this evidence submission.',
    statusCode: 400 | 403 = 403,
    details: Record<string, unknown> = { pqcRequired: true }
  ) {
    super(message, statusCode, 'PQC_REQUIRED', details);
  }
}

export class ForbiddenError extends DomainError {
  constructor(message = 'You do not have permission to perform this action.') {
    super(message, 403, 'FORBIDDEN');
  }
}

export class NotFoundError extends DomainError {
  constructor(message = 'Requested resource was not found.') {
    super(message, 404, 'NOT_FOUND');
  }
}

export class ConflictError extends DomainError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, 409, 'CONFLICT', details);
  }
}

export class GoneError extends DomainError {
  constructor(message = 'Requested resource is no longer available.', details?: Record<string, unknown>) {
    super(message, 410, 'GONE', details);
  }
}

export class RateLimitError extends DomainError {
  public readonly retryAfterSeconds: number;

  constructor(message = 'Too many requests. Please slow down.', retryAfterSeconds = 60) {
    super(message, 429, 'RATE_LIMITED', { retryAfterSeconds });
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class PayloadTooLargeError extends DomainError {
  constructor(message = 'Request payload exceeds maximum allowed size.') {
    super(message, 413, 'PAYLOAD_TOO_LARGE');
  }
}

export class CircuitOpenError extends DomainError {
  constructor(circuitName: string) {
    super(`Upstream circuit '${circuitName}' is open; failing fast.`, 503, 'CIRCUIT_OPEN', {
      circuitName,
    });
  }
}

export class UpstreamTimeoutError extends DomainError {
  constructor(operation: string, timeoutMs: number) {
    super(`Operation '${operation}' timed out after ${timeoutMs}ms.`, 504, 'UPSTREAM_TIMEOUT', {
      operation,
      timeoutMs,
    });
  }
}

export class BadGatewayError extends DomainError {
  constructor(message = 'Upstream service returned an invalid response.') {
    super(message, 502, 'BAD_GATEWAY');
  }
}

export class ServiceUnavailableError extends DomainError {
  constructor(message = 'Upstream service temporarily unavailable.') {
    super(message, 503, 'SERVICE_UNAVAILABLE');
  }
}

export interface StandardizedErrorResponse {
  success: false;
  code: ErrorCode;
  message: string;
  requestId: string;
  details?: Record<string, unknown>;
}

export function toErrorResponse(
  err: unknown,
  requestId: string
): { statusCode: number; body: StandardizedErrorResponse; isOperational: boolean } {
  if (err instanceof DomainError) {
    return {
      statusCode: err.statusCode,
      isOperational: err.isOperational,
      body: {
        success: false,
        code: err.code,
        message: err.message,
        requestId,
        ...(err.details ? { details: err.details } : {}),
      },
    };
  }
  return {
    statusCode: 500,
    isOperational: false,
    body: {
      success: false,
      code: 'INTERNAL_ERROR',
      message: 'Internal service error',
      requestId,
    },
  };
}
