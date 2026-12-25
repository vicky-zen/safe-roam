import {
  ConflictError,
  ForbiddenError,
  MfaRequiredError,
  NotFoundError,
  RateLimitError,
  resolveInternalServiceSecret,
  ServiceUnavailableError,
  UnauthorizedError,
  ValidationError,
} from '@saferoam/contracts';

export interface OperationsUpstreamRegistry {
  readonly identity?: string;
  readonly journey?: string;
  readonly alerting?: string;
  readonly community?: string;
  readonly evidence?: string;
}

export interface UpstreamCallOptions {
  readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  readonly path: string;
  readonly body?: unknown;
  readonly actorId?: string | null;
  readonly clientIp?: string | null;
  readonly traceparent?: string;
}

export interface UpstreamEnvelope<T = unknown> {
  readonly success: boolean;
  readonly data?: T;
  readonly meta?: Record<string, unknown>;
  readonly message?: string;
  readonly error?: string;
  readonly details?: Record<string, unknown>;
}

const DEFAULT_TIMEOUT_MS = 8_000;

function mapUpstreamError(status: number, payload: UpstreamEnvelope | null, fallbackMsg: string): Error {
  const msg = payload?.message || payload?.error || fallbackMsg;
  const details = payload?.details;
  switch (status) {
    case 400:
      return new ValidationError(msg, details);
    case 401:
      if (details?.mfaRequired) {
        return new MfaRequiredError(msg, 401, details);
      }
      return new UnauthorizedError(msg);
    case 403:
      if (details?.mfaRequired || details?.mfaEnrollmentRequired) {
        return new MfaRequiredError(msg, 403, details);
      }
      return new ForbiddenError(msg);
    case 404:
      return new NotFoundError(msg);
    case 409:
      return new ConflictError(msg, details);
    case 429: {
      const retryAfter =
        typeof details?.retryAfterSeconds === 'number' ? details.retryAfterSeconds : 60;
      return new RateLimitError(msg, retryAfter);
    }
    default:
      return new ServiceUnavailableError(msg);
  }
}

export class OperationsUpstreamClients {
  private readonly registry: OperationsUpstreamRegistry;
  private readonly internalAuthSecret: string;
  private readonly timeoutMs: number;

  constructor(
    registry: OperationsUpstreamRegistry = {},
    options: { readonly internalAuthSecret?: string; readonly timeoutMs?: number } = {}
  ) {
    this.registry = {
      identity: (registry.identity ?? process.env.IDENTITY_SERVICE_URL ?? '').trim() || undefined,
      journey: (registry.journey ?? process.env.JOURNEY_SERVICE_URL ?? '').trim() || undefined,
      alerting: (registry.alerting ?? process.env.ALERTING_SERVICE_URL ?? '').trim() || undefined,
      community: (registry.community ?? process.env.COMMUNITY_SERVICE_URL ?? '').trim() || undefined,
      evidence: (registry.evidence ?? process.env.EVIDENCE_SERVICE_URL ?? '').trim() || undefined,
    };
    this.internalAuthSecret = resolveInternalServiceSecret(options.internalAuthSecret);
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  public hasService(name: keyof OperationsUpstreamRegistry): boolean {
    return Boolean(this.registry[name]);
  }

  public async call<T = unknown>(
    service: keyof OperationsUpstreamRegistry,
    opts: UpstreamCallOptions
  ): Promise<UpstreamEnvelope<T>> {
    const baseUrl = this.registry[service];
    if (!baseUrl) {
      throw new ServiceUnavailableError(`Upstream ${service}-service URL is not configured.`);
    }

    const url = `${baseUrl.replace(/\/+$/, '')}${opts.path}`;
    const headers: Record<string, string> = {
      accept: 'application/json',
      'x-saferoam-internal-token': this.internalAuthSecret,
    };
    if (opts.actorId) {
      headers['x-saferoam-actor-id'] = opts.actorId;
    }
    if (opts.clientIp) {
      headers['x-forwarded-for'] = opts.clientIp;
    }
    if (opts.traceparent) {
      headers.traceparent = opts.traceparent;
    }
    if (opts.body !== undefined) {
      headers['content-type'] = 'application/json';
    }

    let response: Response;
    try {
      response = await fetch(url, {
        method: opts.method,
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw new ServiceUnavailableError(
        `Unable to reach ${service}-service: ${err instanceof Error ? err.message : String(err)}`
      );
    }

    const text = await response.text();
    let parsed: UpstreamEnvelope<T> | null = null;
    if (text) {
      try {
        parsed = JSON.parse(text) as UpstreamEnvelope<T>;
      } catch {
        parsed = null;
      }
    }

    if (!response.ok) {
      throw mapUpstreamError(
        response.status,
        parsed,
        `${service}-service request failed (${response.status}).`
      );
    }

    return parsed ?? { success: true };
  }

  public async lookupUsersByIds(
    userIds: readonly string[],
    traceparent?: string
  ): Promise<
    Map<string, { id: string; name: string; email: string; role: string; isSuspended: boolean }>
  > {
    const map = new Map<
      string,
      { id: string; name: string; email: string; role: string; isSuspended: boolean }
    >();
    const unique = [...new Set(userIds.filter(Boolean))].slice(0, 100);
    if (unique.length === 0 || !this.registry.identity) {
      return map;
    }
    try {
      const res = await this.call<
        Array<{ id: string; name: string; email: string; role: string; isSuspended?: boolean }>
      >('identity', {
        method: 'GET',
        path: `/internal/v1/admin/users/lookup?ids=${encodeURIComponent(unique.join(','))}`,
        traceparent,
      });
      for (const user of res.data ?? []) {
        map.set(user.id, {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          isSuspended: Boolean(user.isSuspended),
        });
      }
    } catch {
      // Enrichment lookup is best-effort only; never return fake names.
    }
    return map;
  }
}
