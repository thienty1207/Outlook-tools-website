import { SQL } from "bun";
import { createIdentity } from "../../apps/api/src/auth";
import { createDatabase } from "../../packages/db/src";

export type BrowserRole = "user" | "editor" | "admin";

export interface BrowserIdentityFixtures {
  prefix: string;
  password: string;
  users: Array<{ id: string; email: string; role: BrowserRole }>;
  cleanup(): Promise<void>;
}

function validateFixtureUrl(raw: string | undefined, label: string): URL {
  if (!raw) throw new Error(`${label} is required for TEST-03 browser fixtures.`);
  const url = new URL(raw);
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !["127.0.0.1", "localhost", "::1"].includes(url.hostname) ||
    !decodeURIComponent(url.pathname.slice(1)).endsWith("_test")
  ) throw new Error(`${label} must target loopback PostgreSQL with a _test database name.`);
  return url;
}

export async function createBrowserIdentityFixtures(roles: BrowserRole[]): Promise<BrowserIdentityFixtures> {
  const appUrl = Bun.env.BRT_TEST_APP_DATABASE_URL;
  const fixtureUrl = Bun.env.BRT_TEST_DATABASE_URL;
  const authSecret = Bun.env.BRT_TEST_AUTH_SECRET;
  const appDatabaseUrl = validateFixtureUrl(appUrl, "BRT_TEST_APP_DATABASE_URL");
  const writerUrl = validateFixtureUrl(fixtureUrl, "BRT_TEST_DATABASE_URL");
  if (!authSecret || authSecret.length < 32) throw new Error("BRT_TEST_AUTH_SECRET must be at least 32 characters.");
  if (appDatabaseUrl.host !== writerUrl.host || appDatabaseUrl.pathname !== writerUrl.pathname || appDatabaseUrl.username === writerUrl.username) {
    throw new Error("Browser fixtures require separate app and fixture roles on one isolated test database.");
  }

  const database = createDatabase(appUrl!);
  const fixtureWriter = new SQL(fixtureUrl!);
  const appRole = decodeURIComponent(appDatabaseUrl.username);
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(appRole)) {
    await Promise.all([database.close(), fixtureWriter.close()]);
    throw new Error("Browser fixture application role must use a simple PostgreSQL identifier.");
  }
  await fixtureWriter.unsafe(`
    GRANT USAGE ON SCHEMA public TO "${appRole}";
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."user", public.session, public.account, public.verification, public.auth_login_limits TO "${appRole}";
    GRANT SELECT, INSERT, DELETE ON TABLE public.email_favorites, public.email_favorite_topics TO "${appRole}";
    GRANT SELECT, INSERT ON TABLE public.properties, public.knowledge_topics TO "${appRole}";
    GRANT SELECT, INSERT, UPDATE ON TABLE public.content_revisions, public.service_codes, public.room_types, public.service_rate_revisions, public.templates TO "${appRole}";
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.content_revision_aliases, public.aliases, public.signatures TO "${appRole}";
    GRANT SELECT, INSERT, UPDATE ON TABLE public.payment_profiles TO "${appRole}";
    GRANT SELECT, INSERT ON TABLE public.audit_events TO "${appRole}";
  `);
  const prefix = `spec03-e2e-${crypto.randomUUID().slice(0, 8)}`;
  const password = `synthetic-e2e-${crypto.randomUUID()}-only`;
  const identity = createIdentity(database.db, {
    APP_ENV: "test",
    APP_ORIGIN: "http://127.0.0.1:4179",
    DATABASE_URL: appUrl!,
    AUTH_SECRET: authSecret,
    PORT: 4179,
    HOST: "127.0.0.1",
  });
  const passwordHash = await (await identity.$context).password.hash(password);
  const users: BrowserIdentityFixtures["users"] = [];

  try {
    for (const role of roles) {
      const id = crypto.randomUUID();
      const email = `${prefix}-${role}@example.invalid`;
      await fixtureWriter`
        INSERT INTO "user" (id, name, email, "emailVerified", role, disabled)
        VALUES (${id}, ${`Synthetic ${role} fixture`}, ${email}, true, ${role}, false)
      `;
      users.push({ id, email, role });
      await fixtureWriter`
        INSERT INTO account (id, "accountId", "providerId", "userId", password)
        VALUES (${crypto.randomUUID()}, ${id}, 'credential', ${id}, ${passwordHash})
      `;
    }
  } catch (error) {
    let cleanupError: unknown;
    try {
      const ids = users.map((user) => user.id);
      if (ids.length > 0) {
        await fixtureWriter`DELETE FROM audit_events WHERE entity_id = ANY(${ids}::text[])`;
        await fixtureWriter`DELETE FROM "user" WHERE id = ANY(${ids}::text[])`;
      }
    } catch (failure) {
      cleanupError = failure;
    } finally {
      await Promise.all([database.close(), fixtureWriter.close()]);
    }
    if (cleanupError) {
      throw new AggregateError(
        [cleanupError],
        "Browser fixture setup failed and cleanup also failed.",
        { cause: error },
      );
    }
    throw error;
  }

  return {
    prefix,
    password,
    users,
    async cleanup() {
      try {
        const createdByUi = await fixtureWriter`
          SELECT id FROM "user" WHERE email LIKE ${`${prefix}-created-%@example.invalid`}
        ` as Array<{ id: string }>;
        const ids = [...users.map((user) => user.id), ...createdByUi.map((user) => user.id)];
        if (ids.length > 0) {
          await fixtureWriter`DELETE FROM audit_events WHERE entity_id = ANY(${ids}::text[])`;
          await fixtureWriter`DELETE FROM "user" WHERE id = ANY(${ids}::text[])`;
        }
        await fixtureWriter`DELETE FROM auth_login_limits`;
        const counts = await fixtureWriter`
          SELECT (SELECT count(*)::int FROM "user") AS users,
                 (SELECT count(*)::int FROM session) AS sessions,
                 (SELECT count(*)::int FROM account) AS accounts,
                 (SELECT count(*)::int FROM audit_events) AS audit_events,
                 (SELECT count(*)::int FROM auth_login_limits) AS login_limits
        ` as Array<{ users: number; sessions: number; accounts: number; audit_events: number; login_limits: number }>;
        const remaining = Array.from(counts)[0];
        if (!remaining || Object.values(remaining).some((count) => Number(count) !== 0)) {
          throw new Error("Synthetic TEST-03 browser rows were not fully cleaned.");
        }
      } finally {
        await Promise.all([database.close(), fixtureWriter.close()]);
      }
    },
  };
}
