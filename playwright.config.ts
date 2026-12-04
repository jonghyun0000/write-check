import { defineConfig, devices } from '@playwright/test';

const localURL = 'http://localhost:4173';
const targetURL = process.env.BASE_URL || localURL;

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  timeout: 35_000,
  expect: { timeout: 8_000 },
  workers: 2,
  use: {
    baseURL: targetURL,
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    locale: 'ko-KR',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'desktop-chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1366, height: 900 },
      },
    },
    {
      name: 'mobile-chromium',
      use: { ...devices['Pixel 7'], viewport: { width: 320, height: 740 } },
    },
  ],
  webServer: process.env.BASE_URL
    ? undefined
    : {
        command:
          'npm run build && npx next start -p 4173 -H localhost',
        url: localURL,
        reuseExistingServer: !process.env.CI,
        timeout: 180_000,
      },
});
