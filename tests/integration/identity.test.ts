import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { SQL } from "bun";
import { createApp } from "../../apps/api/src/app";
import { createIdentity } from "../../apps/api/src/auth";
import { createDatabase } from "../../packages/db/src";

const appDatabaseUrl = Bun.env.BRT_TEST_APP_DATABASE_URL;
const fixtureDatabaseUrl = Bun.env.BRT_TEST_DATABASE_URL;
const appOrigin = "http://127.0.0.1:5173";
let database: ReturnType<typeof createDatabase> | undefined;
let fixtureWriter: SQL | undefined;
let identity: ReturnType<typeof createIdentity> | undefined;
let app: ReturnType<typeof createApp> | undefined;

function isIsolatedLoopbackDatabase(raw: string | undefined): boolean {
  if (!raw) return false;
  try {
    const url = new URL(raw);
    const databaseName = decodeURIComponent(url.pathname.slice(1));
    return (
      (url.protocol === "postgres:" || url.protocol === "postgresql:") &&
      ["127.0.0.1", "localhost", "::1"].includes(url.hostname) &&
      databaseName.endsWith("_test")
    );
  } catch {
    return false;
  }
}

const hasIsolatedDatabase =
  isIsolatedLoopbackDatabase(appDatabaseUrl) && isIsolatedLoopbackDatabase(fixtureDatabaseUrl);

if (Bun.env.BRT_REQUIRE_IDENTITY_TEST_DB === "1" && !hasIsolatedDatabase) {
  throw new Error("Set both role URLs to an isolated loopback PostgreSQL _test database.");
}

