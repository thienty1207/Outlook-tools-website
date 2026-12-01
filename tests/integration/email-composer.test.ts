import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { SQL } from "bun";
import { createApp } from "../../apps/api/src/app";
import { createIdentity } from "../../apps/api/src/auth";
import { createLoginRateLimiter } from "../../apps/api/src/login-rate-limiter";
import {
  createCatalogService,
  createDatabase,
  createEmailFavoritesService,
  createKnowledgeBaseService,
  createTemplateService,
} from "../../packages/db/src";
import { migrateDatabase } from "../../packages/db/src/migrate";

const migrationUrl = Bun.env.BRT_TEST_DATABASE_URL;
const appUrl = Bun.env.BRT_TEST_APP_DATABASE_URL;
const cleanupUrl = Bun.env.BRT_TEST_CLEANUP_DATABASE_URL;
const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 16);
const appOrigin = "http://127.0.0.1:4197";
const users = {
  user: `email-composer-user-${suffix}`,
  otherUser: `email-composer-other-user-${suffix}`,
  editor: `email-composer-editor-${suffix}`,
  admin: `email-composer-admin-${suffix}`,
};
const password = `synthetic-email-composer-${crypto.randomUUID()}-only`;
const asOf = "2030-01-15";
let isolatedName: string | undefined;
let adminConnection: SQL | undefined;
let cleanupConnection: SQL | undefined;
let fixtureWriter: SQL | undefined;
let database: ReturnType<typeof createDatabase> | undefined;
let app: ReturnType<typeof createApp> | undefined;
let propertyId: string | undefined;
let emptyPropertyId: string | undefined;
let topicIds: Record<string, string> = {};
let serviceIds: Record<string, string> = {};
const cookies: Partial<Record<keyof typeof users, string>> = {};

function testUrl(raw: string | undefined, name: string, expected: "test" | "postgres"): URL | undefined {
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    const local = ["127.0.0.1", "localhost", "::1"].includes(url.hostname);
    const validDatabase = expected === "test"
      ? decodeURIComponent(url.pathname.slice(1)).endsWith("_test")
      : url.pathname === "/postgres";
    if (["postgres:", "postgresql:"].includes(url.protocol) && local && validDatabase) return url;
  } catch {
    // Return one safe validation error below without echoing credentials.
  }
  throw new Error(`${name} must target the expected loopback PostgreSQL database.`);
}

function databaseUrl(raw: string, name: string) {
  const url = new URL(raw);
  url.pathname = `/${name}`;
  return url.toString();
}

function role(raw: string) {
  const name = decodeURIComponent(new URL(raw).username);
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error("Test PostgreSQL role is invalid.");
  return `"${name}"`;
}

function requireTestConfiguration() {
  const migration = testUrl(migrationUrl, "BRT_TEST_DATABASE_URL", "test");
  const application = testUrl(appUrl, "BRT_TEST_APP_DATABASE_URL", "test");
  const cleanup = testUrl(cleanupUrl, "BRT_TEST_CLEANUP_DATABASE_URL", "postgres");
  if (!migration || !application || !cleanup) {
    if (Bun.env.BRT_REQUIRE_EMAIL_COMPOSER_TEST_DB === "1") {
      throw new Error("Email composer integration tests require isolated loopback PostgreSQL URLs.");
    }
    return false;
  }
  if (migration.host !== application.host || migration.pathname !== application.pathname || migration.username === application.username) {
    throw new Error("Email composer integration tests require separate app and migration roles on one isolated database.");
  }
  if (decodeURIComponent(cleanup.username) !== "postgres") {
    throw new Error("Email composer integration cleanup requires the disposable PostgreSQL administrator.");
  }
  return true;
}

const isolated = requireTestConfiguration();

