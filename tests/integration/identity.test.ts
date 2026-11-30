import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { SQL } from "bun";
import { createHmac } from "node:crypto";
import { createApp } from "../../apps/api/src/app";
import { createAdminAccountService } from "../../apps/api/src/admin-accounts";
import { createIdentity } from "../../apps/api/src/auth";
import { startApi } from "../../apps/api/src/index";
import { createLoginRateLimiter } from "../../apps/api/src/login-rate-limiter";
import { createDatabase } from "../../packages/db/src";
import { createBrowserIdentityFixtures } from "../e2e/identity-fixtures";

const appDatabaseUrl = Bun.env.BRT_TEST_APP_DATABASE_URL;
const fixtureDatabaseUrl = Bun.env.BRT_TEST_DATABASE_URL;
const appOrigin = "http://127.0.0.1:5173";
const testAuthSecret = "synthetic-test-only-auth-secret-at-least-32-characters";
let database: ReturnType<typeof createDatabase> | undefined;
let fixtureWriter: SQL | undefined;
let identity: ReturnType<typeof createIdentity> | undefined;
let app: ReturnType<typeof createApp> | undefined;
const createdUserIds: string[] = [];
let initialAdminId: string | undefined;
let adminCookie: string | undefined;
let managedUserEmail: string | undefined;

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
        AUTH_SECRET: testAuthSecret,
        PORT: 3000,
        HOST: "127.0.0.1",
      });
      const adminAccounts = createAdminAccountService(database.client, {
        hash: async (password) => (await identity!.$context).password.hash(password),
      });
      app = createApp({
        auth: identity,
        adminAccounts,
        checkDatabase: async () => undefined,
        appOrigin,
        getClientAddress: (request) => request.headers.get("x-test-client-address") ?? "test-client",
        loginRateLimiter: createLoginRateLimiter(database.client, testAuthSecret),
      });
    });

    test("T03-06: partially initialized browser fixtures are cleaned after setup failure", async () => {
      if (!fixtureWriter) throw new Error("Identity test app was not initialized.");
      Bun.env.BRT_TEST_AUTH_SECRET ??= testAuthSecret;
      const counts = async () => await fixtureWriter!`
        SELECT (SELECT count(*)::int FROM "user") AS users,
               (SELECT count(*)::int FROM account) AS accounts,
               (SELECT count(*)::int FROM session) AS sessions,
               (SELECT count(*)::int FROM audit_events) AS audit_events
      ` as Array<{ users: number; accounts: number; sessions: number; audit_events: number }>;
      const before = await counts();

      await expect(createBrowserIdentityFixtures(["user", "user"])).rejects.toThrow();

      expect(await counts()).toEqual(before);
    });

    afterAll(async () => {
      try {
        if (fixtureWriter) await fixtureWriter`DELETE FROM auth_login_limits`;
        if (fixtureWriter) {
          if (createdUserIds.length > 0) {
            await fixtureWriter`DELETE FROM audit_events WHERE entity_id = ANY(${createdUserIds}::text[])`;
            await fixtureWriter`DELETE FROM "user" WHERE id = ANY(${createdUserIds}::text[])`;
          }
          const counts = await fixtureWriter`
            SELECT (SELECT count(*)::int FROM "user") AS users,
                   (SELECT count(*)::int FROM session) AS sessions,
                   (SELECT count(*)::int FROM account) AS accounts,
                   (SELECT count(*)::int FROM verification) AS verifications,
                   (SELECT count(*)::int FROM auth_login_limits) AS login_limits,
                   (SELECT count(*)::int FROM audit_events) AS audit_events
          ` as Array<{
            users: number;
            sessions: number;
            accounts: number;
            verifications: number;
            login_limits: number;
            audit_events: number;
          }>;
          expect(counts).toEqual([{ users: 0, sessions: 0, accounts: 0, verifications: 0, login_limits: 0, audit_events: 0 }]);
        }
      } finally {
        await Promise.all([database?.close(), fixtureWriter?.close()]);
        database = undefined;
        fixtureWriter = undefined;
      }
    });

    test("T03-01: rejects anonymous Knowledge Base, CFM, and current-user requests", async () => {
      if (!app) throw new Error("Identity test app was not initialized.");

      const [knowledgeBase, cfm, currentUser, adminUsers] = await Promise.all([
        app.request("/api/kb"),
        app.request("/api/cfm/generate", { method: "POST", headers: { origin: appOrigin } }),
        app.request("/api/me"),
        app.request("/api/admin/users"),
      ]);

      expect(knowledgeBase.status).toBe(401);
      expect(cfm.status).toBe(401);
      expect(currentUser.status).toBe(401);
      expect(adminUsers.status).toBe(401);
      expect(knowledgeBase.headers.get("cache-control")).toBe("no-store");
      expect(cfm.headers.get("cache-control")).toBe("no-store");
      const errorBody = await currentUser.json();
      expect(errorBody).toMatchObject({
        error: { code: "UNAUTHENTICATED", message: "Authentication required" },
      });
      expect(errorBody.requestId).toMatch(/^[0-9a-f-]{36}$/);
      expect(currentUser.headers.get("x-request-id")).toBe(errorBody.requestId);
    });

    test("T03-04: initial admin provisioning is one-time and creates no default credential", async () => {
      if (!identity || !app || !fixtureWriter || !database) throw new Error("Identity test app was not initialized.");
      const adminAccounts = createAdminAccountService(database.client, {
        hash: async (password) => (await identity!.$context).password.hash(password),
      });
      const bootstrapInputs = ["first", "racing"].map((suffix) => ({
        name: "Synthetic test administrator",
        email: `initial-admin-${suffix}-${crypto.randomUUID()}@example.invalid`,
        password: "synthetic-bootstrap-password-only",
      }));
      const attempts = await Promise.all(bootstrapInputs.map(async (input) => {
        try {
          return { email: input.email, result: await adminAccounts.provisionInitialAdmin(input) };
        } catch (error) {
          return { email: input.email, error };
        }
      }));
      const succeeded = attempts.filter((attempt): attempt is { email: string; result: { id: string } } => "result" in attempt);
      const rejected = attempts.filter((attempt): attempt is { email: string; error: unknown } => "error" in attempt);
      expect(succeeded).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(rejected[0]?.error).toMatchObject({ code: "INITIAL_ADMIN_ALREADY_EXISTS" });
      const provisioned = succeeded[0]!.result;
      initialAdminId = provisioned.id;
      createdUserIds.push(provisioned.id);
      const accountRows = await fixtureWriter`
        SELECT u.role, u.disabled, a.password
        FROM "user" AS u JOIN account AS a ON a."userId" = u.id
        WHERE u.id = ${provisioned.id}
      ` as Array<{ role: string; disabled: boolean; password: string }>;
      expect(accountRows).toHaveLength(1);
      expect(accountRows[0]).toMatchObject({ role: "admin", disabled: false });
      expect(accountRows[0]?.password).not.toContain("synthetic-bootstrap-password-only");
      const adminEmail = succeeded[0]!.email;
      if (!adminEmail) throw new Error("The synthetic bootstrap account was not stored.");
      const signIn = await app.request("/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: appOrigin },
        body: JSON.stringify({ email: adminEmail, password: "synthetic-bootstrap-password-only" }),
      });
      expect(signIn.status).toBe(200);
      adminCookie = signIn.headers.getSetCookie().find((header) => /(?:__Secure-)?brt\.session_token=/i.test(header))?.split(";")[0];
      expect(adminCookie).toBeDefined();
    });

    test("T03-02/04: admin create, role change, disable, reset and session revocation are enforced", async () => {
      if (!app || !fixtureWriter || !adminCookie || !initialAdminId) throw new Error("Synthetic admin session was not initialized.");
      const email = `managed-user-${crypto.randomUUID()}@example.invalid`;
      const originalPassword = "synthetic-managed-password-old";
      const replacementPassword = "synthetic-managed-password-new";
      const finalPassword = "synthetic-managed-password-final";
      const create = await app.request("/api/admin/users", {
        method: "POST",
        headers: { "content-type": "application/json", origin: appOrigin, cookie: adminCookie },
        body: JSON.stringify({ name: "Synthetic managed user", email, password: originalPassword, role: "user" }),
      });
      expect(create.status).toBe(201);
      const user = await create.json() as { id: string; role: string };
      managedUserEmail = email;
      createdUserIds.push(user.id);
      expect(user.role).toBe("user");

      const userSignIn = await app.request("/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: appOrigin },
        body: JSON.stringify({ email, password: originalPassword }),
      });
      expect(userSignIn.status).toBe(200);
      const userCookie = userSignIn.headers.getSetCookie().find((header) => /(?:__Secure-)?brt\.session_token=/i.test(header))?.split(";")[0];
      expect(userCookie).toBeDefined();

      const productionIdentity = createIdentity(database!.db, {
        APP_ENV: "production",
        APP_ORIGIN: appOrigin,
        DATABASE_URL: appDatabaseUrl!,
        AUTH_SECRET: testAuthSecret,
        PORT: 3000,
        HOST: "127.0.0.1",
      });
      const productionApp = createApp({
        auth: productionIdentity,
        checkDatabase: async () => undefined,
        appOrigin,
        getClientAddress: () => "test-production-cookie-client",
        loginRateLimiter: createLoginRateLimiter(database!.client, testAuthSecret),
      });
      const productionSignIn = await productionApp.request("/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: appOrigin },
        body: JSON.stringify({ email, password: originalPassword }),
      });
      const productionCookie = productionSignIn.headers.getSetCookie().find((header) => /brt\.session_token=/i.test(header));
      expect(productionSignIn.status).toBe(200);
      expect(productionCookie).toBeDefined();
      expect(productionCookie).toContain("Secure");
      expect(productionCookie).toContain("HttpOnly");
      expect(productionCookie?.toLowerCase()).toContain("samesite=lax");

      const userAdminList = await app.request("/api/admin/users", { headers: { cookie: userCookie! } });
      expect(userAdminList.status).toBe(403);
      const adminList = await app.request("/api/admin/users", { headers: { cookie: adminCookie } });
      expect(adminList.status).toBe(200);
      const adminListText = await adminList.text();
      expect(adminListText).toContain(email);
      expect(adminListText).not.toContain(originalPassword);

      const roleChange = await app.request(`/api/admin/users/${user.id}/role`, {
        method: "PATCH",
        headers: { "content-type": "application/json", origin: appOrigin, cookie: adminCookie },
        body: JSON.stringify({ role: "editor" }),
      });
      expect(roleChange.status).toBe(200);
      expect((await app.request("/api/me", { headers: { cookie: userCookie! } })).status).toBe(401);

      const editorSignIn = await app.request("/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: appOrigin },
        body: JSON.stringify({ email, password: originalPassword }),
      });
      expect(editorSignIn.status).toBe(200);
      const editorCookie = editorSignIn.headers.getSetCookie().find((header) => /(?:__Secure-)?brt\.session_token=/i.test(header))?.split(";")[0];
      expect(editorCookie).toBeDefined();

      const disabled = await app.request(`/api/admin/users/${user.id}/disabled`, {
        method: "PATCH",
        headers: { "content-type": "application/json", origin: appOrigin, cookie: adminCookie },
        body: JSON.stringify({ disabled: true }),
      });
      expect(disabled.status).toBe(200);
      expect((await app.request("/api/me", { headers: { cookie: editorCookie! } })).status).toBe(401);
      const disabledSignIn = await app.request("/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: appOrigin },
        body: JSON.stringify({ email, password: originalPassword }),
      });
      expect(disabledSignIn.status).toBe(401);
      expect(disabledSignIn.headers.get("set-cookie")).toBeNull();

      const reset = await app.request(`/api/admin/users/${user.id}/password-reset`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: appOrigin, cookie: adminCookie },
        body: JSON.stringify({ password: replacementPassword }),
      });
      expect(reset.status).toBe(200);
      const enabled = await app.request(`/api/admin/users/${user.id}/disabled`, {
        method: "PATCH",
        headers: { "content-type": "application/json", origin: appOrigin, cookie: adminCookie },
        body: JSON.stringify({ disabled: false }),
      });
      expect(enabled.status).toBe(200);

      const oldPassword = await app.request("/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: appOrigin },
        body: JSON.stringify({ email, password: originalPassword }),
      });
      const newPassword = await app.request("/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: appOrigin },
        body: JSON.stringify({ email, password: replacementPassword }),
      });
      expect(oldPassword.status).toBe(401);
      expect(newPassword.status).toBe(200);
      const resetCookie = newPassword.headers.getSetCookie().find((header) => /(?:__Secure-)?brt\.session_token=/i.test(header))?.split(";")[0];
      expect(resetCookie).toBeDefined();

      const secondReset = await app.request(`/api/admin/users/${user.id}/password-reset`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: appOrigin, cookie: adminCookie },
        body: JSON.stringify({ password: finalPassword }),
      });
      expect(secondReset.status).toBe(200);
      expect((await app.request("/api/me", { headers: { cookie: resetCookie! } })).status).toBe(401);
      const finalSignIn = await app.request("/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: appOrigin },
        body: JSON.stringify({ email, password: finalPassword }),
      });
      expect(finalSignIn.status).toBe(200);

      const selfDemotion = await app.request(`/api/admin/users/${initialAdminId}/role`, {
        method: "PATCH",
        headers: { "content-type": "application/json", origin: appOrigin, cookie: adminCookie },
        body: JSON.stringify({ role: "user" }),
      });
      expect(selfDemotion.status).toBe(403);
      const auditRows = await fixtureWriter`
        SELECT action, changed_fields FROM audit_events WHERE entity_id = ${user.id} ORDER BY action
      ` as Array<{ action: string; changed_fields: string[] }>;
      expect(auditRows.map((row) => row.action)).toEqual([
        "identity.user.created",
        "identity.user.disabled",
        "identity.user.enabled",
        "identity.user.password_reset",
        "identity.user.password_reset",
        "identity.user.role_changed",
      ]);
      expect(JSON.stringify(auditRows)).not.toContain(originalPassword);
      expect(JSON.stringify(auditRows)).not.toContain(replacementPassword);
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

    test("T03-04: disabled accounts cannot sign in or receive a session", async () => {
      if (!app || !identity || !fixtureWriter) throw new Error("Identity test app was not initialized.");

      const userId = `disabled-test-user-${crypto.randomUUID()}`;
      const email = `disabled-${crypto.randomUUID()}@example.invalid`;
      const password = "synthetic-test-only-password";
      try {
        const authContext = await identity.$context;
        const passwordHash = await authContext.password.hash(password);
        await fixtureWriter`
          INSERT INTO "user" (id, name, email, "emailVerified", role, disabled)
          VALUES (${userId}, 'Synthetic disabled user', ${email}, true, 'user', true)
        `;
        await fixtureWriter`
          INSERT INTO account (id, "accountId", "providerId", "userId", password)
          VALUES (${`disabled-account-${crypto.randomUUID()}`}, ${userId}, 'credential', ${userId}, ${passwordHash})
        `;

        const signIn = await app.request("/api/auth/sign-in/email", {
          method: "POST",
          headers: { "content-type": "application/json", origin: appOrigin },
          body: JSON.stringify({ email, password }),
        });
        expect(signIn.status).toBe(401);
        expect(signIn.headers.get("set-cookie")).toBeNull();
        const sessions = await fixtureWriter`SELECT id FROM session WHERE "userId" = ${userId}`;
        expect(sessions).toEqual([]);
      } finally {
        await fixtureWriter`DELETE FROM "user" WHERE id = ${userId}`;
      }
    });

    test("T03-05: failed sign-ins are rate limited without storing raw account or client identifiers", async () => {
      if (!app || !fixtureWriter) throw new Error("Identity test app was not initialized.");

      const email = `rate-limit-${crypto.randomUUID()}@example.invalid`;
      const clientAddress = `198.51.100.${1 + Math.floor(Math.random() * 200)}`;
      if (managedUserEmail) {
        const knownAccountFailure = await app.request("/api/auth/sign-in/email", {
          method: "POST",
          headers: { "content-type": "application/json", origin: appOrigin, "x-test-client-address": `${clientAddress}-known` },
          body: JSON.stringify({ email: managedUserEmail, password: "synthetic-invalid-password" }),
        });
        const unknownAccountFailure = await app.request("/api/auth/sign-in/email", {
          method: "POST",
          headers: { "content-type": "application/json", origin: appOrigin, "x-test-client-address": `${clientAddress}-unknown` },
          body: JSON.stringify({ email: `unknown-${crypto.randomUUID()}@example.invalid`, password: "synthetic-invalid-password" }),
        });
        expect(knownAccountFailure.status).toBe(401);
        expect(unknownAccountFailure.status).toBe(401);
        expect(await knownAccountFailure.text()).toBe(await unknownAccountFailure.text());
      }
      const failures: number[] = [];
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const response = await app.request("/api/auth/sign-in/email", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: appOrigin,
            "x-test-client-address": clientAddress,
          },
          body: JSON.stringify({ email, password: "synthetic-wrong-password" }),
        });
        failures.push(response.status);
      }
      const limited = await app.request("/api/auth/sign-in/email", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: appOrigin,
          "x-test-client-address": clientAddress,
        },
        body: JSON.stringify({ email, password: "synthetic-wrong-password" }),
      });

      expect(failures).toEqual([401, 401, 401, 401, 401]);
      expect(limited.status).toBe(429);
      expect(await limited.json()).toMatchObject({
        error: { code: "RATE_LIMITED", message: "Unable to sign in right now" },
      });
      const records = await fixtureWriter`
        SELECT "scopeHash" FROM auth_login_limits
      ` as Array<{ scopeHash: string }>;
      expect(records.length).toBeGreaterThan(0);
      expect(records.every((record) => /^[0-9a-f]{64}$/.test(record.scopeHash))).toBe(true);
      expect(JSON.stringify(records)).not.toContain(email);
      expect(JSON.stringify(records)).not.toContain(clientAddress);

      const addressOnly = createLoginRateLimiter(database!.client, testAuthSecret);
      const repeatedAccountAttempts = await Promise.all(
        Array.from({ length: 5 }, (_, index) => addressOnly.registerAttempt(email, `${clientAddress}-distributed-${index}`)),
      );
      const accountHash = createHmac("sha256", testAuthSecret)
        .update(`account:${email.trim().normalize("NFKC").toLowerCase()}`)
        .digest("hex");
      const accountCounter = await fixtureWriter`
        SELECT attempts FROM auth_login_limits WHERE "scopeHash" = ${accountHash}
      ` as Array<{ attempts: number }>;
      expect(repeatedAccountAttempts.every((result) => !result.allowed)).toBe(true);
      expect(accountCounter).toEqual([{ attempts: 6 }]);

      const peerAddress = `203.0.113.${1 + Math.floor(Math.random() * 200)}`;
      const peerAttempts = await Promise.all(
        Array.from({ length: 60 }, (_, index) =>
          addressOnly.registerAttempt(`address-scope-${index}-${crypto.randomUUID()}@example.invalid`, peerAddress),
        ),
      );
      const peerLimited = await addressOnly.registerAttempt(
        `address-scope-final-${crypto.randomUUID()}@example.invalid`,
        peerAddress,
      );
      expect(peerAttempts.every((result) => result.allowed)).toBe(true);
      expect(peerLimited.allowed).toBe(false);
      expect(peerLimited.retryAfterSeconds).toBeGreaterThan(0);

      const blockedEmails = Array.from(
        { length: 5 },
        () => `blocked-peer-${crypto.randomUUID()}@example.invalid`,
      );
      const blockedAttempts = await Promise.all(
        blockedEmails.map((blockedEmail) => addressOnly.registerAttempt(blockedEmail, peerAddress)),
      );
      const blockedAccountHashes = blockedEmails.map((blockedEmail) =>
        createHmac("sha256", testAuthSecret)
          .update(`account:${blockedEmail.trim().normalize("NFKC").toLowerCase()}`)
          .digest("hex"),
      );
      const blockedRows = await fixtureWriter`
        SELECT "scopeHash" FROM auth_login_limits WHERE "scopeHash" = ANY(${blockedAccountHashes})
      `;
      const peerHash = createHmac("sha256", testAuthSecret).update(`address:${peerAddress}`).digest("hex");
      const peerCounter = await fixtureWriter`
        SELECT attempts FROM auth_login_limits WHERE "scopeHash" = ${peerHash}
      ` as Array<{ attempts: number }>;
      expect(blockedAttempts.every((result) => !result.allowed)).toBe(true);
      expect(blockedRows).toEqual([]);
      expect(peerCounter).toEqual([{ attempts: 61 }]);
    });

    test("T03-05: production server rejects a trusted proxy without a valid client IP before rate limiting", async () => {
      if (!appDatabaseUrl || !fixtureWriter) throw new Error("Identity test app was not initialized.");
      const api = startApi({
        APP_ENV: "production",
        APP_ORIGIN: appOrigin,
        DATABASE_URL: appDatabaseUrl,
        AUTH_SECRET: testAuthSecret,
        PORT: 0,
        HOST: "127.0.0.1",
        TRUSTED_PROXY_ADDRESSES: "127.0.0.1",
      });
      try {
        const before = await fixtureWriter`SELECT count(*)::int AS count FROM auth_login_limits` as Array<{ count: number }>;
        const response = await fetch(`http://127.0.0.1:${api.server.port}/api/auth/sign-in/email`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: appOrigin },
          body: JSON.stringify({ email: `proxy-${crypto.randomUUID()}@example.invalid`, password: "synthetic-invalid-password" }),
        });
        const after = await fixtureWriter`SELECT count(*)::int AS count FROM auth_login_limits` as Array<{ count: number }>;

        expect(response.status).toBe(503);
        expect(await response.text()).not.toContain("Trusted ingress proxy");
        expect(after).toEqual(before);
      } finally {
        await api.close();
      }
    });
  },
);

void identityTests;
