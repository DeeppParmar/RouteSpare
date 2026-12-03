import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  timeout: 45_000,
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://127.0.0.1:3100',
    headless: true,
    viewport: { width: 1366, height: 840 },
  },
  reporter: [['list']],
});
