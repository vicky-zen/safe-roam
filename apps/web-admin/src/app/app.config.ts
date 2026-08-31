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

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const adminService = inject(AdminService);
  const router = inject(Router);
  const canonicalUrl = req.url.startsWith('/api/') && !req.url.startsWith('/api/v1/') ? req.url.replace('/api/', '/api/v1/') : req.url;
  const url = canonicalUrl.startsWith('/') ? apiUrl(canonicalUrl) : canonicalUrl;
  const mutation = !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase());
  const send = (csrf?: string) => next(req.clone({ url, withCredentials: true, setHeaders: csrf ? { 'X-CSRF-Token': csrf } : {} }));
  const request$ = mutation && adminService.isAuthenticated()
    ? from(fetch(apiUrl('/api/v1/auth/csrf'), { credentials: 'include' }).then(async response => {
        if (!response.ok) throw new Error('Unable to establish CSRF protection.');
        return (await response.json()).data.csrfToken as string;
      })).pipe(switchMap(token => send(token)))
    : send();
  return request$.pipe(
    catchError((error: any) => {
      if (error instanceof HttpErrorResponse) {
        if (error.status === 401) {
          adminService.clearSession();
          router.navigate(['/login']);
        }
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
