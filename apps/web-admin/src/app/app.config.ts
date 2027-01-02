import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, Router } from '@angular/router';
import { provideHttpClient, withInterceptors, HttpInterceptorFn, HttpErrorResponse } from '@angular/common/http';
import { IS_BACKGROUND_REQUEST } from './core/http-context';
export { IS_BACKGROUND_REQUEST } from './core/http-context';
import { inject } from '@angular/core';
import { AdminService } from './services/admin.service';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { providePrimeNG } from 'primeng/config';
import Aura from '@primeuix/themes/aura';
import { MessageService, ConfirmationService } from 'primeng/api';
import { catchError, switchMap } from 'rxjs/operators';
import { from, throwError } from 'rxjs';

import { routes } from './app.routes';
import { apiUrl } from './core/api-origin';

export const ADMIN_IDLE_TIMEOUT_MS = 30 * 60 * 1000;

type RefreshOutcome = 'ok' | 'unauthorized' | 'transient';
let adminRefreshPromise: Promise<RefreshOutcome> | null = null;
let lastAdminActivityMs = Date.now();
let activityListenersInstalled = false;

export function recordAdminUserActivity(nowMs = Date.now()): void {
  lastAdminActivityMs = nowMs;
}

export function getLastAdminUserActivity(): number {
  return lastAdminActivityMs;
}

export function isAdminIdle(nowMs = Date.now()): boolean {
  return nowMs - lastAdminActivityMs > ADMIN_IDLE_TIMEOUT_MS;
}

function ensureAdminActivityListeners(): void {
  if (activityListenersInstalled || typeof window === 'undefined') return;
  activityListenersInstalled = true;
  const handler = () => recordAdminUserActivity();
  for (const evt of ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const) {
    window.addEventListener(evt, handler, { passive: true });
  }
}

async function fetchCsrfToken(): Promise<string> {
  const response = await fetch(apiUrl('/api/v1/auth/csrf'), { credentials: 'include' });
  if (!response.ok) throw new Error('Unable to establish CSRF protection.');
  return (await response.json()).data.csrfToken as string;
}

export async function refreshAdminSession(nowMs = Date.now()): Promise<RefreshOutcome> {
  if (isAdminIdle(nowMs)) {
    return 'unauthorized';
  }
  adminRefreshPromise ??= (async (): Promise<RefreshOutcome> => {
    try {
      const attempt = async (retryCsrf: boolean): Promise<RefreshOutcome> => {
        const csrfToken = await fetchCsrfToken();
        const response = await fetch(apiUrl('/api/v1/admin/refresh'), {
          method: 'POST',
          credentials: 'include',
          headers: { 'X-CSRF-Token': csrfToken },
        });
        if (response.ok) return 'ok';
        if (response.status === 403 && retryCsrf) {
          const body = (await response.json().catch(() => null)) as { code?: string; message?: string } | null;
          if (body?.code === 'CSRF_INVALID' || body?.code === 'CSRF_ERROR' || /csrf/i.test(body?.message ?? '')) {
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
      adminRefreshPromise = null;
    }
  })();
  return adminRefreshPromise;
}

function isNonRefreshableAdminUrl(url: string): boolean {
  return (
    url.includes('/api/v1/auth/') ||
    url.includes('/api/v1/admin/login') ||
    url.includes('/api/v1/admin/refresh') ||
    url.includes('/api/v1/admin/logout') ||
    url.includes('/api/v1/admin/forgot-password')
  );
}

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  ensureAdminActivityListeners();
  const adminService = inject(AdminService);
  const router = inject(Router);
  const canonicalUrl = req.url.startsWith('/api/') && !req.url.startsWith('/api/v1/') ? req.url.replace('/api/', '/api/v1/') : req.url;
  const url = canonicalUrl.startsWith('/') ? apiUrl(canonicalUrl) : canonicalUrl;
  const mutation = !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase());
  const isBackground = req.context.get(IS_BACKGROUND_REQUEST);
  const send = (csrf?: string) => next(req.clone({ url, withCredentials: true, setHeaders: csrf ? { 'X-CSRF-Token': csrf } : {} }));
  const dispatch = () =>
    mutation
      ? from(fetchCsrfToken()).pipe(switchMap(token => send(token)))
      : send();
  return dispatch().pipe(
    catchError((error: any) => {
      if (error instanceof HttpErrorResponse && error.status === 401 && !isNonRefreshableAdminUrl(url)) {
        // Automatic background/socket refreshes must never keep an idle admin session alive.
        if (isBackground || isAdminIdle()) {
          if (isAdminIdle()) {
            adminService.clearSession();
            router.navigate(['/login']);
          }
          return throwError(() => error);
        }
        return from(refreshAdminSession()).pipe(
          switchMap(outcome => {
            if (outcome === 'ok') {
              return dispatch();
            }
            if (outcome === 'unauthorized') {
              adminService.clearSession();
              router.navigate(['/login']);
            }
            return throwError(() => error);
          })
        );
      }
      return throwError(() => error);
    })
  );
};

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    provideHttpClient(withInterceptors([authInterceptor])),
    provideAnimationsAsync(),
    providePrimeNG({
      theme: {
        preset: Aura,
        options: {
          darkModeSelector: false || 'none'
        }
      }
    }),
    MessageService,
    ConfirmationService
  ]
};