const identityTests = describe.skipIf(!hasIsolatedDatabase)(
  "TEST-03 identity foundation",
  () => {
    beforeAll(async () => {
      if (!appDatabaseUrl || !fixtureDatabaseUrl || !hasIsolatedDatabase) {
        throw new Error("Identity tests require separate loopback PostgreSQL _test role URLs.");
      }
      const appUrl = new URL(appDatabaseUrl);
      const fixtureUrl = new URL(fixtureDatabaseUrl);
      if (
        appUrl.host !== fixtureUrl.host ||
        appUrl.pathname !== fixtureUrl.pathname ||
        appUrl.username === fixtureUrl.username
      ) {
        throw new Error("Identity fixture and app roles must be separate roles on the same test database.");
      }

      database = createDatabase(appDatabaseUrl);
      fixtureWriter = new SQL(fixtureDatabaseUrl);
      identity = createIdentity(database.db, {
        APP_ENV: "test",
        APP_ORIGIN: appOrigin,
        DATABASE_URL: appDatabaseUrl,
        AUTH_SECRET: "synthetic-test-only-auth-secret-at-least-32-characters",
        PORT: 3000,
        HOST: "127.0.0.1",
      });
      app = createApp({
        auth: identity,
        checkDatabase: async () => undefined,
      });
    });

    afterAll(async () => {
      try {
        if (fixtureWriter) {
          const counts = await fixtureWriter`
            SELECT (SELECT count(*)::int FROM "user") AS users,
                   (SELECT count(*)::int FROM session) AS sessions,
                   (SELECT count(*)::int FROM account) AS accounts,
                   (SELECT count(*)::int FROM verification) AS verifications
          ` as Array<{ users: number; sessions: number; accounts: number; verifications: number }>;
          expect(counts).toEqual([{ users: 0, sessions: 0, accounts: 0, verifications: 0 }]);
        }
      } finally {
        await Promise.all([database?.close(), fixtureWriter?.close()]);
        database = undefined;
        fixtureWriter = undefined;
      }
    });

    test("T03-01: rejects anonymous Knowledge Base, CFM, and current-user requests", async () => {
      if (!app) throw new Error("Identity test app was not initialized.");

      const [knowledgeBase, cfm, currentUser] = await Promise.all([
        app.request("/api/kb"),
        app.request("/api/cfm/generate", { method: "POST" }),
        app.request("/api/me"),
      ]);

      expect(knowledgeBase.status).toBe(401);
      expect(cfm.status).toBe(401);
      expect(currentUser.status).toBe(401);
      expect(knowledgeBase.headers.get("cache-control")).toBe("no-store");
      expect(cfm.headers.get("cache-control")).toBe("no-store");
      const errorBody = await currentUser.json();
      expect(errorBody).toMatchObject({
        error: { code: "UNAUTHENTICATED", message: "Authentication required" },
      });
      expect(errorBody.requestId).toMatch(/^[0-9a-f-]{36}$/);
      expect(currentUser.headers.get("x-request-id")).toBe(errorBody.requestId);
    });

    test("T03-01: public email registration is disabled", async () => {
      if (!app) throw new Error("Identity test app was not initialized.");

      const email = `disabled-signup-${crypto.randomUUID()}@example.invalid`;
      const response = await app.request("/api/auth/sign-up/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: appOrigin },
        body: JSON.stringify({
          name: "Synthetic test-only user",
          email,
          password: "synthetic-test-only-password",
        }),
      });

      expect(response.status).toBe(400);
      expect((await response.text()).toLowerCase()).toContain("sign up");
      const created = await fixtureWriter!`SELECT id FROM "user" WHERE email = ${email}`;
      expect(created).toEqual([]);
    });

    test("T03-04: a provisioned synthetic account resolves from PostgreSQL and sign-out revokes its session", async () => {
      if (!app || !identity || !fixtureWriter) throw new Error("Identity test app was not initialized.");

      const userId = `test-user-${crypto.randomUUID()}`;
      const email = `identity-fixture-${crypto.randomUUID()}@example.invalid`;
      const password = "synthetic-test-only-password";
      try {
        const authContext = await identity.$context;
        const passwordHash = await authContext.password.hash(password);
        await fixtureWriter`
          INSERT INTO "user" (id, name, email, "emailVerified", role)
          VALUES (${userId}, 'Synthetic test editor', ${email}, true, 'editor')
        `;
        await fixtureWriter`
          INSERT INTO account (id, "accountId", "providerId", "userId", password)
          VALUES (${`test-account-${crypto.randomUUID()}`}, ${userId}, 'credential', ${userId}, ${passwordHash})
        `;

        const signIn = await app.request("/api/auth/sign-in/email", {
          method: "POST",
          headers: { "content-type": "application/json", origin: appOrigin },
          body: JSON.stringify({ email, password }),
        });
        expect(signIn.status).toBe(200);
        const cookieHeaders = signIn.headers.getSetCookie();
        const sessionCookie = cookieHeaders.find((header) => /(?:__Secure-)?brt\.session_token=/i.test(header));
        expect(sessionCookie).toBeDefined();
        expect(sessionCookie).toContain("HttpOnly");
        expect(sessionCookie?.toLowerCase()).toContain("samesite=lax");
        expect(sessionCookie).not.toContain("Secure");
        const cookieHeader = sessionCookie?.split(";")[0];
        if (!cookieHeader) throw new Error("Better Auth did not issue the expected synthetic test session cookie.");

        const currentUser = await app.request("/api/me", {
          headers: { cookie: cookieHeader, "x-user-role": "admin" },
        });
        expect(currentUser.status).toBe(200);
        expect(await currentUser.json()).toEqual({
          id: userId,
          displayName: "Synthetic test editor",
          role: "editor",
        });

        const signOut = await app.request("/api/auth/sign-out", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: cookieHeader,
            origin: appOrigin,
          },
          body: "{}",
        });
        expect(signOut.status).toBe(200);
        const revokedSession = await app.request("/api/me", {
          headers: { cookie: cookieHeader },
        });
        expect(revokedSession.status).toBe(401);
      } finally {
        await fixtureWriter`DELETE FROM "user" WHERE id = ${userId}`;
      }
    });
  },
);

void identityTests;
