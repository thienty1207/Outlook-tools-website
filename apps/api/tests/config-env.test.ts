import { expect, test } from "bun:test";
import { parseEnvironment } from "../src/config/env";

const productionEnvironment = {
  APP_ENV: "production",
  DATABASE_URL: "postgres://brt_app:synthetic-password@127.0.0.1:5432/brt_test",
  AUTH_SECRET: "synthetic-production-test-secret-only-32-characters",
  TRUSTED_PROXY_ADDRESSES: "127.0.0.1",
};

test("production requires an HTTPS public app origin without echoing configuration values", () => {
  const sentinel = "synthetic-insecure-production-origin";
  let errorMessage = "";
  try {
    parseEnvironment({ ...productionEnvironment, APP_ORIGIN: `http://${sentinel}.invalid` });
  } catch (error) {
    errorMessage = error instanceof Error ? error.message : "";
  }
  expect(errorMessage).toContain("APP_ORIGIN");
  expect(errorMessage).not.toContain(sentinel);

  const parsed = parseEnvironment({ ...productionEnvironment, APP_ORIGIN: "https://brt.example.invalid" });
  expect(parsed.APP_ORIGIN).toBe("https://brt.example.invalid");
});
