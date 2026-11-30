import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: true,
  reporter: "list",
  outputDir: "test-results/playwright",
  use: {
    baseURL: "http://127.0.0.1:4179",
    browserName: "chromium",
    headless: true,
    viewport: { width: 1440, height: 1000 },
    trace: "retain-on-failure"
  },
  webServer: {
    command:
      "DATABASE_URL=postgres://brt_test:synthetic@127.0.0.1:1/brt_test APP_ENV=test HOST=127.0.0.1 PORT=4179 bun apps/api/dist/index.js",
    url: "http://127.0.0.1:4179/api/health/live",
    reuseExistingServer: false,
    timeout: 30_000
  }
});
