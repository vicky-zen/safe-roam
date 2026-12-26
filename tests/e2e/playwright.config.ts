import type { PlaywrightTestConfig } from '@playwright/test';

const config: PlaywrightTestConfig = {
  testDir: './journeys',
  timeout: 45_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  retries: process.env.CI ? 2 : 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: process.env.WEB_CLIENT_URL || 'http://127.0.0.1:3000',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'web-client-mobile',
      testMatch: /client-.*\.spec\.ts/,
      use: {
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      },
    },
    {
      name: 'web-client-desktop',
      testMatch: /client-.*\.spec\.ts/,
      use: {
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: 'web-admin-desktop',
      testMatch: /admin-.*\.spec\.ts/,
      use: {
        baseURL: process.env.WEB_ADMIN_URL || 'http://127.0.0.1:4200',
        viewport: { width: 1440, height: 900 },
      },
    },
  ],
};

export default config;
