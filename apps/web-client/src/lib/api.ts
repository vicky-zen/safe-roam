import { getPqcState } from './quantumCrypto';
import { clearQueuedPings } from './pingQueue';

const rawApiBase = import.meta.env.VITE_API_URL;
const configuredApiBase =
  !rawApiBase || rawApiBase.includes('api.saferoam.app') ? '/api' : rawApiBase;
const API_BASE = configuredApiBase.replace(/\/$/, '');
let csrfToken: string | null = null;
let refreshing: Promise<boolean> | null = null;

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function ensureCsrf(): Promise<string> {
  if (csrfToken) return csrfToken;
  const response = await fetch(`${API_BASE}/auth/csrf`, { credentials: 'include' });
  if (!response.ok) throw new ApiError(response.status, 'Unable to establish a secure session.');
  const json = await response.json() as { data?: { csrfToken?: string } };
  csrfToken = json.data?.csrfToken ?? null;
  if (!csrfToken) throw new Error('CSRF token was not returned by the API.');
  return csrfToken;
}

async function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      const token = await ensureCsrf();
      const response = await fetch(`${API_BASE}/auth/refresh`, { method: 'POST', credentials: 'include', headers: { 'x-csrf-token': token } });
      return response.ok;
    } finally { refreshing = null; }
  })();
  return refreshing;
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
    if (await refreshSession()) return api<T>(path, init, false);
  }
  const body = response.status === 204 ? null : await response.json().catch(() => null) as { data?: T; message?: string } | null;
  if (!response.ok) throw new ApiError(response.status, body?.message ?? `Request failed (${response.status}).`);
  return (body?.data ?? body) as T;
}

export async function login(email: string, password: string): Promise<void> {
  csrfToken = null;
  await api('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }, false);
}

export async function logout(): Promise<void> {
  await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
  await clearQueuedPings();
  csrfToken = null;
}
