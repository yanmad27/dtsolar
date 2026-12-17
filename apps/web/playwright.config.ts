import { defineConfig, devices } from '@playwright/test';

/**
 * Browser smoke tests (issue #20). Not part of `npm test`: run with `npm run e2e` (root) after the one-time
 * `npx playwright install chromium`. Prereqs: `npm run db:up && npm run db:migrate && npm run db:seed` (builds apps/api/dist).
 * Ports/URL are env-driven; defaults match the dev stack (API 3001, web 3000).
 */
const apiPort = process.env.E2E_API_PORT ?? '3001';
// One source of truth for the web origin: E2E_BASE_URL wins, else http://localhost:$E2E_WEB_PORT. The web dev server's port
// and the API's CORS origin are derived from that same URL, so they cannot drift apart.
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${process.env.E2E_WEB_PORT ?? '3000'}`;
const webPort = new URL(baseURL).port || '80';
const apiOrigin = `http://localhost:${apiPort}`;
const ci = !!process.env.CI;

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results', // traces/videos on failure (gitignored)
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
  fullyParallel: false,
  workers: 1,
  retries: ci ? 2 : 0,
  forbidOnly: ci,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL,
    headless: true,
    viewport: { width: 1440, height: 900 },
    locale: 'vi-VN',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
  // Starts API (built dist) and web (next dev) unless something already listens (local only). Set E2E_NO_WEBSERVER=1 to
  // skip both and point E2E_BASE_URL at an already running stack.
  webServer: process.env.E2E_NO_WEBSERVER
    ? undefined
    : [
        {
          command: 'npm run start -w @dt/api',
          cwd: '../..',
          url: `${apiOrigin}/api/v1/health`,
          env: { PORT: apiPort, CORS_ORIGIN: baseURL },
          reuseExistingServer: !ci,
          timeout: 120_000,
        },
        {
          command: 'npm run dev -w @dt/web',
          cwd: '../..',
          url: `${baseURL}/login`,
          env: { WEB_PORT: webPort, API_ORIGIN: apiOrigin },
          reuseExistingServer: !ci,
          timeout: 180_000,
        },
      ],
});
