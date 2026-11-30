import { expect, test } from "bun:test";
import { createIsolatedTestApiEnvironment } from "../e2e/test-server-env";

test("keeps the browser-test API process separate from migration and runner credentials", async () => {
  const environment = createIsolatedTestApiEnvironment({
    PATH: "/usr/bin:/bin",
    BRT_TEST_APP_DATABASE_URL:
      "postgres://brt_app:synthetic-app-only@127.0.0.1:55432/brt_identity_test",
    BRT_TEST_DATABASE_URL:
      "postgres://brt_migrator:synthetic-migration-only@127.0.0.1:55432/brt_identity_test",
    BRT_TEST_AUTH_SECRET: "synthetic-browser-test-secret-only-at-least-32-chars",
    MIGRATION_DATABASE_URL:
      "postgres://migration:must-not-reach-api@127.0.0.1:5432/production",
    AUTH_SECRET: "inherited-secret-must-not-reach-api",
    DATABASE_URL: "inherited-database-must-not-reach-api",
    DEPLOYMENT_TOKEN: "unrelated-secret-must-not-reach-api",
  });

  expect(environment).toEqual({
    PATH: "/usr/bin:/bin",
    APP_ENV: "test",
    APP_ORIGIN: "http://127.0.0.1:4179",
    DATABASE_URL: "postgres://brt_app:synthetic-app-only@127.0.0.1:55432/brt_identity_test",
    AUTH_SECRET: "synthetic-browser-test-secret-only-at-least-32-chars",
    HOST: "127.0.0.1",
    PORT: "4179",
    TZ: "UTC",
  });
  expect(environment).not.toHaveProperty("BRT_TEST_DATABASE_URL");
  expect(environment).not.toHaveProperty("MIGRATION_DATABASE_URL");
  expect(environment).not.toHaveProperty("DEPLOYMENT_TOKEN");

  const apiProcess = Bun.spawn(["/usr/bin/env"], {
    env: environment,
    stdout: "pipe",
  });
  const actualEnvironment = await new Response(apiProcess.stdout).text();
  await apiProcess.exited;
  expect(actualEnvironment).toContain("DATABASE_URL=postgres://brt_app:");
  expect(actualEnvironment).toContain("AUTH_SECRET=synthetic-browser-test-secret-only");
  expect(actualEnvironment).not.toContain("brt_migrator");
  expect(actualEnvironment).not.toContain("MIGRATION_DATABASE_URL");
  expect(actualEnvironment).not.toContain("DEPLOYMENT_TOKEN");
});
