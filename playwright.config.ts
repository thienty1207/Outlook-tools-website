import { defineConfig } from "@playwright/test";
import { createIsolatedTestApiEnvironment } from "./tests/e2e/test-server-env";

// Playwright 1.65 reads this flag before writing automatic aria snapshots to error-context.md.
// Recheck this behavior whenever the pinned Playwright version changes.
process.env.PLAYWRIGHT_NO_COPY_PROMPT = "1";

createIsolatedTestApiEnvironment(process.env);

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.spec.ts",
  // Authentication browser fixtures share one isolated PostgreSQL database and must clean up serially.
  fullyParallel: false,
  workers: 1,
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
    command: `${process.execPath} --no-env-file tests/e2e/start-test-api.ts`,
    url: "http://127.0.0.1:4179/api/health/live",
    reuseExistingServer: false,
    timeout: 30_000
  }
});
