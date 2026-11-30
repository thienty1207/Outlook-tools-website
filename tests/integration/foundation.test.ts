import { existsSync } from "node:fs";
import { describe, expect, test } from "bun:test";

const appModuleUrl = new URL("../../apps/api/src/app.ts", import.meta.url);

async function loadAppModule() {
  if (!existsSync(appModuleUrl)) return undefined;
  return import(appModuleUrl.href);
}

describe("TEST-01 T01-02: liveness and readiness", () => {
  test("liveness stays healthy while the database check fails", async () => {
    const api = await loadAppModule();
    expect(api).toBeDefined();
    if (!api) return;

    const app = api.createApp({
      checkDatabase: async () => {
        throw new Error("password=synthetic-db-secret");
      }
    });

    const live = await app.request("/api/health/live");
    const ready = await app.request("/api/health/ready");
    const readyBody = await ready.text();

    expect(live.status).toBe(200);
    expect(await live.json()).toEqual({ status: "ok" });
    expect(ready.status).toBe(503);
    expect(JSON.parse(readyBody)).toEqual({ status: "unavailable" });
    expect(ready.headers.get("cache-control")).toBe("no-store");
    expect(readyBody).not.toContain("synthetic-db-secret");
  });

  test("readiness succeeds when the database check succeeds", async () => {
    const api = await loadAppModule();
    expect(api).toBeDefined();
    if (!api) return;

    const app = api.createApp({ checkDatabase: async () => undefined });
    const ready = await app.request("/api/health/ready");

    expect(ready.status).toBe(200);
    expect(await ready.json()).toEqual({ status: "ready" });
    expect(ready.headers.get("cache-control")).toBe("no-store");
  });
});
