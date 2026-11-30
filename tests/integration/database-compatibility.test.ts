import { afterEach, describe, expect, test } from "bun:test";
import { createAuthAdapter, createDatabase } from "../../packages/db/src/index.ts";

const openClients: Array<{ close: () => Promise<void> }> = [];

afterEach(async () => {
  await Promise.all(openClients.splice(0).map((client) => client.close()));
});

describe("TEST-01 database adapter compatibility", () => {
  test("constructs Drizzle from Bun SQL and exposes Better Auth's PostgreSQL adapter", () => {
    const { db, close } = createDatabase(
      "postgres://brt_test:synthetic@127.0.0.1:1/brt_test"
    );
    openClients.push({ close });

    const adapter = createAuthAdapter(db)({});

    expect(db).toBeDefined();
    expect(typeof adapter.create).toBe("function");
    expect(typeof adapter.findOne).toBe("function");
    expect(typeof adapter.update).toBe("function");
  });
});