describe.skipIf(!isolated)("SPEC-07 email composer on isolated PostgreSQL", () => {
  beforeAll(async () => {
    if (!migrationUrl || !appUrl || !cleanupUrl) throw new Error("SPEC-07 test database URLs are unavailable.");
    isolatedName = `brt_email_composer_${suffix}_test`;
    adminConnection = new SQL(databaseUrl(migrationUrl, "postgres"));
    cleanupConnection = new SQL(cleanupUrl);
    await adminConnection.unsafe(`CREATE DATABASE "${isolatedName}" OWNER ${role(migrationUrl)}`);
    await adminConnection.unsafe(`GRANT CONNECT ON DATABASE "${isolatedName}" TO ${role(appUrl)}`);
    const isolatedMigration = databaseUrl(migrationUrl, isolatedName);
    const isolatedApp = databaseUrl(appUrl, isolatedName);
    await migrateDatabase(isolatedMigration);
    fixtureWriter = new SQL(isolatedMigration);
    await fixtureWriter.unsafe(`
      GRANT USAGE ON SCHEMA public TO ${role(appUrl)};
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."user", public.session, public.account, public.verification, public.auth_login_limits TO ${role(appUrl)};
      GRANT SELECT ON TABLE public.properties, public.knowledge_topics, public.content_revisions, public.content_revision_aliases,
        public.aliases, public.service_codes, public.service_rate_revisions, public.templates, public.signatures TO ${role(appUrl)};
      GRANT SELECT, INSERT, DELETE ON TABLE public.email_favorites, public.email_favorite_topics TO ${role(appUrl)};
    `);
    database = createDatabase(isolatedApp);
    const knowledgeBase = createKnowledgeBaseService(database.db);
    const catalog = createCatalogService(database.db);
    const templates = createTemplateService(database.db);
    const emailFavorites = createEmailFavoritesService(database.db);
    const secret = Bun.env.BRT_TEST_AUTH_SECRET;
    if (!secret || secret.length < 32) throw new Error("SPEC-07 tests require an isolated authentication secret.");
    const identity = createIdentity(database.db, {
      APP_ENV: "test", APP_ORIGIN: appOrigin, DATABASE_URL: isolatedApp,
      AUTH_SECRET: secret, PORT: 4197, HOST: "127.0.0.1",
    });
    const passwordHash = await (await identity.$context).password.hash(password);
    for (const [kind, id] of Object.entries(users)) {
      await fixtureWriter`
        INSERT INTO "user" (id, name, email, role, "emailVerified", disabled)
        VALUES (${id}, ${`Synthetic ${kind}`}, ${`${id}@example.invalid`}, ${kind === "otherUser" ? "user" : kind}, true, false)
      `;
      await fixtureWriter`
        INSERT INTO account (id, "accountId", "providerId", "userId", password)
        VALUES (${crypto.randomUUID()}, ${id}, 'credential', ${id}, ${passwordHash})
      `;
    }

    propertyId = crypto.randomUUID();
    emptyPropertyId = crypto.randomUUID();
    await fixtureWriter`
      INSERT INTO properties (id, code, name) VALUES
        (${propertyId}::uuid, ${`EMAIL-${suffix}`.toUpperCase()}, 'Synthetic TEST-07 property'),
        (${emptyPropertyId}::uuid, ${`EMPTY-${suffix}`.toUpperCase()}, 'Synthetic empty property')
    `;

    topicIds = {
      welcome: crypto.randomUUID(),
      childPolicy: crypto.randomUUID(),
      employeePrice: crypto.randomUUID(),
      channelDirect: crypto.randomUUID(),
      channelAgent: crypto.randomUUID(),
      expired: crypto.randomUUID(),
    };
    const topicRows = [
      [topicIds.welcome, "WELCOME", "INFO", "Welcome {{guestName}} to {{propertyCode}}."],
      [topicIds.childPolicy, "CHILD_POLICY", "POLICY", "Child age: {{childAge}}."],
      [topicIds.employeePrice, "EMPLOYEE_PRICE", "POLICY", "Additional fee: {{employeeEnteredPriceVnd}} VND."],
      [topicIds.channelDirect, "CHANNEL_DIRECT", "POLICY", "Direct booking."],
      [topicIds.channelAgent, "CHANNEL_AGENT", "POLICY", "Agent booking."],
      [topicIds.expired, "EXPIRED_TOPIC", "INFO", "Expired synthetic topic."],
    ] as const;
    for (const [id, key] of topicRows) {
      await fixtureWriter`
        INSERT INTO knowledge_topics (id, property_id, topic_key)
        VALUES (${id}::uuid, ${propertyId}::uuid, ${key})
      `;
    }
    const revisionRows = [
      ["WELCOME", "INFO", "Welcome {{guestName}} to {{propertyCode}}.", "{}", "2031-01-01"],
      ["CHILD_POLICY", "POLICY", "Child age: {{childAge}}.", '{"childAge":{"min":0,"max":12}}', "2031-01-01"],
      ["EMPLOYEE_PRICE", "POLICY", "Additional fee: {{employeeEnteredPriceVnd}} VND.", '{"allowEmployeeEnteredPrice":true}', "2031-01-01"],
      ["CHANNEL_DIRECT", "POLICY", "Direct booking.", '{"applicableWhen":[{"field":"bookingChannel","equals":"DIRECT"}]}', "2031-01-01"],
      ["CHANNEL_AGENT", "POLICY", "Agent booking.", '{"applicableWhen":[{"field":"bookingChannel","equals":"AGENT"}]}', "2031-01-01"],
      ["EXPIRED_TOPIC", "INFO", "Expired synthetic topic.", "{}", "2030-01-01"],
    ] as const;
    for (const [topicKey, contentType, body, conditions, effectiveTo] of revisionRows) {
      await fixtureWriter`
        INSERT INTO content_revisions (
          property_id, topic_key, locale, label, content_type, body, conditions,
          effective_from, effective_to, status, revision, approved_by, approved_at
        ) VALUES (
          ${propertyId}::uuid, ${topicKey}, 'en', ${`Synthetic ${topicKey}`}, ${contentType}, ${body}, ${JSON.parse(conditions)}::jsonb,
          '2029-01-01', ${effectiveTo}, 'APPROVED', 1, ${users.admin}, now()
        )
      `;
    }

    await fixtureWriter`
      INSERT INTO templates (
        property_id, kind, locale, revision, status, subject_template, body_template,
        required_fields, approved_by, approved_at
      ) VALUES (
        ${propertyId}::uuid, 'EMAIL', 'en', 1, 'APPROVED', 'Hello {{guestName}}',
        '<p>{{bookingPolicy}}</p><p>{{services}}</p><p>{{signature}}</p>',
        '["guestName","bookingPolicy"]'::jsonb, ${users.admin}, now()
      )
    `;
    serviceIds = { effective: crypto.randomUUID(), expired: crypto.randomUUID() };
    await fixtureWriter`
      INSERT INTO service_codes (id, property_id, code, label_vi, label_en) VALUES
        (${serviceIds.effective}::uuid, ${propertyId}::uuid, ${`EMAIL-SVC-${suffix}`.toUpperCase()}, 'Synthetic service VI', 'Synthetic service EN'),
        (${serviceIds.expired}::uuid, ${propertyId}::uuid, ${`EMAIL-OLD-${suffix}`.toUpperCase()}, 'Expired service VI', 'Expired service EN')
    `;
    await fixtureWriter`
      INSERT INTO service_rate_revisions (
        service_code_id, amount_vnd, unit, effective_from, effective_to, status, revision, approved_by, approved_at
      ) VALUES
        (${serviceIds.effective}::uuid, 120000, 'PER_STAY', '2029-01-01', null, 'APPROVED', 1, ${users.admin}, now()),
        (${serviceIds.expired}::uuid, 50000, 'PER_STAY', '2028-01-01', '2030-01-01', 'APPROVED', 1, ${users.admin}, now())
    `;
    await fixtureWriter`
      INSERT INTO signatures (user_id, display_name, title, phone, email, body)
      VALUES (${users.user}, 'Synthetic Staff', 'Reservations', null, null, 'Synthetic signature')
    `;

    app = createApp({
      auth: identity,
      knowledgeBase,
      catalog,
      templates,
      emailFavorites,
      appOrigin,
      checkDatabase: async () => undefined,
      loginRateLimiter: createLoginRateLimiter(database.client, secret),
    } as Parameters<typeof createApp>[0]);
    for (const kind of Object.keys(users) as Array<keyof typeof users>) {
      const response = await app.request("/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: appOrigin },
        body: JSON.stringify({ email: `${users[kind]}@example.invalid`, password }),
      });
      if (!response.ok) throw new Error(`Synthetic SPEC-07 ${kind} login failed (${response.status}).`);
      const cookie = response.headers.getSetCookie()
        .find((header) => /(?:__Secure-)?brt\.session_token=/i.test(header))?.split(";")[0];
      if (!cookie) throw new Error(`Synthetic SPEC-07 ${kind} session cookie was not issued.`);
      cookies[kind] = cookie;
    }
  });

  afterAll(async () => {
    await database?.close();
    await fixtureWriter?.close();
    await adminConnection?.close();
    if (cleanupConnection && isolatedName) await cleanupConnection.unsafe(`DROP DATABASE IF EXISTS "${isolatedName}" WITH (FORCE)`);
    await cleanupConnection?.close();
    database = undefined;
    fixtureWriter = undefined;
    adminConnection = undefined;
    cleanupConnection = undefined;
    app = undefined;
    topicIds = {};
    serviceIds = {};
    for (const kind of Object.keys(cookies) as Array<keyof typeof cookies>) delete cookies[kind];
  });

  function headers(kind: keyof typeof users, json = true) {
    return new Headers({
      ...(cookies[kind] ? { cookie: cookies[kind]! } : {}),
      origin: appOrigin,
      ...(json ? { "content-type": "application/json" } : {}),
    });
  }

  function generation(overrides: Record<string, unknown> = {}) {
    if (!propertyId) throw new Error("Synthetic SPEC-07 property is unavailable.");
    return {
      propertyId,
      locale: "en",
      asOf,
      topicKeys: ["WELCOME"],
      variables: {},
      guestName: "Alex",
      ...overrides,
    };
  }

  async function favorite(kind: keyof typeof users, topicIds: string[]) {
    if (!propertyId || !app) throw new Error("Synthetic SPEC-07 favorite setup is unavailable.");
    const response = await app.request("/api/me/favorites", {
      method: "POST",
      headers: headers(kind),
      body: JSON.stringify({ label: "Arrival set", propertyId, locale: "en", topicIds }),
    });
    return { response, body: await response.json() as { item?: { id: string; topicIds: string[] }; error?: { code: string }; requestId?: string } };
  }

  test("generation requires authentication, rejects client rate overrides, and enforces the exact 32 KiB body cap", async () => {
    if (!app || !propertyId) throw new Error("SPEC-07 setup is missing.");
    const unauthenticated = await app.request("/api/email/generate", {
      method: "POST", headers: { "content-type": "application/json", origin: appOrigin },
      body: JSON.stringify(generation()),
    });
    expect(unauthenticated.status).toBe(401);

    const override = generation({ variables: { rateVnd: "1", serviceItems: [] } });
    const invalid = await app.request("/api/email/generate", {
      method: "POST", headers: headers("user"), body: JSON.stringify(override),
    });
    expect(invalid.status).toBe(422);

    const base = JSON.stringify(generation());
    const exactBody = `${base}${" ".repeat(32 * 1024 - new TextEncoder().encode(base).byteLength)}`;
    const exact = await app.request("/api/email/generate", {
      method: "POST", headers: headers("user"), body: exactBody,
    });
    expect(exact.status).toBe(200);
    expect(exact.headers.get("cache-control")).toBe("no-store");
    const oversized = await app.request("/api/email/generate", {
      method: "POST", headers: headers("user"), body: `${exactBody} `,
    });
    expect(oversized.status).toBe(413);
  });

  test("T07-03/T07-05: generation resolves exact approved sources, rate revisions, signatures, and sanitized transient content", async () => {
    if (!app || !propertyId || !fixtureWriter) throw new Error("SPEC-07 setup is missing.");
    const before = await fixtureWriter`
      SELECT (SELECT count(*)::int FROM email_favorites) AS favorites,
             (SELECT count(*)::int FROM audit_events) AS audits
    ` as Array<{ favorites: number; audits: number }>;
    const response = await app.request("/api/email/generate", {
      method: "POST", headers: headers("user"),
      body: JSON.stringify(generation({
        topicKeys: ["WELCOME", "WELCOME", "CHILD_POLICY"],
        guestName: "<img src=x onerror=alert(1)>",
        variables: {
          childAge: 8,
          serviceItems: [{ serviceCodeId: serviceIds.effective, quantity: 2 }],
        },
      })),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-request-id")).toBeTruthy();
    const body = await response.json() as {
      draft: { subject: string; html: string; text: string; ready: boolean; revisions: { template: { revision: number }; topics: Array<{ topicKey: string }>; services: Array<{ revision: number }> } };
      issues: unknown[];
      requestId: string;
    };
    expect(body.draft.ready).toBe(true);
    expect(body.draft.subject).toContain("&lt;img");
    expect(body.draft.html).not.toContain("<img");
    expect(body.draft.html).toContain("Synthetic Staff");
    expect(body.draft.text).toContain("120000 VND / PER_STAY · quantity 2");
    expect(body.draft.text).toContain(`EMAIL-${suffix.toUpperCase()}`);
    expect(body.draft.revisions.template.revision).toBe(1);
    expect(body.draft.revisions.topics.map((topic) => topic.topicKey)).toEqual(["WELCOME", "CHILD_POLICY"]);
    expect(body.draft.revisions.services).toHaveLength(1);
    const after = await fixtureWriter`
      SELECT (SELECT count(*)::int FROM email_favorites) AS favorites,
             (SELECT count(*)::int FROM audit_events) AS audits,
             (SELECT count(*)::int FROM content_revisions WHERE body LIKE '%<img src=x onerror=alert(1)>%') AS guest_rows
    ` as Array<{ favorites: number; audits: number; guest_rows: number }>;
    expect(after[0]).toEqual({ favorites: before[0]?.favorites, audits: before[0]?.audits, guest_rows: 0 });
  });

  test("T07-03/T07-04/T07-05: missing context, conflicting policies, absent locale, and expired rates block without fallback", async () => {
    if (!app || !propertyId) throw new Error("SPEC-07 setup is missing.");
    const missingContext = await app.request("/api/email/generate", {
      method: "POST", headers: headers("user"),
      body: JSON.stringify(generation({ topicKeys: ["CHILD_POLICY"] })),
    });
    expect(missingContext.status).toBe(422);
    expect(await missingContext.json()).toMatchObject({ draft: { ready: false }, issues: [{ code: "MISSING_CONTEXT" }] });

    const conflict = await app.request("/api/email/generate", {
      method: "POST", headers: headers("user"),
      body: JSON.stringify(generation({ topicKeys: ["CHANNEL_DIRECT", "CHANNEL_AGENT"], variables: { bookingChannel: "DIRECT" } })),
    });
    expect(conflict.status).toBe(422);
    const conflictBody = await conflict.json() as { draft: { ready: boolean }; issues: Array<{ code: string }> };
    expect(conflictBody.draft.ready).toBe(false);
    expect(conflictBody.issues.map((issue) => issue.code)).toContain("POLICY_CONFLICT");

    const missingLocale = await app.request("/api/email/generate", {
      method: "POST", headers: headers("user"),
      body: JSON.stringify(generation({ locale: "vi" })),
    });
    expect(missingLocale.status).toBe(422);
    const missingLocaleBody = await missingLocale.json() as { draft: { ready: boolean }; issues: Array<{ code: string }> };
    expect(missingLocaleBody.draft.ready).toBe(false);
    expect(missingLocaleBody.issues.map((issue) => issue.code)).toContain("TOPIC_UNAVAILABLE");

    const expiredRate = await app.request("/api/email/generate", {
      method: "POST", headers: headers("user"),
      body: JSON.stringify(generation({ variables: { serviceItems: [{ serviceCodeId: serviceIds.expired }] } })),
    });
    expect(expiredRate.status).toBe(422);
    expect(await expiredRate.json()).toMatchObject({ draft: { ready: false }, issues: [{ code: "CATALOG_RATE_UNAVAILABLE" }] });

    const stale = await app.request("/api/email/generate", {
      method: "POST", headers: headers("user"), body: JSON.stringify(generation({ topicKeys: ["EXPIRED_TOPIC"] })),
    });
    expect(stale.status).toBe(422);
    expect(await stale.json()).toMatchObject({ draft: { ready: false }, issues: [{ code: "TOPIC_UNAVAILABLE" }] });
  });

  test("employee-entered prices require an approved policy token and explicit permission", async () => {
    if (!app) throw new Error("SPEC-07 setup is missing.");
    const denied = await app.request("/api/email/generate", {
      method: "POST", headers: headers("user"),
      body: JSON.stringify(generation({ topicKeys: ["WELCOME"], variables: { employeeEnteredPriceVnd: "50000" } })),
    });
    expect(denied.status).toBe(422);
    expect(await denied.json()).toMatchObject({ issues: [{ code: "EMPLOYEE_PRICE_NOT_ALLOWED" }] });

    const allowed = await app.request("/api/email/generate", {
      method: "POST", headers: headers("user"),
      body: JSON.stringify(generation({ topicKeys: ["EMPLOYEE_PRICE"], variables: { employeeEnteredPriceVnd: "50000" } })),
    });
    expect(allowed.status).toBe(200);
    const result = await allowed.json() as { draft: { ready: boolean; text: string } };
    expect(result.draft.ready).toBe(true);
    expect(result.draft.text).toContain("50000 VND");
  });

  test("T07-06/T07-07/T07-08: favorites stay owner-scoped metadata and stale IDs must be re-resolved", async () => {
    if (!app || !propertyId || !emptyPropertyId || !fixtureWriter) throw new Error("SPEC-07 setup is missing.");
    const created = await favorite("user", [topicIds.welcome, topicIds.expired]);
    expect(created.response.status).toBe(201);
    const favoriteId = created.body.item?.id;
    expect(favoriteId).toBeTruthy();
    expect(created.body.item?.topicIds).toEqual([topicIds.welcome, topicIds.expired]);

    const otherOwnerList = await app.request("/api/me/favorites", { headers: headers("otherUser", false) });
    expect(otherOwnerList.status).toBe(200);
    expect(await otherOwnerList.json()).toMatchObject({ items: [] });
    const beforeDenied = await fixtureWriter`SELECT count(*)::int AS count FROM email_favorites` as Array<{ count: number }>;
    const otherUserDelete = await app.request(`/api/me/favorites/${favoriteId}`, {
      method: "DELETE", headers: headers("otherUser", false),
    });
    expect(otherUserDelete.status).toBe(403);
    const adminDelete = await app.request(`/api/me/favorites/${favoriteId}`, {
      method: "DELETE", headers: headers("admin", false),
    });
    expect(adminDelete.status).toBe(403);
    const editorDelete = await app.request(`/api/me/favorites/${favoriteId}`, {
      method: "DELETE", headers: headers("editor", false),
    });
    expect(editorDelete.status).toBe(403);
    const afterDenied = await fixtureWriter`SELECT count(*)::int AS count FROM email_favorites` as Array<{ count: number }>;
    expect(Number(afterDenied[0]?.count)).toBe(Number(beforeDenied[0]?.count));

    const mismatchedPropertyFavorite = await app.request("/api/me/favorites", {
      method: "POST", headers: headers("user"),
      body: JSON.stringify({ label: "Invalid property mapping", propertyId: emptyPropertyId, locale: "en", topicIds: [topicIds.welcome] }),
    });
    expect(mismatchedPropertyFavorite.status).toBe(422);
    const afterInvalidCreate = await fixtureWriter`SELECT count(*)::int AS count FROM email_favorites` as Array<{ count: number }>;
    expect(Number(afterInvalidCreate[0]?.count)).toBe(Number(beforeDenied[0]?.count));

    const ownerList = await app.request(`/api/me/favorites?propertyId=${propertyId}&locale=en`, { headers: headers("user", false) });
    expect(ownerList.status).toBe(200);
    const listed = await ownerList.json() as { items: Array<{ id: string; topicIds: string[]; label: string }> };
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0]).toMatchObject({ id: favoriteId, topicIds: [topicIds.welcome, topicIds.expired], label: "Arrival set" });
    expect(listed.items[0]).not.toHaveProperty("body");
    expect(listed.items[0]).not.toHaveProperty("revision");
    expect(listed.items[0]).not.toHaveProperty("draft");
    const invalidFilter = await app.request(`/api/me/favorites?propertyId=${propertyId}`, { headers: headers("user", false) });
    expect(invalidFilter.status).toBe(422);
    const staleGeneration = await app.request("/api/email/generate", {
      method: "POST", headers: headers("user"), body: JSON.stringify(generation({ topicKeys: ["EXPIRED_TOPIC"] })),
    });
    expect(staleGeneration.status).toBe(422);

    const emptyState = await app.request("/api/email/generate", {
      method: "POST", headers: headers("user"), body: JSON.stringify(generation({ propertyId: emptyPropertyId })),
    });
    expect(emptyState.status).toBe(422);
    const emptyBody = await emptyState.json() as { draft: { ready: boolean }; issues: Array<{ code: string }> };
    expect(emptyBody.draft.ready).toBe(false);
    expect(emptyBody.issues.map((issue) => issue.code)).toContain("TOPIC_UNAVAILABLE");

    const before = await fixtureWriter`SELECT count(*)::int AS count FROM email_favorites` as Array<{ count: number }>;
    const ownerRow = await fixtureWriter`SELECT owner_id FROM email_favorites WHERE id = ${favoriteId}::uuid` as Array<{ owner_id: string }>;
    const ownerSessionResponse = await app.request("/api/me", { headers: headers("user", false) });
    const ownerSession = await ownerSessionResponse.json() as { id: string };
    expect(ownerRow[0]?.owner_id).toBe(users.user);
    expect(ownerSession.id).toBe(users.user);
    const ownerDelete = await app.request(`/api/me/favorites/${favoriteId}`, {
      method: "DELETE", headers: headers("user", false),
    });
    expect(ownerDelete.status).toBe(204);
    const after = await fixtureWriter`SELECT count(*)::int AS count FROM email_favorites` as Array<{ count: number }>;
    expect(Number(after[0]?.count)).toBe(Number(before[0]?.count) - 1);
  });
});
