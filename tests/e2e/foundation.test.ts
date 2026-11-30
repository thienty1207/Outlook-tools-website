import { describe, expect, test } from "bun:test";
import { readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createApp } from "../../apps/api/src/app";

const webDist = fileURLToPath(new URL("../../apps/web/dist", import.meta.url));

describe("TEST-01 T01-03: production HTTP routing", () => {
  test("serves built SPA navigation and assets without swallowing API or asset 404s", async () => {
    const app = createApp({ checkDatabase: async () => undefined, staticRoot: webDist });
    const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: app.fetch });

    try {
      const origin = `http://127.0.0.1:${server.port}`;
      const navigation = await fetch(`${origin}/cfm`, {
        headers: { accept: "text/html" }
      });
      const indexHtml = await navigation.text();
      expect(navigation.status).toBe(200);
      expect(navigation.headers.get("content-type")).toContain("text/html");
      expect(indexHtml).toContain("BRT · Workspace");

      const assets = await readdir(`${webDist}/assets`);
      const builtScript = assets.find((asset) => asset.endsWith(".js"));
      expect(builtScript).toBeDefined();
      if (!builtScript) return;

      const assetResponse = await fetch(`${origin}/assets/${builtScript}`);
      expect(assetResponse.status).toBe(200);
      expect(assetResponse.headers.get("cache-control")).toBe(
        "public, max-age=31536000, immutable"
      );

      const missingAsset = await fetch(`${origin}/assets/missing.js`, {
        headers: { accept: "text/html" }
      });
      expect(missingAsset.status).toBe(404);
      expect(await missingAsset.text()).not.toContain("BRT · Workspace");

      const apiNotFound = await fetch(`${origin}/api/unknown`, {
        headers: { accept: "text/html" }
      });
      expect(apiNotFound.status).toBe(404);
      expect(apiNotFound.headers.get("content-type")).toContain("application/json");
      expect(apiNotFound.headers.get("cache-control")).toBe("no-store");
    } finally {
      server.stop(true);
    }
  });
});
