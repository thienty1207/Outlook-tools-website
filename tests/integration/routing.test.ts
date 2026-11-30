import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "bun:test";

const appModuleUrl = new URL("../../apps/api/src/app.ts", import.meta.url);
const builtIndexUrl = new URL("../../apps/web/dist/index.html", import.meta.url);
const staticRoot = fileURLToPath(new URL("../../apps/web/dist", import.meta.url));
const builtIndexHtml = existsSync(builtIndexUrl) ? readFileSync(builtIndexUrl, "utf8") : "";
const javascriptAssetPath = builtIndexHtml.match(/src="([^"]+\.js)"/)?.[1];

async function loadAppModule() {
  if (!existsSync(appModuleUrl)) return undefined;
  return import(appModuleUrl.href);
}

describe("TEST-01 T01-03: API and SPA routing", () => {
  test("unknown API paths return a non-cacheable JSON 404", async () => {
    const api = await loadAppModule();
    expect(api).toBeDefined();
    if (!api) return;

    const app = api.createApp({ checkDatabase: async () => undefined, staticRoot });
    for (const path of ["/api", "/api/unknown"]) {
      const response = await app.request(path, {
        headers: { accept: "text/html" }
      });

      expect(response.status).toBe(404);
      expect(response.headers.get("content-type")).toContain("application/json");
      expect(response.headers.get("cache-control")).toBe("no-store");
      const body = await response.json();
      expect(body.error).toEqual({ code: "NOT_FOUND", message: "Not found" });
      expect(body.requestId).toMatch(/^[0-9a-f-]{36}$/);
      expect(response.headers.get("x-request-id")).toBe(body.requestId);
    }
  });

  test("GET HTML navigation falls back to the SPA index", async () => {
    const api = await loadAppModule();
    expect(api).toBeDefined();
    if (!api) return;

    const app = api.createApp({ checkDatabase: async () => undefined, staticRoot });
    const response = await app.request("/cfm", {
      headers: { accept: "text/html" }
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(await response.text()).toContain("<title>BRT · Workspace</title>");
  });

  test("missing asset paths never receive the SPA index", async () => {
    const api = await loadAppModule();
    expect(api).toBeDefined();
    if (!api) return;

    const app = api.createApp({ checkDatabase: async () => undefined, staticRoot });
    const response = await app.request("/assets/missing.js", {
      headers: { accept: "text/html" }
    });
    const body = await response.text();

    expect(response.status).toBe(404);
    expect(body).not.toContain("<title>BRT · Workspace</title>");
  });

  test("built asset paths receive immutable caching", async () => {
    const api = await loadAppModule();
    expect(api).toBeDefined();
    if (!api) return;

    const app = api.createApp({ checkDatabase: async () => undefined, staticRoot });
    expect(javascriptAssetPath).toBeDefined();
    if (!javascriptAssetPath) return;

    const response = await app.request(javascriptAssetPath);

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(response.headers.get("content-type")).toContain("javascript");
  });
});
