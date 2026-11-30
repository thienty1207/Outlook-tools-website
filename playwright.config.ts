import { defineConfig } from "@playwright/test";

// Playwright 1.65 reads this flag before writing automatic aria snapshots to error-context.md.
// Recheck this behavior whenever the pinned Playwright version changes.
process.env.PLAYWRIGHT_NO_COPY_PROMPT = "1";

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
    trace: "off",
    screenshot: "off",
    video: "off"
  },
  webServer: {
    command:
      "DATABASE_URL=postgres://brt_test:synthetic@127.0.0.1:1/brt_test APP_ENV=test HOST=127.0.0.1 PORT=4179 bun apps/api/dist/index.js",
    url: "http://127.0.0.1:4179/api/health/live",
    reuseExistingServer: false,
    timeout: 30_000
  }
});
