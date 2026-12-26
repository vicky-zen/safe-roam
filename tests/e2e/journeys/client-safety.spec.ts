import { test, expect } from '@playwright/test';

const TEST_USER = {
  name: 'Asha Rao',
  email: process.env.E2E_USER_EMAIL || `e2e-${Date.now()}@example.com`,
  phone: '+919999901234',
  password: process.env.E2E_USER_PASSWORD || 'SafeRoam!E2E#2026',
};

test.describe('Client Auth, MFA & Duress Journeys', () => {
  test('registers, logs out, and logs back in', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(/SafeRoam/i);

    const registerLink = page.getByRole('button', { name: /create account|sign up|register/i });
    if (await registerLink.isVisible().catch(() => false)) {
      await registerLink.click();
    }

    await page.getByLabel(/name/i).first().fill(TEST_USER.name);
    await page.getByLabel(/email/i).first().fill(TEST_USER.email);
    await page.getByLabel(/phone/i).first().fill(TEST_USER.phone);
    await page.getByLabel(/password/i).first().fill(TEST_USER.password);
    await page.getByRole('button', { name: /create account|register|sign up/i }).click();

    await expect(page.getByText(/journey|safe|dashboard/i).first()).toBeVisible();

    await page.getByRole('button', { name: /sign out|log out/i }).click();
    await expect(page.getByLabel(/email/i).first()).toBeVisible();

    await page.getByLabel(/email/i).first().fill(TEST_USER.email);
    await page.getByLabel(/password/i).first().fill(TEST_USER.password);
    await page.getByRole('button', { name: /sign in|log in/i }).click();
    await expect(page.getByText(/journey|safe|dashboard/i).first()).toBeVisible();
  });

  test('shows validation error on invalid credentials', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel(/email/i).first().fill('nobody@example.com');
    await page.getByLabel(/password/i).first().fill('wrong-password-123');
    await page.getByRole('button', { name: /sign in|log in/i }).click();
    await expect(page.getByText(/invalid|incorrect|failed/i).first()).toBeVisible();
  });
});

test.describe('Client Safety Journey, Offline SOS & Replay', () => {
  test('starts journey, goes offline, triggers SOS, verifies unsent warning with call/text links', async ({
    page,
    context,
  }) => {
    await page.goto('/');
    await page.getByLabel(/email/i).first().fill(process.env.E2E_EXISTING_USER_EMAIL || 'asha@example.com');
    await page.getByLabel(/password/i).first().fill(process.env.E2E_EXISTING_USER_PASSWORD || 'SafeRoam!1234');
    await page.getByRole('button', { name: /sign in|log in/i }).click();

    await page.getByRole('button', { name: /start journey|start trip/i }).first().click();
    await expect(page.getByText(/active|tracking|live/i).first()).toBeVisible();

    // Simulate network drop and verify honest offline warning
    await context.setOffline(true);
    await expect(page.getByText(/offline mode|in-app sos cannot be sent/i).first()).toBeVisible();
    await expect(page.locator('a[href^="tel:"]').first()).toBeVisible();
    await expect(page.locator('a[href^="sms:"]').first()).toBeVisible();

    // Trigger SOS while offline and confirm banner explicitly states SOS has NOT been sent
    const sosBtn = page.getByRole('button', { name: /sos|emergency/i }).first();
    await sosBtn.click();
    await expect(page.getByText(/SOS has NOT been sent/i)).toBeVisible();
    await expect(page.getByText(/have NOT been notified yet/i)).toBeVisible();

    // Reconnect and confirm banner transitions away from offline warning
    await context.setOffline(false);
    await expect(page.getByText(/connection restored|all updates/i).first()).toBeVisible({ timeout: 15_000 });
  });
});
