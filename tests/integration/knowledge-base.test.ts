import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { SQL } from "bun";
import { createKnowledgeBaseService } from "../../packages/db/src/knowledge-base";
import { createDatabase } from "../../packages/db/src";
import { migrateDatabase } from "../../packages/db/src/migrate";
import { createApp } from "../../apps/api/src/app";
import { createIdentity } from "../../apps/api/src/auth";
import { createLoginRateLimiter } from "../../apps/api/src/login-rate-limiter";

const migrationUrl = Bun.env.BRT_TEST_DATABASE_URL;
const appUrl = Bun.env.BRT_TEST_APP_DATABASE_URL;
const cleanupUrl = Bun.env.BRT_TEST_CLEANUP_DATABASE_URL;
const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 16);
const appOrigin = "http://127.0.0.1:4180";
const testPassword = `synthetic-kb-${crypto.randomUUID()}-only`;
const actorIds = {
  user: `kb-user-${suffix}`,
  editor: `kb-editor-${suffix}`,
  admin: `kb-admin-${suffix}`,
};
let database: ReturnType<typeof createDatabase> | undefined;
let fixtureWriter: SQL | undefined;
let adminConnection: SQL | undefined;
let cleanupConnection: SQL | undefined;
let knowledgeBase: ReturnType<typeof createKnowledgeBaseService> | undefined;
let app: ReturnType<typeof createApp> | undefined;
let authCookies: Partial<Record<keyof typeof actorIds, string>> = {};
let isolatedDatabaseName: string | undefined;

function databaseUrl(raw: string, databaseName: string): string {
  const url = new URL(raw);
  url.pathname = `/${databaseName}`;
  return url.toString();
}

function postgresRole(raw: string): string {
  const role = decodeURIComponent(new URL(raw).username);
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(role)) {
    throw new Error("TEST-04 database role names must use simple PostgreSQL identifiers.");
  }
  return `"${role}"`;
}

function isLoopbackPostgresUrl(raw: string | undefined): boolean {
  if (!raw) return false;
  try {
    const url = new URL(raw);
    return ["postgres:", "postgresql:"].includes(url.protocol)
      && ["127.0.0.1", "localhost", "::1"].includes(url.hostname);
  } catch {
    return false;
  }
}

function isIsolatedTestUrl(raw: string | undefined): boolean {
  if (!raw) return false;
  try {
    const url = new URL(raw);
    return ["postgres:", "postgresql:"].includes(url.protocol)
      && ["127.0.0.1", "localhost", "::1"].includes(url.hostname)
      && decodeURIComponent(url.pathname.slice(1)).endsWith("_test");
  } catch {
    return false;
  }
}

if (Bun.env.BRT_REQUIRE_IDENTITY_TEST_DB === "1" && (!isIsolatedTestUrl(migrationUrl) || !isIsolatedTestUrl(appUrl) || !isLoopbackPostgresUrl(cleanupUrl))) {
  throw new Error("Set separate loopback PostgreSQL _test URLs for migration and application roles plus a loopback cleanup URL.");
}

