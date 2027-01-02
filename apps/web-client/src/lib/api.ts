import { getPqcState, resetPqcSession } from './quantumCrypto';
import { clearOfflineQueue } from './pingQueue';

const rawApiBase = import.meta.env.VITE_API_URL;
const configuredApiBase =
  !rawApiBase || rawApiBase.includes('api.saferoam.app') ? '/api' : rawApiBase;
const API_BASE = configuredApiBase.replace(/\/$/, '');
type RefreshOutcome = 'ok' | 'unauthorized' | 'transient';
let csrfToken: string | null = null;
let csrfPromise: Promise<string> | null = null;
let refreshing: Promise<RefreshOutcome> | null = null;

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public details?: Record<string, unknown>
  ) {
    super(message);
  }
}

export function setCsrfToken(token: string | null): void {
  csrfToken = token;
}

if (typeof window !== 'undefined') {
  window.addEventListener('saferoam:csrf-updated', (event: Event) => {
    const token = (event as CustomEvent<{ csrfToken?: string }>).detail?.csrfToken;
    if (typeof token === 'string' && token) {
      csrfToken = token;
    }
  });
}

export async function ensureCsrf(): Promise<string> {
  if (csrfToken) return csrfToken;
  csrfPromise ??= (async () => {
    try {
      const response = await fetch(`${API_BASE}/auth/csrf`, { credentials: 'include' });
      if (!response.ok) throw new ApiError(response.status, 'Unable to establish a secure session.');
      const json = (await response.json()) as { data?: { csrfToken?: string } };
      csrfToken = json.data?.csrfToken ?? null;
      if (!csrfToken) throw new Error('CSRF token was not returned by the API.');
      return csrfToken;
    } finally {
      csrfPromise = null;
    }
  })();
  return csrfPromise;
}

