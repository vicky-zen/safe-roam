import { HttpContext, HttpErrorResponse, HttpHandlerFn, HttpRequest, HttpResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { firstValueFrom, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ADMIN_IDLE_TIMEOUT_MS, authInterceptor, IS_BACKGROUND_REQUEST, recordAdminUserActivity } from './app.config';
import { AdminService } from './services/admin.service';

describe('authInterceptor', () => {
  let adminMock: { clearSession: ReturnType<typeof vi.fn> };
  let routerMock: { navigate: ReturnType<typeof vi.fn> };
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    adminMock = { clearSession: vi.fn() };
    routerMock = { navigate: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        { provide: AdminService, useValue: adminMock },
        { provide: Router, useValue: routerMock },
      ],
    });
    fetchSpy = vi.spyOn(globalThis, 'fetch');
    recordAdminUserActivity(Date.now());
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  it('refreshes once via /api/v1/admin/refresh and retries on 401', async () => {
    fetchSpy
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { csrfToken: 'csrf-1' } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { expiresIn: 900 } }), { status: 200 }));

    let calls = 0;
    const next: HttpHandlerFn = () => {
      calls += 1;
      if (calls === 1) {
        return throwError(() => new HttpErrorResponse({ status: 401, statusText: 'Unauthorized' }));
      }
      return of(new HttpResponse({ status: 200, body: { ok: true } }));
    };

    const req = new HttpRequest('GET', '/api/v1/admin/session');
    const res = await firstValueFrom(TestBed.runInInjectionContext(() => authInterceptor(req, next)));
    expect(res).toBeInstanceOf(HttpResponse);
    expect(calls).toBe(2);
    expect(adminMock.clearSession).not.toHaveBeenCalled();
    expect(routerMock.navigate).not.toHaveBeenCalled();
  });

  it('does NOT log out when refresh fails with 5xx', async () => {
    fetchSpy
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { csrfToken: 'csrf-1' } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Internal Server Error' }), { status: 503 }));

    const next: HttpHandlerFn = () =>
      throwError(() => new HttpErrorResponse({ status: 401, statusText: 'Unauthorized' }));

    const req = new HttpRequest('GET', '/api/v1/admin/session');
    await expect(
      firstValueFrom(TestBed.runInInjectionContext(() => authInterceptor(req, next)))
    ).rejects.toBeInstanceOf(HttpErrorResponse);
    expect(adminMock.clearSession).not.toHaveBeenCalled();
    expect(routerMock.navigate).not.toHaveBeenCalled();
  });

  it('does NOT log out when refresh fails with a network error', async () => {
    fetchSpy.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    const next: HttpHandlerFn = () =>
      throwError(() => new HttpErrorResponse({ status: 401, statusText: 'Unauthorized' }));

    const req = new HttpRequest('GET', '/api/v1/admin/session');
    await expect(
      firstValueFrom(TestBed.runInInjectionContext(() => authInterceptor(req, next)))
    ).rejects.toBeInstanceOf(HttpErrorResponse);
    expect(adminMock.clearSession).not.toHaveBeenCalled();
    expect(routerMock.navigate).not.toHaveBeenCalled();
  });

  it('clears session and redirects to /login when refresh returns 401', async () => {
    fetchSpy
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { csrfToken: 'csrf-1' } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'Refresh expired' }), { status: 401 }));

    const next: HttpHandlerFn = () =>
      throwError(() => new HttpErrorResponse({ status: 401, statusText: 'Unauthorized' }));

    const req = new HttpRequest('GET', '/api/v1/admin/session');
    await expect(
      firstValueFrom(TestBed.runInInjectionContext(() => authInterceptor(req, next)))
    ).rejects.toBeInstanceOf(HttpErrorResponse);
    expect(adminMock.clearSession).toHaveBeenCalledTimes(1);
    expect(routerMock.navigate).toHaveBeenCalledWith(['/login']);
  });

  it('does NOT refresh on 401 for automatic background/socket requests', async () => {
    const next: HttpHandlerFn = () =>
      throwError(() => new HttpErrorResponse({ status: 401, statusText: 'Unauthorized' }));

    const req = new HttpRequest('GET', '/api/v1/admin/operations/live', {
      context: new HttpContext().set(IS_BACKGROUND_REQUEST, true),
    });
    await expect(
      firstValueFrom(TestBed.runInInjectionContext(() => authInterceptor(req, next)))
    ).rejects.toBeInstanceOf(HttpErrorResponse);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(adminMock.clearSession).not.toHaveBeenCalled();
  });

  it('does NOT refresh and clears session when admin has been idle past 30 minutes', async () => {
    recordAdminUserActivity(Date.now() - ADMIN_IDLE_TIMEOUT_MS - 1_000);
    const next: HttpHandlerFn = () =>
      throwError(() => new HttpErrorResponse({ status: 401, statusText: 'Unauthorized' }));

    const req = new HttpRequest('GET', '/api/v1/admin/session');
    await expect(
      firstValueFrom(TestBed.runInInjectionContext(() => authInterceptor(req, next)))
    ).rejects.toBeInstanceOf(HttpErrorResponse);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(adminMock.clearSession).toHaveBeenCalledTimes(1);
    expect(routerMock.navigate).toHaveBeenCalledWith(['/login']);
  });
});
