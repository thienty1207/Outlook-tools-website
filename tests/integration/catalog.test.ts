import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { SQL } from "bun";
import { createCatalogService } from "../../packages/db/src/catalog";
import { createDatabase, createKnowledgeBaseService } from "../../packages/db/src";
import { migrateDatabase } from "../../packages/db/src/migrate";
import { createApp } from "../../apps/api/src/app";
import { createIdentity } from "../../apps/api/src/auth";
import { createLoginRateLimiter } from "../../apps/api/src/login-rate-limiter";

const migrationUrl = Bun.env.BRT_TEST_DATABASE_URL;
const appUrl = Bun.env.BRT_TEST_APP_DATABASE_URL;
const cleanupUrl = Bun.env.BRT_TEST_CLEANUP_DATABASE_URL;
const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 16);
const actors = {
  user: `catalog-user-${suffix}`,
  editor: `catalog-editor-${suffix}`,
  admin: `catalog-admin-${suffix}`,
};

let database: ReturnType<typeof createDatabase> | undefined;
let catalog: ReturnType<typeof createCatalogService> | undefined;
let knowledgeBase: ReturnType<typeof createKnowledgeBaseService> | undefined;
let app: ReturnType<typeof createApp> | undefined;
const authCookies: Partial<Record<keyof typeof actors, string>> = {};
let fixtureWriter: SQL | undefined;
let migratorConnection: SQL | undefined;
let cleanupConnection: SQL | undefined;
let isolatedDatabaseName: string | undefined;

function testUrl(raw: string | undefined): URL | undefined {
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    if (!["postgres:", "postgresql:"].includes(url.protocol)
      || !["127.0.0.1", "localhost", "::1"].includes(url.hostname)
      || !decodeURIComponent(url.pathname.slice(1)).endsWith("_test")) return undefined;
    return url;
  } catch {
    return undefined;
  }
}

function databaseUrl(raw: string, name: string): string {
  const url = new URL(raw);
  url.pathname = `/${name}`;
  return url.toString();
}

function postgresRole(raw: string): string {
  const role = decodeURIComponent(new URL(raw).username);
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(role)) {
    throw new Error("TEST-05 database role names must use simple PostgreSQL identifiers.");
  }
  return `"${role}"`;
}

function cleanupTestUrl(raw: string | undefined): boolean {
  if (!raw) return false;
  try {
    const url = new URL(raw);
    return ["postgres:", "postgresql:"].includes(url.protocol)
      && ["127.0.0.1", "localhost", "::1"].includes(url.hostname)
      && decodeURIComponent(url.username) === "postgres"
      && url.pathname === "/postgres";
  } catch {
    return false;
  }
}

const hasIsolatedDatabase = Boolean(testUrl(migrationUrl) && testUrl(appUrl) && cleanupTestUrl(cleanupUrl));
if (Bun.env.BRT_REQUIRE_CATALOG_TEST_DB === "1" && !hasIsolatedDatabase) {
  throw new Error("TEST-05 requires separate loopback PostgreSQL _test URLs for migration, app, and cleanup roles.");
}

