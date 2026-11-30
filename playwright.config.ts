import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:5002', locale: 'en-US', timezoneId: 'Europe/Berlin' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
