import { describe, expect, test } from "bun:test";
import { createApp } from "../../apps/api/src/app";
import { checkDatabase, createDatabase } from "../../packages/db/src";

describe("TEST-01 T01-02: database outage through Bun SQL", () => {
  test("keeps liveness available and returns generic not-ready while PostgreSQL is down", async () => {
    const database = createDatabase(
      "postgres://brt_test:synthetic-health-secret@127.0.0.1:1/brt_test"
    );
    const app = createApp({ checkDatabase: () => checkDatabase(database.db) });

    try {
      const live = await app.request("/api/health/live");
      const ready = await app.request("/api/health/ready");
      const body = await ready.text();

      expect(live.status).toBe(200);
      expect(await live.json()).toEqual({ status: "ok" });
      expect(ready.status).toBe(503);
      expect(JSON.parse(body)).toEqual({ status: "unavailable" });
      expect(ready.headers.get("cache-control")).toBe("no-store");
      expect(body).not.toContain("synthetic-health-secret");
    } finally {
      await database.close();
    }
  });
});