describe.skipIf(!isIsolatedTestUrl(migrationUrl) || !isIsolatedTestUrl(appUrl) || !isLoopbackPostgresUrl(cleanupUrl))(
  "TEST-04 Knowledge Base on isolated PostgreSQL",
  () => {
    beforeAll(async () => {
      if (!migrationUrl || !appUrl || !cleanupUrl) throw new Error("TEST-04 requires isolated PostgreSQL migration, app, and cleanup role URLs.");
      const writer = new URL(migrationUrl);
      const appDatabase = new URL(appUrl);
      if (writer.host !== appDatabase.host || writer.pathname !== appDatabase.pathname || writer.username === appDatabase.username) {
        throw new Error("TEST-04 requires separate app and migration roles on one isolated PostgreSQL server.");
      }
      const migrator = postgresRole(migrationUrl);
      const appRole = postgresRole(appUrl);
      const cleanup = new URL(cleanupUrl);
      if (decodeURIComponent(cleanup.username) !== "postgres" || cleanup.pathname !== "/postgres") {
        throw new Error("TEST-04 cleanup must use the local disposable PostgreSQL container superuser and postgres database.");
      }
      isolatedDatabaseName = `brt_kb_${suffix}_test`;
      adminConnection = new SQL(databaseUrl(migrationUrl, "postgres"));
      cleanupConnection = new SQL(cleanupUrl);
      await adminConnection.unsafe(`CREATE DATABASE ${isolatedDatabaseName} OWNER ${migrator}`);
      await adminConnection.unsafe(`GRANT CONNECT ON DATABASE ${isolatedDatabaseName} TO ${appRole}`);

      const isolatedMigrationUrl = databaseUrl(migrationUrl, isolatedDatabaseName);
      const isolatedAppUrl = databaseUrl(appUrl, isolatedDatabaseName);
      await migrateDatabase(isolatedMigrationUrl);
      fixtureWriter = new SQL(isolatedMigrationUrl);
      await fixtureWriter.unsafe(`
        GRANT USAGE ON SCHEMA public TO ${appRole};
        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."user", public.session, public.account, public.verification, public.auth_login_limits TO ${appRole};
        GRANT SELECT, INSERT ON TABLE public.audit_events TO ${appRole};
        GRANT SELECT ON TABLE public.properties, public.knowledge_topics, public.aliases, public.content_revisions, public.content_revision_aliases, public.service_codes TO ${appRole};
        GRANT INSERT ON TABLE public.properties, public.knowledge_topics TO ${appRole};
        GRANT INSERT, UPDATE ON TABLE public.content_revisions TO ${appRole};
        GRANT INSERT, DELETE ON TABLE public.content_revision_aliases TO ${appRole};
        GRANT INSERT, DELETE ON TABLE public.aliases TO ${appRole};
      `);
      database = createDatabase(isolatedAppUrl);
      knowledgeBase = createKnowledgeBaseService(database.db);
      const testAuthSecret = Bun.env.BRT_TEST_AUTH_SECRET;
      if (!testAuthSecret || testAuthSecret.length < 32) throw new Error("TEST-04 needs an isolated authentication secret.");
      const identity = createIdentity(database.db, {
        APP_ENV: "test",
        APP_ORIGIN: appOrigin,
        DATABASE_URL: isolatedAppUrl,
        AUTH_SECRET: testAuthSecret,
        PORT: 4180,
        HOST: "127.0.0.1",
      });
      const passwordHash = await (await identity.$context).password.hash(testPassword);
      for (const [role, id] of Object.entries(actorIds)) {
        await fixtureWriter`
          INSERT INTO "user" (id, name, email, role, "emailVerified", disabled)
          VALUES (${id}, ${`Synthetic ${role} fixture`}, ${`${id}@example.invalid`}, ${role}, true, false)
        `;
        await fixtureWriter`
          INSERT INTO account (id, "accountId", "providerId", "userId", password)
          VALUES (${crypto.randomUUID()}, ${id}, 'credential', ${id}, ${passwordHash})
        `;
      }
      app = createApp({
        auth: identity,
        knowledgeBase,
        checkDatabase: async () => undefined,
        appOrigin,
        loginRateLimiter: createLoginRateLimiter(database.client, testAuthSecret),
      });
      for (const role of Object.keys(actorIds) as Array<keyof typeof actorIds>) {
        const signIn = await app.request("/api/auth/sign-in/email", {
          method: "POST",
          headers: { "content-type": "application/json", origin: appOrigin },
          body: JSON.stringify({ email: `${actorIds[role]}@example.invalid`, password: testPassword }),
        });
        if (!signIn.ok) throw new Error(`Synthetic TEST-04 ${role} login failed (${signIn.status}).`);
        const cookie = signIn.headers.getSetCookie().find((header) => /(?:__Secure-)?brt\.session_token=/i.test(header))?.split(";")[0];
        if (!cookie) throw new Error(`Synthetic TEST-04 ${role} session cookie was not issued.`);
        authCookies[role] = cookie;
      }
    });

    afterAll(async () => {
      try {
        await database?.close();
        await fixtureWriter?.close();
      } finally {
        database = undefined;
        fixtureWriter = undefined;
        knowledgeBase = undefined;
        app = undefined;
        authCookies = {};
        if (cleanupConnection && isolatedDatabaseName) {
          await cleanupConnection.unsafe(`DROP DATABASE IF EXISTS ${isolatedDatabaseName} WITH (FORCE)`);
        }
        await cleanupConnection?.close();
        await adminConnection?.close();
        cleanupConnection = undefined;
        adminConnection = undefined;
        isolatedDatabaseName = undefined;
      }
    });

    test("T04-06: fresh test database has no property or approved-content fixtures", async () => {
      if (!app || !authCookies.user) throw new Error("TEST-04 API fixtures are unavailable.");
      const properties = await app.request("/api/kb/properties", { headers: { cookie: authCookies.user } });
      const topics = await app.request(`/api/kb/topics?propertyId=${crypto.randomUUID()}&locale=vi&asOf=2026-03-01`, { headers: { cookie: authCookies.user } });
      expect(properties.status).toBe(200);
      expect(await properties.json()).toEqual({ items: [] });
      expect((await topics.json()).items).toEqual([]);
    });

    test("T04-02: returns only approved, effective content for the selected property and locale", async () => {
      if (!knowledgeBase) throw new Error("Knowledge Base service is unavailable.");
      const propertyA = await knowledgeBase.createProperty({ code: `KB-A-${suffix}`, name: "Synthetic property A" }, actorIds.admin);
      const propertyB = await knowledgeBase.createProperty({ code: `KB-B-${suffix}`, name: "Synthetic property B" }, actorIds.admin);

      const effective = await knowledgeBase.createDraft({
        propertyId: propertyA.id,
        topicKey: "child_policy",
        locale: "vi",
        label: "Synthetic child policy VI",
        contentType: "POLICY",
        body: "Synthetic approved policy text.",
        conditions: { childAge: { max: 11 } },
        effectiveFrom: "2026-01-01",
        effectiveTo: null,
        aliasesByLocale: { vi: ["chính sách trẻ em"], en: ["child policy"] },
      }, actorIds.editor);
      await knowledgeBase.approveDraft(effective.id, "Synthetic approval for isolated TEST-04", actorIds.admin);

      await knowledgeBase.createDraft({
        propertyId: propertyA.id,
        topicKey: "child_policy",
        locale: "en",
        label: "Synthetic child policy EN draft",
        contentType: "POLICY",
        body: "Synthetic draft; not available to users.",
        conditions: {},
        effectiveFrom: "2026-01-01",
      }, actorIds.editor);

      const expired = await knowledgeBase.createDraft({
        propertyId: propertyA.id,
        topicKey: "expired_policy",
        locale: "vi",
        label: "Synthetic expired policy",
        contentType: "POLICY",
        body: "Synthetic expired policy text.",
        conditions: {},
        effectiveFrom: "2025-01-01",
        effectiveTo: "2025-12-31",
      }, actorIds.editor);
      await knowledgeBase.approveDraft(expired.id, "Synthetic expired test record", actorIds.admin);

      const otherProperty = await knowledgeBase.createDraft({
        propertyId: propertyB.id,
        topicKey: "child_policy",
        locale: "vi",
        label: "Synthetic other-property policy",
        contentType: "POLICY",
        body: "Synthetic policy from a different property.",
        conditions: {},
        effectiveFrom: "2026-01-01",
      }, actorIds.editor);
      await knowledgeBase.approveDraft(otherProperty.id, "Synthetic property isolation test", actorIds.admin);

      const listed = await knowledgeBase.listApprovedTopics({
        propertyId: propertyA.id,
        locale: "vi",
        asOf: "2026-03-15",
        page: 1,
        limit: 100,
      });
      expect(listed.items.map((item) => item.topicKey)).toEqual(["child_policy"]);
      expect(listed.items[0]).toMatchObject({
        revisionId: effective.id,
        label: "Synthetic child policy VI",
      });
      expect((await knowledgeBase.listApprovedTopics({
        propertyId: propertyA.id,
        locale: "en",
        asOf: "2026-03-15",
        page: 1,
        limit: 100,
      })).items).toEqual([]);
      expect((await knowledgeBase.listApprovedTopics({
        propertyId: propertyA.id,
        locale: "vi",
        asOf: "2026-12-01",
        page: 1,
        limit: 100,
      })).items).toHaveLength(1);
      expect((await knowledgeBase.listApprovedTopics({
        propertyId: propertyB.id,
        locale: "vi",
        asOf: "2026-03-15",
        page: 1,
        limit: 100,
      })).items.map((item) => item.topicKey)).toEqual(["child_policy"]);
    });

    test("T04-03: an approved revision stays unchanged when a new draft is created", async () => {
      if (!knowledgeBase) throw new Error("Knowledge Base service is unavailable.");
      const property = await knowledgeBase.createProperty({ code: `KB-V-${suffix}`, name: "Synthetic version property" }, actorIds.admin);
      const approved = await knowledgeBase.createDraft({
        propertyId: property.id,
        topicKey: "refund_policy",
        locale: "en",
        label: "Synthetic approved refund policy",
        contentType: "POLICY",
        body: "Original approved synthetic content.",
        conditions: {},
        effectiveFrom: "2026-01-01",
      }, actorIds.editor);
      await knowledgeBase.approveDraft(approved.id, "Owner approval recorded for this test", actorIds.admin);

      await knowledgeBase.createDraft({
        propertyId: property.id,
        topicKey: "refund_policy",
        locale: "en",
        label: "Synthetic draft refund policy",
        contentType: "POLICY",
        body: "Proposed changed synthetic content.",
        conditions: { applicableWhen: [{ field: "paymentMethod", equals: "CARD" }] },
        effectiveFrom: "2027-01-01",
      }, actorIds.editor);

      const revisions = await knowledgeBase.listRevisions({
        propertyId: property.id,
        locale: "en",
        topicKey: "refund_policy",
        page: 1,
        limit: 100,
      });
      expect(revisions.items.map((item) => [item.revision, item.status])).toEqual([[2, "DRAFT"], [1, "APPROVED"]]);
      expect(revisions.items[1]).toMatchObject({
        id: approved.id,
        body: "Original approved synthetic content.",
        approval: {
          actorId: actorIds.admin,
          reason: "Owner approval recorded for this test",
        },
      });
      expect(revisions.items[1]?.approval?.occurredAt).toBeTruthy();
    });

    test("T04-03: public search uses only aliases from the effective approved revision", async () => {
      if (!knowledgeBase) throw new Error("Knowledge Base service is unavailable.");
      const property = await knowledgeBase.createProperty({ code: `KB-AL-${suffix}`, name: "Synthetic alias revision property" }, actorIds.admin);
      const approved = await knowledgeBase.createDraft({
        propertyId: property.id,
        topicKey: "payment_policy",
        locale: "en",
        label: "Synthetic approved payment policy",
        contentType: "POLICY",
        body: "Approved revision content for alias regression test.",
        conditions: {},
        effectiveFrom: "2026-01-01",
        effectiveTo: "2026-12-31",
        aliasesByLocale: { en: ["approved legacy alias"] },
      }, actorIds.editor);
      await knowledgeBase.approveDraft(approved.id, "Synthetic approved alias fixture", actorIds.admin);

      const draft = await knowledgeBase.createDraft({
        propertyId: property.id,
        topicKey: "payment_policy",
        locale: "en",
        label: "Synthetic future payment policy",
        contentType: "POLICY",
        body: "Future draft content for alias regression test.",
        conditions: {},
        effectiveFrom: "2027-01-01",
        aliasesByLocale: { en: ["draft only alias"] },
      }, actorIds.editor);

      const oldAlias = await knowledgeBase.searchApprovedTopics({
        q: "approved legacy alias", propertyId: property.id, locale: "en", asOf: "2026-06-01", page: 1, limit: 100,
      });
      const draftAlias = await knowledgeBase.searchApprovedTopics({
        q: "draft only alias", propertyId: property.id, locale: "en", asOf: "2026-06-01", page: 1, limit: 100,
      });
      expect(oldAlias.items.map((item) => item.revisionId)).toEqual([approved.id]);
      expect(draftAlias.items).toEqual([]);

      await knowledgeBase.approveDraft(draft.id, "Synthetic future alias approval", actorIds.admin);
      const futureAlias = await knowledgeBase.searchApprovedTopics({
        q: "draft only alias", propertyId: property.id, locale: "en", asOf: "2027-03-01", page: 1, limit: 100,
      });
      expect(futureAlias.items.map((item) => item.revisionId)).toEqual([draft.id]);
    });

    test("T04-03: aliases-only PATCH updates a draft without an empty revision update", async () => {
      if (!app || !knowledgeBase || !authCookies.editor) throw new Error("Knowledge Base API fixtures are unavailable.");
      const property = await knowledgeBase.createProperty({ code: `KB-AP-${suffix}`, name: "Synthetic alias patch property" }, actorIds.admin);
      const draft = await knowledgeBase.createDraft({
        propertyId: property.id,
        topicKey: "breakfast_policy",
        locale: "en",
        label: "Synthetic breakfast policy",
        contentType: "INFO",
        body: "Synthetic content used only by the isolated alias PATCH test.",
        conditions: {},
        effectiveFrom: "2026-01-01",
      }, actorIds.editor);

      const patched = await app.request(`/api/admin/kb/revisions/${draft.id}`, {
        method: "PATCH",
        headers: { cookie: authCookies.editor, origin: appOrigin, "content-type": "application/json" },
        body: JSON.stringify({ aliasesByLocale: { en: ["breakfast hours alias"] } }),
      });
      expect(patched.status).toBe(200);
      expect((await patched.json()).id).toBe(draft.id);

      const beforeApproval = await knowledgeBase.searchApprovedTopics({
        q: "breakfast hours alias", propertyId: property.id, locale: "en", asOf: "2026-03-01", page: 1, limit: 100,
      });
      expect(beforeApproval.items).toEqual([]);

      await knowledgeBase.approveDraft(draft.id, "Synthetic alias PATCH approval", actorIds.admin);
      const afterApproval = await knowledgeBase.searchApprovedTopics({
        q: "breakfast hours alias", propertyId: property.id, locale: "en", asOf: "2026-03-01", page: 1, limit: 100,
      });
      expect(afterApproval.items.map((item) => item.revisionId)).toEqual([draft.id]);
    });

    test("T04-03: concurrent draft creation assigns unique revision numbers and complete audit rows", async () => {
      const service = knowledgeBase;
      const writer = fixtureWriter;
      if (!service || !writer) throw new Error("Knowledge Base test fixtures are unavailable.");
      const property = await service.createProperty({ code: `KB-CR-${suffix}`, name: "Synthetic concurrent revision property" }, actorIds.admin);
      const created = await Promise.all(Array.from({ length: 8 }, (_, index) => service.createDraft({
        propertyId: property.id,
        topicKey: "concurrent_policy",
        locale: "vi",
        label: `Synthetic concurrent revision ${index + 1}`,
        contentType: "POLICY",
        body: `Synthetic concurrent draft body ${index + 1}.`,
        conditions: {},
        effectiveFrom: "2026-01-01",
      }, actorIds.editor)));

      expect(new Set(created.map((revision) => revision.id)).size).toBe(8);
      expect(created.map((revision) => revision.revision).sort((left, right) => left - right)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
      const rows = await service.listRevisions({
        propertyId: property.id, locale: "vi", topicKey: "concurrent_policy", page: 1, limit: 100,
      });
      expect(rows.items).toHaveLength(8);
      expect(rows.items.every((revision) => revision.status === "DRAFT")).toBe(true);
      const audits = await writer`
        SELECT count(*)::int AS count
        FROM audit_events
        WHERE entity_type = 'CONTENT_REVISION'
          AND action = 'KB_REVISION_CREATED'
          AND entity_id = ANY(${created.map((revision) => revision.id)}::text[])
      ` as Array<{ count: number }>;
      expect(Number(audits[0]?.count)).toBe(8);
    });

    test("T04-04: invalid conditions and overlapping approvals are rejected without publishing or audit writes", async () => {
      if (!knowledgeBase || !fixtureWriter) throw new Error("Knowledge Base test fixtures are unavailable.");
      const property = await knowledgeBase.createProperty({ code: `KB-O-${suffix}`, name: "Synthetic overlap property" }, actorIds.admin);

      const invalid = await knowledgeBase.createDraft({
        propertyId: property.id,
        topicKey: "invalid_policy",
        locale: "vi",
        label: "Synthetic invalid policy",
        contentType: "POLICY",
        body: "Synthetic policy with invalid stored conditions.",
        conditions: {},
        effectiveFrom: "2026-01-01",
      }, actorIds.editor);
      await fixtureWriter`UPDATE content_revisions SET conditions = '{"expression":"return true"}'::jsonb WHERE id = ${invalid.id}::uuid`;
      const invalidAuditBefore = await fixtureWriter`SELECT count(*)::int AS count FROM audit_events WHERE entity_id = ${invalid.id}` as Array<{ count: number }>;
      await expect(knowledgeBase.approveDraft(invalid.id, "Invalid test policy", actorIds.admin)).rejects.toMatchObject({ code: "INVALID_CONDITIONS" });
      const invalidState = await fixtureWriter`SELECT status FROM content_revisions WHERE id = ${invalid.id}::uuid` as Array<{ status: string }>;
      const invalidAuditAfter = await fixtureWriter`SELECT count(*)::int AS count FROM audit_events WHERE entity_id = ${invalid.id}` as Array<{ count: number }>;
      expect(invalidState).toEqual([{ status: "DRAFT" }]);
      expect(invalidAuditAfter).toEqual(invalidAuditBefore);

      const first = await knowledgeBase.createDraft({
        propertyId: property.id,
        topicKey: "cancellation_policy",
        locale: "vi",
        label: "Synthetic first cancellation policy",
        contentType: "POLICY",
        body: "Synthetic first effective window.",
        conditions: {},
        effectiveFrom: "2026-01-01",
        effectiveTo: "2026-06-01",
      }, actorIds.editor);
      const second = await knowledgeBase.createDraft({
        propertyId: property.id,
        topicKey: "cancellation_policy",
        locale: "vi",
        label: "Synthetic overlapping cancellation policy",
        contentType: "POLICY",
        body: "Synthetic overlapping window.",
        conditions: {},
        effectiveFrom: "2026-05-01",
      }, actorIds.editor);
      await knowledgeBase.approveDraft(first.id, "Synthetic first policy approval", actorIds.admin);
      const auditBefore = await fixtureWriter`SELECT count(*)::int AS count FROM audit_events WHERE entity_id = ${second.id}` as Array<{ count: number }>;
      await expect(knowledgeBase.approveDraft(second.id, "Synthetic overlap rejection", actorIds.admin)).rejects.toMatchObject({ code: "CONFLICT" });
      const secondState = await fixtureWriter`SELECT status FROM content_revisions WHERE id = ${second.id}::uuid` as Array<{ status: string }>;
      const auditAfter = await fixtureWriter`SELECT count(*)::int AS count FROM audit_events WHERE entity_id = ${second.id}` as Array<{ count: number }>;
      expect(secondState).toEqual([{ status: "DRAFT" }]);
      expect(auditAfter).toEqual(auditBefore);
    });

    test("T04-01/S05: searches active service-code aliases and returns ambiguous matches for selection", async () => {
      if (!knowledgeBase || !fixtureWriter) throw new Error("Knowledge Base test fixtures are unavailable.");
      const property = await knowledgeBase.createProperty({ code: `KB-S-${suffix}`, name: "Synthetic alias property" }, actorIds.admin);
      const topic = await knowledgeBase.createDraft({
        propertyId: property.id,
        topicKey: "airport_transfer_topic",
        locale: "en",
        label: "Synthetic airport transfer topic",
        contentType: "INFO",
        body: "Synthetic approved service information.",
        conditions: {},
        effectiveFrom: "2026-01-01",
        aliasesByLocale: { en: ["airport transfer"] },
      }, actorIds.editor);
      await knowledgeBase.approveDraft(topic.id, "Synthetic topic approval", actorIds.admin);

      const serviceCodeId = crypto.randomUUID();
      await fixtureWriter`
        INSERT INTO service_codes (id, property_id, code, label_vi, label_en)
        VALUES (${serviceCodeId}::uuid, ${property.id}::uuid, ${`SVC-${suffix.toUpperCase()}`}, 'Synthetic service', 'Synthetic service')
      `;
      await knowledgeBase.replaceServiceCodeAliases(serviceCodeId, {
        locale: "en",
        aliases: ["airport transfer"],
      }, actorIds.editor);

      const search = await knowledgeBase.searchApprovedTopics({
        q: "airport transfer",
        propertyId: property.id,
        locale: "en",
        asOf: "2026-03-01",
        page: 1,
        limit: 100,
      });
      expect(search.items.map((item) => [item.targetType, item.key, item.matchType])).toEqual([
        ["TOPIC", "airport_transfer_topic", "ALIAS"],
        ["SERVICE_CODE", `SVC-${suffix.toUpperCase()}`, "ALIAS"],
      ]);
      expect(search.items.every((item) => !("selected" in item))).toBe(true);
      expect((await knowledgeBase.listServiceCodesWithAliases({ propertyId: property.id, locale: "en" })).items).toEqual([
        expect.objectContaining({ id: serviceCodeId, aliases: ["airport transfer"] }),
      ]);
    });

    test("T04-06: retirement records actor, time and reason while keeping the revision immutable", async () => {
      if (!knowledgeBase) throw new Error("Knowledge Base service is unavailable.");
      const property = await knowledgeBase.createProperty({ code: `KB-R-${suffix}`, name: "Synthetic retirement property" }, actorIds.admin);
      const draft = await knowledgeBase.createDraft({
        propertyId: property.id,
        topicKey: "retirement_policy",
        locale: "vi",
        label: "Synthetic retirement policy",
        contentType: "POLICY",
        body: "Synthetic policy body to retire.",
        conditions: {},
        effectiveFrom: "2026-01-01",
      }, actorIds.editor);
      await knowledgeBase.approveDraft(draft.id, "Synthetic approval reason", actorIds.admin);
      await knowledgeBase.retireRevision(draft.id, "Synthetic retirement reason", actorIds.admin);

      const revisions = await knowledgeBase.listRevisions({
        propertyId: property.id,
        locale: "vi",
        topicKey: "retirement_policy",
        status: "RETIRED",
        page: 1,
        limit: 100,
      });
      expect(revisions.items[0]).toMatchObject({
        id: draft.id,
        status: "RETIRED",
        approval: { actorId: actorIds.admin, reason: "Synthetic approval reason" },
        retirement: { actorId: actorIds.admin, reason: "Synthetic retirement reason" },
      });
      expect(revisions.items[0]?.retirement?.occurredAt).toBeTruthy();
      expect((await knowledgeBase.listApprovedTopics({
        propertyId: property.id,
        locale: "vi",
        asOf: "2026-03-01",
        page: 1,
        limit: 100,
      })).items).toEqual([]);
    });

    test("T04-06: protected API enforces authentication, explicit dates, bounds, role matrix and Origin", async () => {
      if (!app || !fixtureWriter || !knowledgeBase || !authCookies.user || !authCookies.editor || !authCookies.admin) {
        throw new Error("TEST-04 authenticated API fixtures are unavailable.");
      }

      const anonymous = await app.request("/api/kb/properties");
      expect(anonymous.status).toBe(401);

      const userHeaders = { cookie: authCookies.user };
      const editorHeaders = { cookie: authCookies.editor };
      const adminHeaders = { cookie: authCookies.admin };
      const configuredProperties = await app.request("/api/kb/properties", { headers: userHeaders });
      expect(configuredProperties.status).toBe(200);
      expect(((await configuredProperties.json()) as { items: unknown[] }).items.length).toBeGreaterThan(0);

      const missingDate = await app.request(`/api/kb/topics?propertyId=${crypto.randomUUID()}&locale=vi`, { headers: userHeaders });
      expect(missingDate.status).toBe(422);
      const longQuery = await app.request(`/api/kb/search?q=${"a".repeat(201)}&propertyId=${crypto.randomUUID()}&locale=vi&asOf=2026-03-01`, { headers: userHeaders });
      expect(longQuery.status).toBe(422);

      const propertyResponse = await app.request("/api/admin/kb/properties", {
        method: "POST",
        headers: { ...adminHeaders, origin: appOrigin, "content-type": "application/json" },
        body: JSON.stringify({ code: `KB-API-${suffix.toUpperCase()}`, name: "Synthetic API property" }),
      });
      expect(propertyResponse.status).toBe(201);
      const property = await propertyResponse.json() as { id: string };

      const draftInput = {
        propertyId: property.id,
        topicKey: "api_visibility_policy",
        locale: "vi",
        label: "Synthetic API draft",
        contentType: "POLICY",
        body: "Synthetic draft content must remain hidden until approved.",
        conditions: { childAge: { max: 11 } },
        effectiveFrom: "2026-01-01",
      };
      const originless = await app.request("/api/admin/kb/revisions", {
        method: "POST",
        headers: { ...editorHeaders, "content-type": "application/json" },
        body: JSON.stringify(draftInput),
      });
      expect(originless.status).toBe(403);
      expect((await originless.json()).error.code).toBe("ORIGIN_REJECTED");

      const userCreate = await app.request("/api/admin/kb/revisions", {
        method: "POST",
        headers: { ...userHeaders, origin: appOrigin, "content-type": "application/json" },
        body: JSON.stringify(draftInput),
      });
      expect(userCreate.status).toBe(403);

      const draftResponse = await app.request("/api/admin/kb/revisions", {
        method: "POST",
        headers: { ...editorHeaders, origin: appOrigin, "content-type": "application/json" },
        body: JSON.stringify(draftInput),
      });
      expect(draftResponse.status).toBe(201);
      const draft = await draftResponse.json() as { id: string };

      const userRevisions = await app.request(`/api/admin/kb/revisions?propertyId=${property.id}&locale=vi`, { headers: userHeaders });
      expect(userRevisions.status).toBe(403);
      const hidden = await app.request(`/api/kb/topics?propertyId=${property.id}&locale=vi&asOf=2026-03-01`, { headers: userHeaders });
      expect((await hidden.json()).items).toEqual([]);

      const auditCount = async () => await fixtureWriter!`SELECT count(*)::int AS count FROM audit_events WHERE entity_id = ${draft.id}` as Array<{ count: number }>;
      const beforeDeniedApproval = await auditCount();
      const userApproval = await app.request(`/api/admin/kb/revisions/${draft.id}/approve`, {
        method: "POST",
        headers: { ...userHeaders, origin: appOrigin, "content-type": "application/json" },
        body: JSON.stringify({ reason: "Synthetic denied user approval" }),
      });
      const editorApproval = await app.request(`/api/admin/kb/revisions/${draft.id}/approve`, {
        method: "POST",
        headers: { ...editorHeaders, origin: appOrigin, "content-type": "application/json" },
        body: JSON.stringify({ reason: "Synthetic denied editor approval" }),
      });
      expect(userApproval.status).toBe(403);
      expect(editorApproval.status).toBe(403);
      expect(await auditCount()).toEqual(beforeDeniedApproval);
      expect((await fixtureWriter`SELECT status FROM content_revisions WHERE id = ${draft.id}::uuid` as Array<{ status: string }>)).toEqual([{ status: "DRAFT" }]);

      const malformedId = await app.request("/api/admin/kb/revisions/not-a-uuid", {
        method: "PATCH",
        headers: { ...editorHeaders, origin: appOrigin, "content-type": "application/json" },
        body: JSON.stringify({ label: "Synthetic invalid identifier" }),
      });
      expect(malformedId.status).toBe(422);
      expect((await malformedId.json()).error.code).toBe("INVALID_INPUT");

      const edited = await app.request(`/api/admin/kb/revisions/${draft.id}`, {
        method: "PATCH",
        headers: { ...editorHeaders, origin: appOrigin, "content-type": "application/json" },
        body: JSON.stringify({ label: "Synthetic edited API draft" }),
      });
      expect(edited.status).toBe(200);

      const approval = await app.request(`/api/admin/kb/revisions/${draft.id}/approve`, {
        method: "POST",
        headers: { ...adminHeaders, origin: appOrigin, "content-type": "application/json" },
        body: JSON.stringify({ reason: "Synthetic approval through TEST-04 API" }),
      });
      expect(approval.status).toBe(200);
      const visible = await app.request(`/api/kb/topics?propertyId=${property.id}&locale=vi&asOf=2026-03-01`, { headers: userHeaders });
      expect((await visible.json()).items).toMatchObject([{ revisionId: draft.id, label: "Synthetic edited API draft" }]);

      const deniedRetire = await app.request(`/api/admin/kb/revisions/${draft.id}/retire`, {
        method: "POST",
        headers: { ...editorHeaders, origin: appOrigin, "content-type": "application/json" },
        body: JSON.stringify({ reason: "Synthetic denied retirement" }),
      });
      expect(deniedRetire.status).toBe(403);
      const retirement = await app.request(`/api/admin/kb/revisions/${draft.id}/retire`, {
        method: "POST",
        headers: { ...adminHeaders, origin: appOrigin, "content-type": "application/json" },
        body: JSON.stringify({ reason: "Synthetic retirement through TEST-04 API" }),
      });
      expect(retirement.status).toBe(200);
      const noLongerVisible = await app.request(`/api/kb/topics?propertyId=${property.id}&locale=vi&asOf=2026-03-01`, { headers: userHeaders });
      expect((await noLongerVisible.json()).items).toEqual([]);
      const management = await app.request(`/api/admin/kb/revisions?propertyId=${property.id}&locale=vi&status=RETIRED`, { headers: adminHeaders });
      const retiredBody = await management.json() as { items: Array<{ retirement: { actorId: string; reason: string; occurredAt: string } }> };
      expect(retiredBody.items[0]?.retirement).toMatchObject({
        actorId: actorIds.admin,
        reason: "Synthetic retirement through TEST-04 API",
      });
      expect(retiredBody.items[0]?.retirement.occurredAt).toBeTruthy();
    });
  },
);
