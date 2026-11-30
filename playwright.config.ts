import { defineConfig } from "@playwright/test";

// Playwright 1.65 reads this flag before writing automatic aria snapshots to error-context.md.
// Recheck this behavior whenever the pinned Playwright version changes.
process.env.PLAYWRIGHT_NO_COPY_PROMPT = "1";

const testDatabaseUrl = process.env.BRT_TEST_APP_DATABASE_URL;
const testAuthSecret = process.env.BRT_TEST_AUTH_SECRET;
let testDatabaseIsIsolated = false;
try {
  if (testDatabaseUrl) {
    const parsedUrl = new URL(testDatabaseUrl);
    testDatabaseIsIsolated =
      (parsedUrl.protocol === "postgres:" || parsedUrl.protocol === "postgresql:") &&
      ["127.0.0.1", "localhost", "::1"].includes(parsedUrl.hostname) &&
      decodeURIComponent(parsedUrl.pathname.slice(1)).endsWith("_test");
  }
} catch {
  testDatabaseIsIsolated = false;
}
if (!testDatabaseIsIsolated) {
  throw new Error("BRT_TEST_APP_DATABASE_URL must target an isolated loopback PostgreSQL _test database.");
}
if (!testAuthSecret || testAuthSecret.length < 32) {
  throw new Error("BRT_TEST_AUTH_SECRET must be at least 32 characters for isolated browser tests.");
}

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
    command: "bun apps/api/dist/index.js",
    url: "http://127.0.0.1:4179/api/health/live",
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      ...process.env,
      APP_ENV: "test",
      DATABASE_URL: testDatabaseUrl!,
      AUTH_SECRET: testAuthSecret,
      HOST: "127.0.0.1",
      PORT: "4179"
    }
  }
});
