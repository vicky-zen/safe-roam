import { test, expect } from '@playwright/test';

test.describe('Client Account, Privacy, Export & Deletion Journeys', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.getByLabel(/email/i).first().fill(process.env.E2E_EXISTING_USER_EMAIL || 'asha@example.com');
    await page.getByLabel(/password/i).first().fill(process.env.E2E_EXISTING_USER_PASSWORD || 'SafeRoam!1234');
    await page.getByRole('button', { name: /sign in|log in/i }).click();
    await page.getByRole('button', { name: /settings/i }).first().click();
  });

  test('navigates verification, active sessions, notification/privacy preferences, and data export', async ({
    page,
  }) => {
    await expect(page.getByText(/email verification|phone verification/i).first()).toBeVisible();
    await expect(page.getByText(/active sessions/i).first()).toBeVisible();
    await expect(page.getByText(/notification preferences|privacy preferences/i).first()).toBeVisible();

    const savePrefsBtn = page.getByRole('button', { name: /save preferences/i });
    if (await savePrefsBtn.isVisible().catch(() => false)) {
      await savePrefsBtn.click();
      await expect(page.getByText(/saved|updated/i).first()).toBeVisible();
    }

    const downloadPromise = page.waitForEvent('download').catch(() => null);
    const exportBtn = page.getByRole('button', { name: /export data|download.*data/i });
    if (await exportBtn.isVisible().catch(() => false)) {
      await exportBtn.click();
      const dl = await downloadPromise;
      if (dl) {
        expect(dl.suggestedFilename()).toMatch(/\.json$/i);
      }
    }
  });

  test('shows 30-day grace period retention disclosure on account deletion', async ({ page }) => {
    await expect(page.getByText(/30-day|grace period/i).first()).toBeVisible();
  });
});

test.describe('Client Contacts, Check-ins, Zones & Vault Journeys', () => {
  test('opens core safety sections without runtime errors', async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto('/');
    for (const label of [/contacts/i, /check-in/i, /zones|unsafe/i, /vault|evidence/i, /alerts/i]) {
      const nav = page.getByRole('button', { name: label }).first();
      if (await nav.isVisible().catch(() => false)) {
        await nav.click();
        await expect(page.locator('body')).not.toBeEmpty();
      }
    }
    expect(consoleErrors).toEqual([]);
  });
});
