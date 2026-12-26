import { test, expect } from '@playwright/test';

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || 'superadmin@saferoam.local';
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || 'Admin!SafeRoam#2026';

test.describe('Admin Portal Journeys', () => {
  test('redirects unauthenticated visitors to /login', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/);
  });

  test('signs in and navigates dashboard, incidents, governance grants, and audit logs', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel(/email/i).fill(ADMIN_EMAIL);
    await page.getByLabel(/password/i).fill(ADMIN_PASSWORD);
    await page.getByRole('button', { name: /sign in|login/i }).click();

    await expect(page).toHaveURL(/\/(dashboard|$)/);

    for (const path of ['/incidents', '/governance', '/audit-logs', '/alerts', '/journeys', '/zones']) {
      await page.goto(path);
      await expect(page.locator('body')).not.toBeEmpty();
      await expect(page).not.toHaveURL(/\/login/);
    }
  });
});
