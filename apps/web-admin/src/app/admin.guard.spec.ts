import { TestBed } from '@angular/core/testing';
import { Router, UrlTree } from '@angular/router';
import { Observable, of, firstValueFrom, isObservable } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { adminGuard } from './admin.guard';
import { AdminService } from './services/admin.service';

describe('adminGuard', () => {
  let routerMock: { createUrlTree: ReturnType<typeof vi.fn> };
  let adminMock: {
    isAuthenticated: ReturnType<typeof vi.fn>;
    restoreSession: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    sessionStorage.clear();
    routerMock = {
      createUrlTree: vi.fn((commands: string[], extras?: unknown) => ({ commands, extras }) as unknown as UrlTree),
    };
    adminMock = {
      isAuthenticated: vi.fn(() => false),
      restoreSession: vi.fn(() => of(false)),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: Router, useValue: routerMock },
        { provide: AdminService, useValue: adminMock },
      ],
    });
  });

  it('allows access immediately when already authenticated', () => {
    adminMock.isAuthenticated.mockReturnValue(true);
    const result = TestBed.runInInjectionContext(() => adminGuard());
    expect(result).toBe(true);
    expect(adminMock.restoreSession).not.toHaveBeenCalled();
  });

  it('allows access when restoreSession succeeds', async () => {
    adminMock.restoreSession.mockReturnValue(of(true));
    const result = TestBed.runInInjectionContext(() => adminGuard());
    expect(isObservable(result)).toBe(true);
    const allowed = await firstValueFrom(result as Observable<boolean>);
    expect(allowed).toBe(true);
  });

  it('redirects to /login when restoreSession fails with no prior session marker', async () => {
    const result = TestBed.runInInjectionContext(() => adminGuard());
    const outcome = await firstValueFrom(result as Observable<UrlTree>);
    expect(routerMock.createUrlTree).toHaveBeenCalledWith(['/login']);
    expect(outcome).toBeTruthy();
  });

  it('redirects to /login?reason=expired and clears marker when sr_admin_had_session=1', async () => {
    sessionStorage.setItem('sr_admin_had_session', '1');
    const result = TestBed.runInInjectionContext(() => adminGuard());
    await firstValueFrom(result as Observable<UrlTree>);
    expect(routerMock.createUrlTree).toHaveBeenCalledWith(['/login'], { queryParams: { reason: 'expired' } });
    expect(sessionStorage.getItem('sr_admin_had_session')).toBeNull();
  });

  it('handles sessionStorage errors gracefully', async () => {
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });
    const result = TestBed.runInInjectionContext(() => adminGuard());
    await firstValueFrom(result as Observable<UrlTree>);
    expect(routerMock.createUrlTree).toHaveBeenCalledWith(['/login']);
    spy.mockRestore();
  });
});
