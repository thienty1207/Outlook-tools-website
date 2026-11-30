import { existsSync } from "node:fs";
import { describe, expect, test } from "bun:test";

const envModuleUrl = new URL("../../apps/api/src/config/env.ts", import.meta.url);

async function loadEnvironmentModule() {
  if (!existsSync(envModuleUrl)) return undefined;
  return import(envModuleUrl.href);
}

describe("TEST-01 T01-01: production environment validation", () => {
  test("fails closed when DATABASE_URL is missing", async () => {
    const environment = await loadEnvironmentModule();
    expect(environment).toBeDefined();
    if (!environment) return;

    expect(() =>
      environment.parseEnvironment({
        APP_ENV: "production",
        APP_ORIGIN: "https://brt.example",
        AUTH_SECRET: "synthetic-auth-secret",
        PORT: "3000"
      })
    ).toThrow(/DATABASE_URL/);
  });

  test("fails closed when AUTH_SECRET is missing", async () => {
    const environment = await loadEnvironmentModule();
    expect(environment).toBeDefined();
    if (!environment) return;

    expect(() =>
      environment.parseEnvironment({
        APP_ENV: "production",
        APP_ORIGIN: "https://brt.example",
        DATABASE_URL: "postgres://brt:synthetic@127.0.0.1:5432/brt_test",
        PORT: "3000"
      })
    ).toThrow(/AUTH_SECRET/);
  });

  test("does not echo configured secrets in validation errors", async () => {
    const environment = await loadEnvironmentModule();
    expect(environment).toBeDefined();
    if (!environment) return;

    const secret = "never-print-this-synthetic-secret";
    let message = "";
    try {
      environment.parseEnvironment({
        APP_ENV: "production",
        APP_ORIGIN: "not-an-origin",
        DATABASE_URL: "not-a-database-url",
        AUTH_SECRET: secret,
        PORT: "invalid"
      });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }

    expect(message).not.toContain(secret);
    expect(message).toContain("APP_ORIGIN");
  });

  test("rejects non-HTTP application origins", async () => {
    const environment = await loadEnvironmentModule();
    expect(environment).toBeDefined();
    if (!environment) return;

    expect(() =>
      environment.parseEnvironment({
        APP_ENV: "production",
        APP_ORIGIN: "ftp://brt.example",
        DATABASE_URL: "postgres://brt:synthetic@127.0.0.1:5432/brt_test",
        AUTH_SECRET: "synthetic-auth-secret",
        PORT: "3000"
      })
    ).toThrow(/APP_ORIGIN/);
  });

  test("rejects the example AUTH_SECRET in production", async () => {
    const environment = await loadEnvironmentModule();
    expect(environment).toBeDefined();
    if (!environment) return;

    expect(() =>
      environment.parseEnvironment({
        APP_ENV: "production",
        APP_ORIGIN: "https://brt.example",
        DATABASE_URL: "postgres://brt:synthetic@127.0.0.1:5432/brt_test",
        AUTH_SECRET: "replace-with-a-local-secret",
        PORT: "3000"
      })
    ).toThrow(/AUTH_SECRET/);
  });

  test("rejects short AUTH_SECRET values in production", async () => {
    const environment = await loadEnvironmentModule();
    expect(environment).toBeDefined();
    if (!environment) return;

    expect(() =>
      environment.parseEnvironment({
        APP_ENV: "production",
        APP_ORIGIN: "https://brt.example",
        DATABASE_URL: "postgres://brt:synthetic@127.0.0.1:5432/brt_test",
        AUTH_SECRET: "too-short",
        PORT: "3000"
      })
    ).toThrow(/AUTH_SECRET/);
  });

  test("accepts a sufficiently long production AUTH_SECRET and trims surrounding whitespace", async () => {
    const environment = await loadEnvironmentModule();
    expect(environment).toBeDefined();
    if (!environment) return;

    const secret = "synthetic-production-secret-0123456789";
    const parsed = environment.parseEnvironment({
      APP_ENV: "production",
      APP_ORIGIN: "https://brt.example",
      DATABASE_URL: "postgres://brt:synthetic@127.0.0.1:5432/brt_test",
      TRUSTED_PROXY_ADDRESSES: "172.20.0.8",
      AUTH_SECRET: ` ${secret} `,
      PORT: "3000"
    });

    expect(parsed.AUTH_SECRET).toBe(secret);
  });

  test("requires an explicit trusted proxy address list for production login throttling", async () => {
    const environment = await loadEnvironmentModule();
    expect(environment).toBeDefined();
    if (!environment) return;

    expect(() => environment.parseEnvironment({
      APP_ENV: "production",
      APP_ORIGIN: "https://brt.example",
      DATABASE_URL: "postgres://brt:synthetic@127.0.0.1:5432/brt_test",
      AUTH_SECRET: "synthetic-production-secret-0123456789",
      PORT: "3000",
    })).toThrow(/TRUSTED_PROXY_ADDRESSES/);

    expect(() => environment.parseEnvironment({
      APP_ENV: "production",
      APP_ORIGIN: "https://brt.example",
      DATABASE_URL: "postgres://brt:synthetic@127.0.0.1:5432/brt_test",
      TRUSTED_PROXY_ADDRESSES: "attacker-controlled",
      AUTH_SECRET: "synthetic-production-secret-0123456789",
      PORT: "3000",
    })).toThrow("Invalid environment variables: TRUSTED_PROXY_ADDRESSES");
  });
});
