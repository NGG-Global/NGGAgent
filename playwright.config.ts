import { defineConfig, devices } from '@playwright/test';

const isCI = Boolean(process.env.CI);
// Set E2E_BASE_URL to test an already running deployment (for example the combined Worker from
// `npm run preview:combined`, or the deployed preview) instead of starting local servers.
const externalBaseUrl = process.env.E2E_BASE_URL?.replace(/\/+$/, '');
// Optional: point at a pre-installed Chromium instead of running `npx playwright install chromium`.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined;

/**
 * End-to-end tests run the real Worker (wrangler dev, demo mode) and the production web build
 * (vite preview, which proxies /api to the Worker). No external credentials are needed.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  reporter: isCI ? 'github' : 'list',
  use: {
    baseURL: externalBaseUrl ?? 'http://localhost:4173',
    trace: 'off',
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    {
      name: 'tablet',
      use: { ...devices['Desktop Chrome'], viewport: { width: 820, height: 1180 }, hasTouch: true },
    },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: externalBaseUrl
    ? []
    : [
        {
          command: 'npm run dev -w @ngg/api',
          url: 'http://127.0.0.1:8787/api/health',
          reuseExistingServer: !isCI,
          timeout: 120_000,
          env: { WRANGLER_SEND_METRICS: 'false' },
        },
        {
          command: 'npm run build -w @ngg/web && npm run preview -w @ngg/web',
          url: 'http://localhost:4173',
          reuseExistingServer: !isCI,
          timeout: 180_000,
        },
      ],
});
