import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { AdminService } from './services/admin.service';

export const adminGuard = () => {
  const adminService = inject(AdminService);
  const router = inject(Router);
  
  if (adminService.isAuthenticated()) return true;
  return adminService.restoreSession().pipe(map(authenticated => authenticated ? true : router.createUrlTree(['/login'])));
};

import { map } from 'rxjs/operators';