async function refreshSession(): Promise<RefreshOutcome> {
  refreshing ??= (async (): Promise<RefreshOutcome> => {
    try {
      const attempt = async (retryCsrf: boolean): Promise<RefreshOutcome> => {
        const token = await ensureCsrf();
        const response = await fetch(`${API_BASE}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'x-csrf-token': token },
        });
        if (response.ok) return 'ok';
        if (response.status === 403 && retryCsrf) {
          const body = (await response.json().catch(() => null)) as { code?: string; message?: string } | null;
          if (body?.code === 'CSRF_INVALID' || body?.code === 'CSRF_ERROR' || /csrf/i.test(body?.message ?? '')) {
            csrfToken = null;
            return attempt(false);
          }
        }
        if (response.status === 401 || response.status === 403) return 'unauthorized';
        return 'transient';
      };
      return await attempt(true);
    } catch {
      return 'transient';
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export interface CursorPageMeta {
  limit: number;
  nextCursor: string | null;
  hasMore: boolean;
  total?: number;
}

export interface CursorPageResponse<T> {
  data: T[];
  meta: CursorPageMeta;
}

export async function api<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase();
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData)) headers.set('content-type', 'application/json');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) headers.set('x-csrf-token', await ensureCsrf());
  const pqc = getPqcState();
  if (pqc.status === 'active' && pqc.keyId) {
    headers.set('x-saferoam-pqc-key-id', pqc.keyId);
    headers.set('x-saferoam-cipher', pqc.mode);
  }
  const response = await fetch(`${API_BASE}${path}`, { ...init, headers, credentials: 'include' });
  if (response.status === 401 && retry && !path.startsWith('/auth/')) {
    const refreshOutcome = await refreshSession();
    if (refreshOutcome === 'ok') return api<T>(path, init, false);
    if (refreshOutcome === 'transient') {
      throw new ApiError(503, 'Session refresh temporarily unavailable.', 'REFRESH_UNAVAILABLE');
    }
  }
  const body =
    response.status === 204
      ? null
      : (await response.json().catch(() => null)) as {
          data?: T;
          message?: string;
          code?: string;
          details?: Record<string, unknown>;
        } | null;
  if (
    response.status === 403 &&
    retry &&
    !['GET', 'HEAD', 'OPTIONS'].includes(method) &&
    (body?.code === 'CSRF_INVALID' || body?.code === 'CSRF_ERROR' || /csrf/i.test(body?.message ?? ''))
  ) {
    csrfToken = null;
    await ensureCsrf();
    return api<T>(path, init, false);
  }
  if (!response.ok) {
    throw new ApiError(
      response.status,
      body?.message ?? `Request failed (${response.status}).`,
      body?.code,
      body?.details
    );
  }
  return (body !== null && typeof body === 'object' && 'data' in body ? body.data : body) as T;
}

export async function apiPage<T>(path: string, init: RequestInit = {}, retry = true): Promise<CursorPageResponse<T>> {
  const method = (init.method ?? 'GET').toUpperCase();
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData)) headers.set('content-type', 'application/json');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) headers.set('x-csrf-token', await ensureCsrf());
  const pqc = getPqcState();
  if (pqc.status === 'active' && pqc.keyId) {
    headers.set('x-saferoam-pqc-key-id', pqc.keyId);
    headers.set('x-saferoam-cipher', pqc.mode);
  }
  const response = await fetch(`${API_BASE}${path}`, { ...init, headers, credentials: 'include' });
  if (response.status === 401 && retry && !path.startsWith('/auth/')) {
    const refreshOutcome = await refreshSession();
    if (refreshOutcome === 'ok') return apiPage<T>(path, init, false);
    if (refreshOutcome === 'transient') {
      throw new ApiError(503, 'Session refresh temporarily unavailable.', 'REFRESH_UNAVAILABLE');
    }
  }
  const body = response.status === 204
    ? null
    : await response.json().catch(() => null) as {
        data?: T[];
        meta?: Partial<CursorPageMeta>;
        message?: string;
        code?: string;
        details?: Record<string, unknown>;
      } | null;
  if (
    response.status === 403 &&
    retry &&
    !['GET', 'HEAD', 'OPTIONS'].includes(method) &&
    (body?.code === 'CSRF_INVALID' || body?.code === 'CSRF_ERROR' || /csrf/i.test(body?.message ?? ''))
  ) {
    csrfToken = null;
    await ensureCsrf();
    return apiPage<T>(path, init, false);
  }
  if (!response.ok) {
    throw new ApiError(
      response.status,
      body?.message ?? `Request failed (${response.status}).`,
      body?.code,
      body?.details
    );
  }
  const items = Array.isArray(body?.data) ? body.data : [];
  return {
    data: items,
    meta: {
      limit: typeof body?.meta?.limit === 'number' ? body.meta.limit : items.length,
      nextCursor: typeof body?.meta?.nextCursor === 'string' ? body.meta.nextCursor : null,
      hasMore: Boolean(body?.meta?.hasMore),
      ...(typeof body?.meta?.total === 'number' ? { total: body.meta.total } : {}),
    },
  };
}

export async function login(
  email: string,
  password: string,
  mfa?: { totpCode?: string; recoveryCode?: string }
): Promise<{ deletionCanceled?: boolean }> {
  csrfToken = null;
  const payload: Record<string, string> = { email, password };
  if (mfa?.totpCode) payload.totpCode = mfa.totpCode;
  if (mfa?.recoveryCode) payload.recoveryCode = mfa.recoveryCode;
  const result = await api<{ deletionCanceled?: boolean }>(
    '/auth/login',
    { method: 'POST', body: JSON.stringify(payload) },
    false
  );
  return { deletionCanceled: Boolean(result?.deletionCanceled) };
}

const PENDING_LOGOUT_REVOKE_KEY = 'sr_pending_logout_revoke';

async function clearAuthenticatedCaches(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((k) => /api|auth|user|session|data/i.test(k))
        .map((k) => caches.delete(k).catch(() => false))
    );
  } catch {
    // Ignore cache API errors
  }
}

export async function retryPendingLogoutRevoke(): Promise<void> {
  if (typeof localStorage === 'undefined') return;
  if (localStorage.getItem(PENDING_LOGOUT_REVOKE_KEY) !== '1') return;
  try {
    await api('/auth/logout', { method: 'POST' }, false);
    localStorage.removeItem(PENDING_LOGOUT_REVOKE_KEY);
  } catch {
    // Keep flag set until online/reachable
  }
}

export async function logout(options: { discardQueue?: boolean } = {}): Promise<void> {
  let serverRevoked = false;
  try {
    await api('/auth/logout', { method: 'POST' }, false);
    serverRevoked = true;
  } catch {
    // Offline or unreachable — queue server revoke retry when back online
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(PENDING_LOGOUT_REVOKE_KEY, '1');
      } catch {
        // Ignore storage errors
      }
    }
  }
  if (serverRevoked && typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(PENDING_LOGOUT_REVOKE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
  if (options.discardQueue) {
    await clearOfflineQueue();
  }
  await clearAuthenticatedCaches();
  if (typeof document !== 'undefined') {
    document.cookie = 'sr_csrf=; Path=/; Max-Age=0; SameSite=Strict';
  }
  resetPqcSession();
  csrfToken = null;
}
