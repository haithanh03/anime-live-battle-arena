import { defineConfig } from '@playwright/test';
const url = process.env.ARENA_E2E_URL ?? 'http://127.0.0.1:4181';
export default defineConfig({
  testDir: './tests',
  testMatch: '*.spec.ts',
  workers: 1,
  timeout: 30_000,
  use: {
    baseURL: url,
    launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : undefined,
    trace: 'retain-on-failure',
  },
  webServer: process.env.ARENA_E2E_URL
    ? undefined
    : {
        command: 'npm run dev',
        url: `${url}/api/health`,
        reuseExistingServer: false,
        env: {
          HOST: '127.0.0.1',
          PORT: '4181',
          ARENA_MEMORY: 'true',
          STREAM_DEMO: 'false',
          ADMIN_TOKEN: 'arena-e2e-token-for-local-verification',
        },
      },
});
