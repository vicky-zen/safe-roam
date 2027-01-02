import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, Router } from '@angular/router';
import { provideHttpClient, withInterceptors, HttpInterceptorFn, HttpErrorResponse } from '@angular/common/http';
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

type RefreshOutcome = 'ok' | 'unauthorized' | 'transient';
let adminRefreshPromise: Promise<RefreshOutcome> | null = null;

async function fetchCsrfToken(): Promise<string> {
  const response = await fetch(apiUrl('/api/v1/auth/csrf'), { credentials: 'include' });
  if (!response.ok) throw new Error('Unable to establish CSRF protection.');
  return (await response.json()).data.csrfToken as string;
}

export async function refreshAdminSession(): Promise<RefreshOutcome> {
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
  const adminService = inject(AdminService);
  const router = inject(Router);
  const canonicalUrl = req.url.startsWith('/api/') && !req.url.startsWith('/api/v1/') ? req.url.replace('/api/', '/api/v1/') : req.url;
  const url = canonicalUrl.startsWith('/') ? apiUrl(canonicalUrl) : canonicalUrl;
  const mutation = !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase());
  const send = (csrf?: string) => next(req.clone({ url, withCredentials: true, setHeaders: csrf ? { 'X-CSRF-Token': csrf } : {} }));
  const dispatch = () =>
    mutation
      ? from(fetchCsrfToken()).pipe(switchMap(token => send(token)))
      : send();
  return dispatch().pipe(
    catchError((error: any) => {
      if (error instanceof HttpErrorResponse && error.status === 401 && !isNonRefreshableAdminUrl(url)) {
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
