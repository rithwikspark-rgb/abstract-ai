import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests/browser',
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 12_000 },
  use: {
    baseURL: process.env.QA_URL || 'http://127.0.0.1:3100',
    viewport: { width: 1360, height: 840 },
    headless: true,
    launchOptions: { executablePath: process.env.PW_EXECUTABLE_PATH },
  },
  reporter: 'list',
});