describe.skipIf(!hasIsolatedDatabase)("TEST-05 catalog on isolated PostgreSQL", () => {
  beforeAll(async () => {
    if (!migrationUrl || !appUrl || !cleanupUrl) throw new Error("TEST-05 PostgreSQL URLs are unavailable.");
    const migratorUrl = testUrl(migrationUrl);
    const applicationUrl = testUrl(appUrl);
    const cleanupDatabaseUrl = new URL(cleanupUrl);
    if (!migratorUrl || !applicationUrl || migratorUrl.host !== applicationUrl.host
      || migratorUrl.pathname !== applicationUrl.pathname || migratorUrl.username === applicationUrl.username
      || decodeURIComponent(cleanupDatabaseUrl.username) !== "postgres"
      || cleanupDatabaseUrl.pathname !== "/postgres") {
      throw new Error("TEST-05 needs separate app/migration roles and the local disposable-container cleanup role.");
    }

    const migrator = postgresRole(migrationUrl);
    const appRole = postgresRole(appUrl);
    isolatedDatabaseName = `brt_catalog_${suffix}_test`;
    migratorConnection = new SQL(databaseUrl(migrationUrl, "postgres"));
    cleanupConnection = new SQL(cleanupUrl);
    await migratorConnection.unsafe(`CREATE DATABASE "${isolatedDatabaseName}" OWNER ${migrator}`);
    await migratorConnection.unsafe(`GRANT CONNECT ON DATABASE "${isolatedDatabaseName}" TO ${appRole}`);

    const isolatedMigrationUrl = databaseUrl(migrationUrl, isolatedDatabaseName);
    const isolatedAppUrl = databaseUrl(appUrl, isolatedDatabaseName);
    await migrateDatabase(isolatedMigrationUrl);
    fixtureWriter = new SQL(isolatedMigrationUrl);
    await fixtureWriter.unsafe(`
      GRANT USAGE ON SCHEMA public TO ${appRole};
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."user", public.session, public.account, public.verification, public.auth_login_limits TO ${appRole};
      GRANT SELECT ON TABLE public.properties TO ${appRole};
      GRANT SELECT, INSERT, UPDATE ON TABLE public.room_types, public.service_codes TO ${appRole};
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.aliases TO ${appRole};
      GRANT SELECT, INSERT, UPDATE ON TABLE public.service_rate_revisions TO ${appRole};
      GRANT SELECT, INSERT ON TABLE public.audit_events TO ${appRole};
    `);
    database = createDatabase(isolatedAppUrl);
    catalog = createCatalogService(database.db);
    knowledgeBase = createKnowledgeBaseService(database.db);

    const testAuthSecret = Bun.env.BRT_TEST_AUTH_SECRET;
    if (!testAuthSecret || testAuthSecret.length < 32) throw new Error("TEST-05 needs an isolated authentication secret.");
    const appOrigin = "http://127.0.0.1:4182";
    const identity = createIdentity(database.db, {
      APP_ENV: "test",
      APP_ORIGIN: appOrigin,
      DATABASE_URL: isolatedAppUrl,
      AUTH_SECRET: testAuthSecret,
      PORT: 4182,
      HOST: "127.0.0.1",
    });
    const password = "synthetic-catalog-test-password";
    const passwordHash = await (await identity.$context).password.hash(password);
    for (const [role, id] of Object.entries(actors)) {
      await fixtureWriter`
        INSERT INTO "user" (id, name, email, role, "emailVerified")
        VALUES (${id}, ${`Synthetic ${role}`}, ${`${id}@example.invalid`}, ${role}, true)
      `;
      await fixtureWriter`
        INSERT INTO account (id, "accountId", "providerId", "userId", password)
        VALUES (${crypto.randomUUID()}, ${id}, 'credential', ${id}, ${passwordHash})
      `;
    }
    app = createApp({
      auth: identity,
      catalog,
      knowledgeBase,
      checkDatabase: async () => undefined,
      appOrigin,
      loginRateLimiter: createLoginRateLimiter(database.client, testAuthSecret),
    });
    for (const role of Object.keys(actors) as Array<keyof typeof actors>) {
      const signIn = await app.request("/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: appOrigin },
        body: JSON.stringify({ email: `${actors[role]}@example.invalid`, password }),
      });
      if (!signIn.ok) throw new Error(`Synthetic TEST-05 ${role} sign-in failed (${signIn.status}).`);
      const cookie = signIn.headers.getSetCookie()
        .find((header) => /(?:__Secure-)?brt\.session_token=/i.test(header))?.split(";")[0];
      if (!cookie) throw new Error(`Synthetic TEST-05 ${role} session cookie was not issued.`);
      authCookies[role] = cookie;
    }
  });

  afterAll(async () => {
    await database?.close();
    await fixtureWriter?.close();
    await migratorConnection?.close();
    if (cleanupConnection && isolatedDatabaseName) {
      await cleanupConnection.unsafe(`DROP DATABASE IF EXISTS "${isolatedDatabaseName}" WITH (FORCE)`);
    }
    await cleanupConnection?.close();
    database = undefined;
    catalog = undefined;
    knowledgeBase = undefined;
    fixtureWriter = undefined;
    migratorConnection = undefined;
    cleanupConnection = undefined;
    isolatedDatabaseName = undefined;
    app = undefined;
    for (const role of Object.keys(authCookies) as Array<keyof typeof actors>) delete authCookies[role];
  });

  async function property(code: string): Promise<string> {
    if (!fixtureWriter) throw new Error("TEST-05 fixture writer is unavailable.");
    const id = crypto.randomUUID();
    await fixtureWriter`INSERT INTO properties (id, code, name) VALUES (${id}::uuid, ${`${code}-${suffix}`}, ${`Synthetic ${code}`})`;
    return id;
  }

  async function serviceCode(propertyId: string, code: string) {
    if (!catalog) throw new Error("Catalog service is unavailable.");
    return catalog.createService({
      propertyId,
      code,
      labelVi: `Synthetic ${code} service`,
      labelEn: `Synthetic ${code} service`,
    }, actors.admin);
  }

  async function rateDraft(serviceCodeId: string, overrides: Record<string, unknown> = {}) {
    if (!catalog) throw new Error("Catalog service is unavailable.");
    return catalog.createRateDraft({
      serviceCodeId,
      amountVnd: "125000",
      unit: "PER_NIGHT",
      includedText: "Synthetic owner-entered inclusion",
      policyReference: "Synthetic approved policy reference",
      effectiveFrom: "2026-04-01",
      effectiveTo: "2026-04-10",
      ...overrides,
    } as Parameters<typeof catalog.createRateDraft>[0], actors.editor);
  }

  test("T05-01: a newly migrated catalog has no business records", async () => {
    if (!fixtureWriter) throw new Error("TEST-05 fixture writer is unavailable.");
    const rows = await fixtureWriter`
      SELECT
        (SELECT count(*)::int FROM properties) AS properties,
        (SELECT count(*)::int FROM room_types) AS rooms,
        (SELECT count(*)::int FROM service_codes) AS services,
        (SELECT count(*)::int FROM service_rate_revisions) AS rates
    ` as Array<{ properties: number; rooms: number; services: number; rates: number }>;
    expect(rows[0]).toEqual({ properties: 0, rooms: 0, services: 0, rates: 0 });
  });

  test("T05-01/T05-06: room labels and aliases stay property/locale scoped and deactivation preserves mapping", async () => {
    if (!catalog) throw new Error("Catalog service is unavailable.");
    const propertyA = await property("ROOM-A");
    const propertyB = await property("ROOM-B");
    const roomA = await catalog.createRoom({
      propertyId: propertyA,
      code: "TWIN-A",
      displayNameVi: "Synthetic room label A",
      displayNameEn: "Synthetic English room label A",
    }, actors.admin);
    await catalog.createRoom({
      propertyId: propertyB,
      code: "TWIN-A",
      displayNameVi: "Synthetic room label B",
      displayNameEn: "Synthetic English room label B",
    }, actors.admin);
    await catalog.replaceRoomAliases(roomA.id, { locale: "vi", aliases: ["phòng tổng hợp A"] }, actors.admin);

    expect((await catalog.listRooms({ propertyId: propertyA, locale: "vi" })).items).toEqual([{
      id: roomA.id,
      propertyId: propertyA,
      code: "TWIN-A",
      label: "Synthetic room label A",
      active: true,
      aliases: ["phòng tổng hợp a"],
    }]);
    expect((await catalog.listRooms({ propertyId: propertyA, locale: "en" })).items[0]?.label).toBe("Synthetic English room label A");
    expect((await catalog.listRooms({ propertyId: propertyB, locale: "vi" })).items[0]?.label).toBe("Synthetic room label B");

    await catalog.deactivateRoom(roomA.id, actors.admin);
    expect((await catalog.listRooms({ propertyId: propertyA, locale: "vi" })).items).toEqual([]);
    expect((await catalog.listAdminRooms({ propertyId: propertyA, locale: "vi", includeInactive: true })).items[0]?.active).toBe(false);
    if (!fixtureWriter) throw new Error("TEST-05 fixture writer is unavailable.");
    const preservedAliases = await fixtureWriter`SELECT count(*)::int AS count FROM aliases WHERE room_type_id = ${roomA.id}::uuid` as Array<{ count: number }>;
    expect(preservedAliases[0]?.count).toBe(1);
  });

  test("T05-02/T05-04: public service lookup returns only an approved effective rate and never falls back", async () => {
    if (!catalog || !knowledgeBase) throw new Error("Catalog service is unavailable.");
    const propertyId = await property("SERVICE-EFFECTIVE");
    const service = await serviceCode(propertyId, "LATE-CHECKOUT");
    await knowledgeBase.replaceServiceCodeAliases(service.id, { locale: "en", aliases: ["late checkout"] }, actors.editor);
    const draft = await rateDraft(service.id);

    const beforeApproval = await catalog.listServices({ propertyId, locale: "en", asOf: "2026-04-05" });
    expect(beforeApproval.items[0]).toMatchObject({ code: "LATE-CHECKOUT", aliases: ["late checkout"], rateState: "missing", rate: null });
    await catalog.approveRateDraft(draft.id, "Synthetic isolated approval reason", actors.admin);

    const effective = await catalog.listServices({ propertyId, locale: "en", asOf: "2026-04-05" });
    expect(effective.items[0]).toMatchObject({
      id: service.id,
      label: "Synthetic LATE-CHECKOUT service",
      rateState: "effective",
      rate: {
        id: draft.id,
        revision: 1,
        amountVnd: "125000",
        unit: "PER_NIGHT",
        includedText: "Synthetic owner-entered inclusion",
        policyReference: "Synthetic approved policy reference",
        effectiveFrom: "2026-04-01",
        effectiveTo: "2026-04-10",
      },
    });
    expect("totalVnd" in effective.items[0]!).toBe(false);
    const outside = await catalog.listServices({ propertyId, locale: "en", asOf: "2026-04-10" });
    expect(outside.items[0]).toMatchObject({ rateState: "missing", rate: null });
    expect((await catalog.listServices({ propertyId: await property("SERVICE-OTHER"), locale: "en", asOf: "2026-04-05" })).items).toEqual([]);
  });

  test("T05-03: a stay crossing two approved rate windows returns conflict without an amount", async () => {
    if (!catalog) throw new Error("Catalog service is unavailable.");
    const propertyId = await property("SERVICE-BOUNDARY");
    const service = await serviceCode(propertyId, "BOUNDARY-RATE");
    const first = await rateDraft(service.id, { effectiveFrom: "2026-04-01", effectiveTo: "2026-04-10" });
    await catalog.approveRateDraft(first.id, "Synthetic first-window approval", actors.admin);
    const second = await rateDraft(service.id, {
      amountVnd: "150000",
      effectiveFrom: "2026-04-10",
      effectiveTo: null,
    });
    await catalog.approveRateDraft(second.id, "Synthetic second-window approval", actors.admin);

    const result = await catalog.listServices({ propertyId, locale: "vi", stayFrom: "2026-04-09", stayTo: "2026-04-11" });
    expect(result.items[0]).toMatchObject({ rateState: "conflict", rate: null });
    expect("amountVnd" in result.items[0]!).toBe(false);
    expect("totalVnd" in result.items[0]!).toBe(false);
  });

  test("T05-03: rejecting an overlapping approved revision leaves draft and audit state unchanged", async () => {
    if (!catalog || !fixtureWriter) throw new Error("Catalog service is unavailable.");
    const propertyId = await property("SERVICE-OVERLAP");
    const service = await serviceCode(propertyId, "OVERLAP-RATE");
    const approved = await rateDraft(service.id, { effectiveFrom: "2026-04-01", effectiveTo: "2026-04-10" });
    await catalog.approveRateDraft(approved.id, "Synthetic valid approval", actors.admin);
    const conflict = await rateDraft(service.id, { effectiveFrom: "2026-04-09", effectiveTo: "2026-04-15" });
    const priorAudit = await fixtureWriter`SELECT count(*)::int AS count FROM audit_events WHERE entity_id = ${conflict.id} AND action = 'SERVICE_RATE_APPROVED'` as Array<{ count: number }>;

    await expect(catalog.approveRateDraft(conflict.id, "Synthetic overlapping approval", actors.admin)).rejects.toMatchObject({ code: "CONFLICT" });
    const revisions = await catalog.listRateRevisions({ propertyId, serviceCodeId: service.id, page: 1, limit: 50 });
    const afterAudit = await fixtureWriter`SELECT count(*)::int AS count FROM audit_events WHERE entity_id = ${conflict.id} AND action = 'SERVICE_RATE_APPROVED'` as Array<{ count: number }>;
    expect(revisions.items.find(({ id }) => id === conflict.id)?.status).toBe("DRAFT");
    expect(afterAudit[0]?.count).toBe(priorAudit[0]?.count);
  });

  test("T05-04: retirement preserves the approved revision and records the operator reason", async () => {
    if (!catalog || !fixtureWriter) throw new Error("Catalog service is unavailable.");
    const propertyId = await property("SERVICE-RETIRE");
    const service = await serviceCode(propertyId, "RETIRE-RATE");
    const draft = await rateDraft(service.id);
    await catalog.approveRateDraft(draft.id, "Synthetic approval before retirement", actors.admin);
    await catalog.retireRateRevision(draft.id, "Synthetic retirement reason", actors.admin);

    const revisions = await catalog.listRateRevisions({ propertyId, serviceCodeId: service.id, page: 1, limit: 50 });
    expect(revisions.items[0]).toMatchObject({ id: draft.id, status: "RETIRED", amountVnd: "125000" });
    const audit = await fixtureWriter`
      SELECT reason FROM audit_events
      WHERE entity_id = ${draft.id} AND action = 'SERVICE_RATE_RETIRED'
    ` as Array<{ reason: string }>;
    expect(audit).toEqual([{ reason: "Synthetic retirement reason" }]);
  });

  test("creates unique monotone draft revisions during concurrent editor writes", async () => {
    if (!catalog) throw new Error("Catalog service is unavailable.");
    const propertyId = await property("SERVICE-CONCURRENT");
    const service = await serviceCode(propertyId, "CONCURRENT-RATE");
    const drafts = await Promise.all(Array.from({ length: 8 }, (_, index) => rateDraft(service.id, {
      amountVnd: `${1000 + index}`,
      effectiveFrom: "2026-04-01",
      effectiveTo: null,
    })));
    expect(drafts.map(({ revision }) => revision).sort((left, right) => left - right)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  test("T05 API: catalog reads require auth, isolate property and locale, and mutations enforce admin role and Origin", async () => {
    if (!app || !fixtureWriter || !authCookies.user || !authCookies.admin) throw new Error("TEST-05 API fixtures are unavailable.");
    const propertyId = await property("API-ROOMS");
    const unauthenticated = await app.request(`/api/catalog/rooms?propertyId=${propertyId}&locale=vi`);
    expect(unauthenticated.status).toBe(401);

    const createRoom = await app.request("/api/admin/rooms", {
      method: "POST",
      headers: { cookie: authCookies.admin, origin: "http://127.0.0.1:4182", "content-type": "application/json" },
      body: JSON.stringify({ propertyId, code: "ROOM-API", displayNameVi: "Synthetic room API VI", displayNameEn: "Synthetic room API EN" }),
    });
    expect(createRoom.status).toBe(201);
    const room = await createRoom.json() as { id: string; code: string };
    expect(room.code).toBe("ROOM-API");

    const userRooms = await app.request(`/api/catalog/rooms?propertyId=${propertyId}&locale=vi`, { headers: { cookie: authCookies.user } });
    expect(userRooms.status).toBe(200);
    expect((await userRooms.json()).items).toMatchObject([{ code: "ROOM-API", label: "Synthetic room API VI" }]);
    const otherPropertyRooms = await app.request(`/api/catalog/rooms?propertyId=${crypto.randomUUID()}&locale=vi`, { headers: { cookie: authCookies.user } });
    expect((await otherPropertyRooms.json()).items).toEqual([]);
    const invalidLookup = await app.request(`/api/catalog/rooms?propertyId=${propertyId}&locale=vi&roomPrice=1`, { headers: { cookie: authCookies.user } });
    expect(invalidLookup.status).toBe(422);

    const beforeDeniedWrite = await fixtureWriter`SELECT count(*)::int AS count FROM room_types WHERE property_id = ${propertyId}::uuid` as Array<{ count: number }>;
    const userWrite = await app.request("/api/admin/rooms", {
      method: "POST",
      headers: { cookie: authCookies.user, origin: "http://127.0.0.1:4182", "content-type": "application/json" },
      body: JSON.stringify({ propertyId, code: "DENIED-ROOM", displayNameVi: "Synthetic denied room", displayNameEn: "Synthetic denied room" }),
    });
    expect(userWrite.status).toBe(403);
    const badOrigin = await app.request("/api/admin/rooms", {
      method: "POST",
      headers: { cookie: authCookies.admin, origin: "https://untrusted.example", "content-type": "application/json" },
      body: JSON.stringify({ propertyId, code: "ORIGIN-ROOM", displayNameVi: "Synthetic origin room", displayNameEn: "Synthetic origin room" }),
    });
    expect(badOrigin.status).toBe(403);
    const afterDeniedWrite = await fixtureWriter`SELECT count(*)::int AS count FROM room_types WHERE property_id = ${propertyId}::uuid` as Array<{ count: number }>;
    expect(afterDeniedWrite[0]?.count).toBe(beforeDeniedWrite[0]?.count);
  });

  test("T05 API: editor drafts remain hidden until admin approval; quantity overrides and non-admin approvals are rejected", async () => {
    if (!app || !fixtureWriter || !authCookies.user || !authCookies.editor || !authCookies.admin) {
      throw new Error("TEST-05 API fixtures are unavailable.");
    }
    const propertyId = await property("API-RATES");
    const createdService = await app.request("/api/admin/services", {
      method: "POST",
      headers: { cookie: authCookies.admin, origin: "http://127.0.0.1:4182", "content-type": "application/json" },
      body: JSON.stringify({ propertyId, code: "API-LATE-OUT", labelVi: "Synthetic service VI", labelEn: "Synthetic service EN" }),
    });
    expect(createdService.status).toBe(201);
    const service = await createdService.json() as { id: string; code: string };

    const invalidRate = await app.request("/api/admin/service-rates", {
      method: "POST",
      headers: { cookie: authCookies.editor, origin: "http://127.0.0.1:4182", "content-type": "application/json" },
      body: JSON.stringify({ serviceCodeId: service.id, amountVnd: "120000", unit: "PER_STAY", effectiveFrom: "2026-04-01", quantity: 2 }),
    });
    expect(invalidRate.status).toBe(422);
    const beforeRateCount = await fixtureWriter`SELECT count(*)::int AS count FROM service_rate_revisions WHERE service_code_id = ${service.id}::uuid` as Array<{ count: number }>;
    expect(beforeRateCount[0]?.count).toBe(0);

    const createDraft = await app.request("/api/admin/service-rates", {
      method: "POST",
      headers: { cookie: authCookies.editor, origin: "http://127.0.0.1:4182", "content-type": "application/json" },
      body: JSON.stringify({ serviceCodeId: service.id, amountVnd: "120000", unit: "PER_STAY", includedText: "Synthetic included", policyReference: "Synthetic policy reference", effectiveFrom: "2026-04-01", effectiveTo: "2026-04-10" }),
    });
    expect(createDraft.status).toBe(201);
    const draft = await createDraft.json() as { id: string; status: string };
    expect(draft.status).toBe("DRAFT");

    const publicBefore = await app.request(`/api/catalog/services?propertyId=${propertyId}&locale=en&asOf=2026-04-05`, { headers: { cookie: authCookies.user } });
    expect((await publicBefore.json()).items[0]).toMatchObject({ rateState: "missing", rate: null });
    const userApproval = await app.request(`/api/admin/service-rates/${draft.id}/approve`, {
      method: "POST",
      headers: { cookie: authCookies.user, origin: "http://127.0.0.1:4182", "content-type": "application/json" },
      body: JSON.stringify({ reason: "Synthetic unauthorized approval" }),
    });
    const editorApproval = await app.request(`/api/admin/service-rates/${draft.id}/approve`, {
      method: "POST",
      headers: { cookie: authCookies.editor, origin: "http://127.0.0.1:4182", "content-type": "application/json" },
      body: JSON.stringify({ reason: "Synthetic editor approval" }),
    });
    expect(userApproval.status).toBe(403);
    expect(editorApproval.status).toBe(403);

    const adminApproval = await app.request(`/api/admin/service-rates/${draft.id}/approve`, {
      method: "POST",
      headers: { cookie: authCookies.admin, origin: "http://127.0.0.1:4182", "content-type": "application/json" },
      body: JSON.stringify({ reason: "Synthetic admin approval" }),
    });
    expect(adminApproval.status).toBe(200);
    const publicAfter = await app.request(`/api/catalog/services?propertyId=${propertyId}&locale=en&asOf=2026-04-05`, { headers: { cookie: authCookies.user } });
    const publicAfterBody = await publicAfter.json() as { items: Array<Record<string, unknown>> };
    expect(publicAfterBody.items[0]).toMatchObject({
      rateState: "effective",
      rate: { id: draft.id, amountVnd: "120000", unit: "PER_STAY", policyReference: "Synthetic policy reference" },
    });
    expect("totalVnd" in publicAfterBody.items[0]!).toBe(false);
  });

  test("T05 API: room DELETE soft-deactivates a mapped code and approval overlap preserves the draft", async () => {
    if (!app || !catalog || !authCookies.editor || !authCookies.admin || !authCookies.user) {
      throw new Error("TEST-05 API fixtures are unavailable.");
    }
    const propertyId = await property("API-DEACTIVATE");
    const createRoom = await app.request("/api/admin/rooms", {
      method: "POST",
      headers: { cookie: authCookies.admin, origin: "http://127.0.0.1:4182", "content-type": "application/json" },
      body: JSON.stringify({ propertyId, code: "ROOM-USED", displayNameVi: "Synthetic used room", displayNameEn: "Synthetic used room" }),
    });
    const room = await createRoom.json() as { id: string };
    const alias = await app.request(`/api/admin/rooms/${room.id}/aliases`, {
      method: "PUT",
      headers: { cookie: authCookies.admin, origin: "http://127.0.0.1:4182", "content-type": "application/json" },
      body: JSON.stringify({ locale: "vi", aliases: ["phòng đang sử dụng"] }),
    });
    expect(alias.status).toBe(200);
    const deactivated = await app.request(`/api/admin/rooms/${room.id}`, {
      method: "DELETE",
      headers: { cookie: authCookies.admin, origin: "http://127.0.0.1:4182" },
    });
    expect(deactivated.status).toBe(200);
    const publicRoomList = await app.request(`/api/catalog/rooms?propertyId=${propertyId}&locale=vi`, { headers: { cookie: authCookies.user } });
    expect(publicRoomList.status).toBe(200);
    expect((await publicRoomList.json()).items).toEqual([]);
    expect((await catalog.listAdminRooms({ propertyId, locale: "vi", includeInactive: true })).items[0]).toMatchObject({ active: false, aliases: ["phòng đang sử dụng"] });

    const service = await serviceCode(propertyId, "API-OVERLAP");
    const first = await rateDraft(service.id, { effectiveFrom: "2026-04-01", effectiveTo: "2026-04-10" });
    const firstApproval = await app.request(`/api/admin/service-rates/${first.id}/approve`, {
      method: "POST",
      headers: { cookie: authCookies.admin, origin: "http://127.0.0.1:4182", "content-type": "application/json" },
      body: JSON.stringify({ reason: "Synthetic first approval" }),
    });
    expect(firstApproval.status).toBe(200);
    const overlapping = await rateDraft(service.id, { effectiveFrom: "2026-04-09", effectiveTo: "2026-04-15" });
    const overlapApproval = await app.request(`/api/admin/service-rates/${overlapping.id}/approve`, {
      method: "POST",
      headers: { cookie: authCookies.admin, origin: "http://127.0.0.1:4182", "content-type": "application/json" },
      body: JSON.stringify({ reason: "Synthetic overlapping approval" }),
    });
    expect(overlapApproval.status).toBe(409);
    const remaining = await catalog.listRateRevisions({ propertyId, serviceCodeId: service.id, page: 1, limit: 50 });
    expect(remaining.items.find(({ id }) => id === overlapping.id)?.status).toBe("DRAFT");
  });
});
