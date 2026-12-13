import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { map } from 'rxjs/operators';
import { AdminService } from './services/admin.service';

export const adminGuard = () => {
  const adminService = inject(AdminService);
  const router = inject(Router);

  if (adminService.isAuthenticated()) return true;

  return adminService.restoreSession().pipe(
    map((authenticated) => {
      if (authenticated) return true;
      let hadSession = false;
      try {
        hadSession = sessionStorage.getItem('sr_admin_had_session') === '1';
        if (hadSession) sessionStorage.removeItem('sr_admin_had_session');
      } catch {
        hadSession = false;
      }
      return hadSession
        ? router.createUrlTree(['/login'], { queryParams: { reason: 'expired' } })
        : router.createUrlTree(['/login']);
    })
  );
};

