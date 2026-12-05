import { afterAll, beforeAll, expect, test } from "bun:test";
import { SQL } from "bun";
import { createApp } from "../../apps/api/src/app";
import { createIdentity } from "../../apps/api/src/auth";
import { createLoginRateLimiter } from "../../apps/api/src/login-rate-limiter";
import { createSettingsTransferService, createTemplateService } from "../../packages/db/src";
import { checkDatabase, createDatabase } from "../../packages/db/src/client";
import { grantApplicationDatabasePrivileges, migrateDatabase } from "../../packages/db/src/migrate";
import type { SettingsTransferPayload } from "../../packages/contracts/src";

const migrationUrl = Bun.env.BRT_TEST_DATABASE_URL;
const appUrl = Bun.env.BRT_TEST_APP_DATABASE_URL;
const cleanupUrl = Bun.env.BRT_TEST_CLEANUP_DATABASE_URL;
const required = Bun.env.BRT_REQUIRE_SETTINGS_TRANSFER_TEST_DB === "1";
const appOrigin = "http://127.0.0.1:4198";
const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 16);
const adminId = `settings-admin-${suffix}`;
const editorId = `settings-editor-${suffix}`;
const password = `synthetic-settings-${crypto.randomUUID()}-only`;

let databaseName: string | undefined;
let migrationClient: SQL | undefined;
let cleanupClient: SQL | undefined;
let fixtureWriter: SQL | undefined;
let database: ReturnType<typeof createDatabase> | undefined;
let app: ReturnType<typeof createApp> | undefined;
let adminCookie = "";
let editorCookie = "";
let sourcePropertyId = "";
let sourceServiceId = "";
let sourceRevisionId = "";

function validLoopbackUrl(raw: string | undefined, databaseKind: "test" | "postgres"): URL | undefined {
  if (!raw) return undefined;
  try {
    const parsed = new URL(raw);
    const local = ["127.0.0.1", "localhost", "::1"].includes(parsed.hostname);
    const database = decodeURIComponent(parsed.pathname.slice(1));
    const validDatabase = databaseKind === "test" ? database.endsWith("_test") : database === "postgres";
    return ["postgres:", "postgresql:"].includes(parsed.protocol) && local && validDatabase ? parsed : undefined;
  } catch {
    return undefined;
  }
}

const isolated = Boolean(
  validLoopbackUrl(migrationUrl, "test")
  && validLoopbackUrl(appUrl, "test")
  && validLoopbackUrl(cleanupUrl, "postgres"),
);
if (required && !isolated) {
  throw new Error("TEST-11 requires separate loopback PostgreSQL migration, app, and cleanup URLs.");
}

function databaseUrl(raw: string, name: string) {
  const url = new URL(raw);
  url.pathname = `/${name}`;
  return url.toString();
}

function quotedRole(raw: string) {
  const name = decodeURIComponent(new URL(raw).username);
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error("TEST-11 PostgreSQL role name is invalid.");
  return `"${name}"`;
}

function makeImportPayload(propertyCode: string): SettingsTransferPayload {
  const property = crypto.randomUUID();
  const room = crypto.randomUUID();
  const service = crypto.randomUUID();
  const topic = crypto.randomUUID();
  const revision = crypto.randomUUID();
  const rate = crypto.randomUUID();
  const template = crypto.randomUUID();
  return {
    schemaVersion: 1,
    exportedAt: "2026-12-04T09:00:00.000Z",
    properties: [{
      sourceId: property,
      code: propertyCode,
      name: "Synthetic imported property",
      active: true,
      rooms: [{
        sourceId: room,
        code: "IMPORT-ROOM",
        displayNameVi: "Synthetic import room",
        displayNameEn: "Synthetic import room",
        active: true,
        aliases: [{ locale: "vi", alias: "synthetic import room" }],
      }],
      services: [{
        sourceId: service,
        code: "IMPORT-SERVICE",
        labelVi: "Synthetic import service",
        labelEn: "Synthetic import service",
        active: true,
        aliases: [{ locale: "en", alias: "synthetic import service" }],
      }],
      topics: [{
        sourceId: topic,
        topicKey: "SYNTHETIC_IMPORT_POLICY",
        aliases: [{ locale: "en", alias: "synthetic import policy" }],
      }],
      contentRevisions: [{
        sourceId: revision,
        topicKey: "SYNTHETIC_IMPORT_POLICY",
        locale: "en",
        label: "Synthetic import policy",
        contentType: "POLICY",
        body: "Synthetic policy used only by TEST-11.",
        conditions: {},
        effectiveFrom: "2030-01-01",
        effectiveTo: null,
        sourceRevision: 1,
        aliasesByLocale: [{ locale: "en", aliases: ["synthetic import policy"] }],
      }],
      serviceRates: [{
        sourceId: rate,
        serviceCode: "IMPORT-SERVICE",
        amountVnd: "80000",
        unit: "PER_STAY",
        includedText: null,
        policyReference: null,
        effectiveFrom: "2030-01-01",
        effectiveTo: null,
        sourceRevision: 1,
      }],
      templates: [{
        sourceId: template,
        kind: "EMAIL",
        locale: "en",
        variant: null,
        sourceRevision: 1,
        subjectTemplate: "Synthetic subject",
        bodyTemplate: "Synthetic body for {{ guestName }}",
        requiredFields: ["guestName"],
      }],
    }],
    globalTemplates: [],
  };
}

function requestHeaders(role: "admin" | "editor", json = false): Headers {
  return new Headers({
    origin: appOrigin,
    cookie: role === "admin" ? adminCookie : editorCookie,
    ...(json ? { "content-type": "application/json" } : {}),
  });
}

async function tableCounts(connection: SQL) {
  const [rows] = await connection`
    SELECT
      (SELECT count(*)::int FROM properties) AS properties,
      (SELECT count(*)::int FROM room_types) AS rooms,
      (SELECT count(*)::int FROM service_codes) AS services,
      (SELECT count(*)::int FROM knowledge_topics) AS topics,
      (SELECT count(*)::int FROM content_revisions) AS content_revisions,
      (SELECT count(*)::int FROM service_rate_revisions) AS service_rates,
      (SELECT count(*)::int FROM templates) AS templates,
      (SELECT count(*)::int FROM settings_import_batches) AS import_batches
  ` as Array<Record<string, number>>;
  return rows;
}

beforeAll(async () => {
  if (!isolated || !migrationUrl || !appUrl || !cleanupUrl) return;
  const migration = new URL(migrationUrl);
  const application = new URL(appUrl);
  if (migration.host !== application.host || migration.pathname !== application.pathname || migration.username === application.username) {
    throw new Error("TEST-11 requires distinct migration and application roles on one isolated database.");
  }
  cleanupClient = new SQL(cleanupUrl);
  migrationClient = new SQL(databaseUrl(migrationUrl, "postgres"));
  databaseName = `brt_settings_${suffix}_test`;
  await migrationClient.unsafe(`CREATE DATABASE "${databaseName}" OWNER ${quotedRole(migrationUrl)}`);
  await migrationClient.unsafe(`GRANT CONNECT ON DATABASE "${databaseName}" TO ${quotedRole(appUrl)}`);
  const isolatedMigrationUrl = databaseUrl(migrationUrl, databaseName);
  const isolatedAppUrl = databaseUrl(appUrl, databaseName);
  await migrateDatabase(isolatedMigrationUrl);
  await grantApplicationDatabasePrivileges(isolatedMigrationUrl, isolatedAppUrl);
  fixtureWriter = new SQL(isolatedMigrationUrl);
  database = createDatabase(isolatedAppUrl);
  const secret = Bun.env.BRT_TEST_AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error("TEST-11 requires an isolated test authentication secret.");
  const identity = createIdentity(database.db, {
    APP_ENV: "test",
    APP_ORIGIN: appOrigin,
    DATABASE_URL: isolatedAppUrl,
    AUTH_SECRET: secret,
    PORT: 4198,
    HOST: "127.0.0.1",
  });
  const passwordHash = await (await identity.$context).password.hash(password);
  for (const [id, role, email] of [
    [adminId, "admin", `${adminId}@example.invalid`],
    [editorId, "editor", `${editorId}@example.invalid`],
  ] as const) {
    await fixtureWriter`
      INSERT INTO "user" (id, name, email, role, "emailVerified", disabled)
      VALUES (${id}, ${`Synthetic ${role}`}, ${email}, ${role}, true, false)
    `;
    await fixtureWriter`
      INSERT INTO account (id, "accountId", "providerId", "userId", password)
      VALUES (${crypto.randomUUID()}, ${id}, 'credential', ${id}, ${passwordHash})
    `;
  }
  sourcePropertyId = crypto.randomUUID();
  const roomId = crypto.randomUUID();
  sourceServiceId = crypto.randomUUID();
  const topicId = crypto.randomUUID();
  sourceRevisionId = crypto.randomUUID();
  await fixtureWriter`
    INSERT INTO properties (id, code, name) VALUES
      (${sourcePropertyId}::uuid, ${`TRANSFER-${suffix}`}, 'Synthetic transfer property')
  `;
  await fixtureWriter`
    INSERT INTO room_types (id, property_id, code, display_name_vi, display_name_en)
    VALUES (${roomId}::uuid, ${sourcePropertyId}::uuid, 'TR-ROOM', 'Synthetic room', 'Synthetic room')
  `;
  await fixtureWriter`
    INSERT INTO service_codes (id, property_id, code, label_vi, label_en)
    VALUES (${sourceServiceId}::uuid, ${sourcePropertyId}::uuid, 'TR-SVC', 'Synthetic service', 'Synthetic service')
  `;
  await fixtureWriter`
    INSERT INTO knowledge_topics (id, property_id, topic_key)
    VALUES (${topicId}::uuid, ${sourcePropertyId}::uuid, 'SYNTHETIC_TRANSFER_POLICY')
  `;
  await fixtureWriter`
    INSERT INTO aliases (property_id, locale, target_type, room_type_id, normalized_alias)
    VALUES (${sourcePropertyId}::uuid, 'vi', 'ROOM_TYPE', ${roomId}::uuid, 'synthetic room')
  `;
  await fixtureWriter`
    INSERT INTO content_revisions
      (id, property_id, topic_key, locale, label, content_type, body, conditions, effective_from,
       status, revision, approved_by, approved_at)
    VALUES (${sourceRevisionId}::uuid, ${sourcePropertyId}::uuid, 'SYNTHETIC_TRANSFER_POLICY',
      'en', 'Synthetic policy', 'POLICY', 'Synthetic policy body.', '{}'::jsonb,
      '2030-01-01', 'APPROVED', 1, ${adminId}, now())
  `;
  await fixtureWriter`
    INSERT INTO content_revision_aliases (content_revision_id, locale, normalized_aliases)
    VALUES (${sourceRevisionId}::uuid, 'en', ARRAY['synthetic transfer policy']::text[])
  `;
  await fixtureWriter`
    INSERT INTO service_rate_revisions
      (id, service_code_id, amount_vnd, unit, effective_from, status, revision, approved_by, approved_at)
    VALUES (${crypto.randomUUID()}::uuid, ${sourceServiceId}::uuid, 80000, 'PER_STAY',
      '2030-01-01', 'APPROVED', 1, ${adminId}, now())
  `;
  await fixtureWriter`
    INSERT INTO templates
      (id, property_id, kind, locale, variant, revision, status, subject_template, body_template, required_fields, approved_by, approved_at)
    VALUES (${crypto.randomUUID()}::uuid, ${sourcePropertyId}::uuid, 'EMAIL', 'en', null, 1, 'APPROVED',
      'Synthetic subject', 'Synthetic body for {{ guestName }}', '["guestName"]'::jsonb, ${adminId}, now())
  `;
  await fixtureWriter`
    INSERT INTO templates
      (id, property_id, kind, locale, variant, revision, status, subject_template, body_template, required_fields, approved_by, approved_at)
    VALUES (${crypto.randomUUID()}::uuid, NULL, 'EMAIL', 'en', NULL, 1, 'APPROVED',
      'Synthetic global subject', 'Synthetic global body for {{ guestName }}', '["guestName"]'::jsonb, ${adminId}, now())
  `;
  await fixtureWriter`
    INSERT INTO payment_profiles (id, property_id, locale, revision, details, status, effective_from)
    VALUES (${crypto.randomUUID()}::uuid, ${sourcePropertyId}::uuid, 'en', 1,
      '{"accountNo":"SYNTHETIC-BANK-SENTINEL"}'::jsonb, 'DRAFT', '2030-01-01')
  `;
  await fixtureWriter`
    INSERT INTO signatures (user_id, display_name, title, email, body)
    VALUES (${editorId}, 'Synthetic signature sentinel', 'Synthetic title', 'synthetic-signature@example.invalid', 'Synthetic signature body')
  `;

  const settingsTransfer = createSettingsTransferService(database.client);
  app = createApp({
    auth: identity,
    settingsTransfer,
    templates: createTemplateService(database.db),
    checkDatabase: async () => undefined,
    appOrigin,
    loginRateLimiter: createLoginRateLimiter(database.client, secret),
  });
  for (const role of ["admin", "editor"] as const) {
    const id = role === "admin" ? adminId : editorId;
    const response = await app.request("/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: appOrigin },
      body: JSON.stringify({ email: `${id}@example.invalid`, password }),
    });
    if (!response.ok) throw new Error(`Synthetic TEST-11 ${role} sign-in failed (${response.status}).`);
    const cookie = response.headers.getSetCookie().find((header) => /(?:__Secure-)?brt\.session_token=/i.test(header))?.split(";")[0];
    if (!cookie) throw new Error(`Synthetic TEST-11 ${role} session was not issued.`);
    if (role === "admin") adminCookie = cookie;
    else editorCookie = cookie;
  }
});

afterAll(async () => {
  await database?.close();
  await fixtureWriter?.close();
  await cleanupClient?.unsafe(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
  await migrationClient?.close();
  await cleanupClient?.close();
  database = undefined;
});

test.skipIf(!isolated)("T11-01: exports only versioned approved configuration and omits private/auth data", async () => {
  if (!app) throw new Error("TEST-11 application was not initialized.");
  const response = await app.request("/api/admin/export", { headers: requestHeaders("admin") });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("content-type")).toContain("application/json");
  const payload = await response.json() as SettingsTransferPayload;
  expect(payload.schemaVersion).toBe(1);
  const property = payload.properties.find((item) => item.code.startsWith("TRANSFER-"));
  expect(property?.rooms[0]?.aliases).toEqual([{ locale: "vi", alias: "synthetic room" }]);
  expect(property?.contentRevisions[0]?.sourceRevision).toBe(1);
  expect(payload.globalTemplates).toHaveLength(1);
  const exported = JSON.stringify(payload);
  for (const excluded of ["SYNTHETIC-BANK-SENTINEL", "Synthetic signature sentinel", `${editorId}@example.invalid`, "paymentProfiles", "signatures"]) {
    expect(exported).not.toContain(excluded);
  }

  const validation = await app.request("/api/admin/import/validate", {
    method: "POST",
    headers: requestHeaders("admin", true),
    body: JSON.stringify({ payload }),
  });
  expect(validation.status).toBe(200);
  expect(await validation.json()).toMatchObject({ valid: true });
  const [before] = await fixtureWriter!`
    SELECT (SELECT count(*)::int FROM properties) AS properties,
      (SELECT count(*)::int FROM content_revisions) AS revisions,
      (SELECT count(*)::int FROM templates) AS templates
  ` as Array<{ properties: number; revisions: number; templates: number }>;
  const applied = await app.request("/api/admin/import/apply", {
    method: "POST",
    headers: requestHeaders("admin", true),
    body: JSON.stringify({ payload, confirm: true }),
  });
  expect(applied.status).toBe(200);
  expect(await applied.json()).toMatchObject({ valid: true, duplicate: false });
  const [after] = await fixtureWriter!`
    SELECT (SELECT count(*)::int FROM properties) AS properties,
      (SELECT count(*)::int FROM content_revisions) AS revisions,
      (SELECT count(*)::int FROM templates) AS templates
  ` as Array<{ properties: number; revisions: number; templates: number }>;
  expect(after).toEqual(before);
});

test.skipIf(!isolated)("T11-01 rejects exports that exceed the import contract limits", async () => {
  if (!app || !fixtureWriter) throw new Error("TEST-11 application was not initialized.");
  const propertyPrefix = `EXPORT-LIMIT-${suffix}-`;
  await fixtureWriter`
    INSERT INTO properties (code, name, active)
    SELECT ${propertyPrefix} || number::text, 'Synthetic export limit property', true
    FROM generate_series(1, 100) AS number
  `;
  try {
    const response = await app.request("/api/admin/export", { headers: requestHeaders("admin") });
    expect(response.status).toBe(413);
    expect(await response.text()).not.toContain("Synthetic export limit property");
  } finally {
    await fixtureWriter`DELETE FROM properties WHERE code LIKE ${propertyPrefix + "%"}`;
  }
});

test.skipIf(!isolated)("readiness checks require a migrated table and application-role access", async () => {
  if (!database || !fixtureWriter || !appUrl) throw new Error("TEST-11 database was not initialized.");
  await checkDatabase(database.db);
  const applicationRole = quotedRole(appUrl);
  await fixtureWriter.unsafe(`REVOKE SELECT ON TABLE public."user" FROM ${applicationRole}`);
  await expect(checkDatabase(database.db)).rejects.toThrow();
  await fixtureWriter.unsafe(`GRANT SELECT ON TABLE public."user" TO ${applicationRole}`);
  await checkDatabase(database.db);
});

test.skipIf(!isolated)("T11-02: import validation is a dry run and leaves PostgreSQL unchanged", async () => {
  if (!app || !fixtureWriter) throw new Error("TEST-11 application was not initialized.");
  const exported = await app.request("/api/admin/export", { headers: requestHeaders("admin") });
  const payload = await exported.json();
  const before = await tableCounts(fixtureWriter);
  const response = await app.request("/api/admin/import/validate", {
    method: "POST",
    headers: requestHeaders("admin", true),
    body: JSON.stringify({ payload }),
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ valid: true, counts: { properties: 1, rooms: 1, services: 1 } });
  expect(await tableCounts(fixtureWriter)).toEqual(before);
});

test.skipIf(!isolated)("T11-03: orphan references reject the whole import without partial rows", async () => {
  if (!app || !fixtureWriter) throw new Error("TEST-11 application was not initialized.");
  const payload = makeImportPayload(`ORPHAN-${suffix}`);
  payload.properties[0]!.serviceRates[0]!.serviceCode = "MISSING-SERVICE";
  const before = await tableCounts(fixtureWriter);
  const response = await app.request("/api/admin/import/validate", {
    method: "POST",
    headers: requestHeaders("admin", true),
    body: JSON.stringify({ payload }),
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ valid: false, issues: [{ code: "INVALID_REFERENCE" }] });
  const apply = await app.request("/api/admin/import/apply", {
    method: "POST",
    headers: requestHeaders("admin", true),
    body: JSON.stringify({ payload, confirm: true }),
  });
  expect(apply.status).toBe(422);
  expect(await tableCounts(fixtureWriter)).toEqual(before);

  const unknown = await app.request("/api/admin/import/validate", {
    method: "POST",
    headers: requestHeaders("admin", true),
    body: JSON.stringify({ payload: { ...makeImportPayload(`UNKNOWN-${suffix}`), paymentProfiles: [] } }),
  });
  expect(unknown.status).toBe(422);

  await fixtureWriter.unsafe(`
    CREATE FUNCTION test_reject_settings_import_revision() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.body = 'Synthetic rollback trigger sentinel.' THEN RAISE EXCEPTION 'TEST-11 forced write failure'; END IF;
      RETURN NEW;
    END $$;
  `);
  await fixtureWriter.unsafe(`CREATE TRIGGER test_reject_settings_import_revision BEFORE INSERT ON content_revisions FOR EACH ROW EXECUTE FUNCTION test_reject_settings_import_revision()`);
  const rollbackPayload = makeImportPayload(`ROLLBACK-${suffix}`);
  rollbackPayload.properties[0]!.contentRevisions[0]!.body = "Synthetic rollback trigger sentinel.";
  const beforeRollback = await tableCounts(fixtureWriter);
  const failedWrite = await app.request("/api/admin/import/apply", {
    method: "POST",
    headers: requestHeaders("admin", true),
    body: JSON.stringify({ payload: rollbackPayload, confirm: true }),
  });
  expect(failedWrite.status).toBe(503);
  expect(await tableCounts(fixtureWriter)).toEqual(beforeRollback);
});

test.skipIf(!isolated)("T11-04: approval fields and changed property records cannot overwrite current configuration", async () => {
  if (!app || !fixtureWriter) throw new Error("TEST-11 application was not initialized.");
  const source = (await app.request("/api/admin/export", { headers: requestHeaders("admin") })).json();
  const payload = await source as SettingsTransferPayload;
  const withApproval = structuredClone(payload);
  withApproval.properties[0]!.contentRevisions[0] = {
    ...withApproval.properties[0]!.contentRevisions[0]!,
    status: "APPROVED",
  } as typeof withApproval.properties[0]["contentRevisions"][number];
  const approvalResponse = await app.request("/api/admin/import/apply", {
    method: "POST",
    headers: requestHeaders("admin", true),
    body: JSON.stringify({ payload: withApproval, confirm: true }),
  });
  expect(approvalResponse.status).toBe(422);

  const changed = structuredClone(payload);
  const target = changed.properties.find((property) => property.code.startsWith("TRANSFER-"));
  if (!target) throw new Error("TEST-11 synthetic source property is missing.");
  target.name = "Synthetic changed property name";
  const [before] = await fixtureWriter`
    SELECT property.name, revision.body, revision.status, revision.approved_by, revision.approved_at
    FROM properties AS property
    JOIN content_revisions AS revision ON revision.property_id = property.id
    WHERE property.id = ${sourcePropertyId}::uuid AND revision.id = ${sourceRevisionId}::uuid
  ` as Array<{ name: string; body: string; status: string; approved_by: string; approved_at: Date }>;
  const conflict = await app.request("/api/admin/import/apply", {
    method: "POST",
    headers: requestHeaders("admin", true),
    body: JSON.stringify({ payload: changed, confirm: true }),
  });
  expect(conflict.status).toBe(422);
  expect(await conflict.json()).toMatchObject({ valid: false, issues: [{ code: "CONFLICT" }] });
  const [after] = await fixtureWriter`
    SELECT property.name, revision.body, revision.status, revision.approved_by, revision.approved_at
    FROM properties AS property
    JOIN content_revisions AS revision ON revision.property_id = property.id
    WHERE property.id = ${sourcePropertyId}::uuid AND revision.id = ${sourceRevisionId}::uuid
  ` as Array<{ name: string; body: string; status: string; approved_by: string; approved_at: Date }>;
  expect(after).toEqual(before);
});

test.skipIf(!isolated)("T11-05: confirmed import creates reviewable drafts once and repeat apply is idempotent", async () => {
  if (!app || !fixtureWriter) throw new Error("TEST-11 application was not initialized.");
  const payload = makeImportPayload(`IMPORTED-${suffix}`);
  payload.globalTemplates.push({
    sourceId: crypto.randomUUID(),
    kind: "CFM",
    locale: "vi",
    variant: "VILLA",
    sourceRevision: 1,
    subjectTemplate: "Synthetic global confirmation",
    bodyTemplate: "Synthetic global body",
    requiredFields: [],
  });
  const beforeConfirmation = await tableCounts(fixtureWriter);
  const unconfirmed = await app.request("/api/admin/import/apply", {
    method: "POST",
    headers: requestHeaders("admin", true),
    body: JSON.stringify({ payload, confirm: false }),
  });
  expect(unconfirmed.status).toBe(422);
  expect(await tableCounts(fixtureWriter)).toEqual(beforeConfirmation);
  const first = await app.request("/api/admin/import/apply", {
    method: "POST",
    headers: requestHeaders("admin", true),
    body: JSON.stringify({ payload, confirm: true }),
  });
  expect(first.status).toBe(200);
  const firstResult = await first.json() as { valid: boolean; duplicate: boolean; batchId: string };
  expect(firstResult).toMatchObject({ valid: true, duplicate: false });
  expect(firstResult.batchId).toBeString();

  const repeatedPayload = { ...payload, exportedAt: "2026-12-04T10:00:00.000Z" };
  const second = await app.request("/api/admin/import/apply", {
    method: "POST",
    headers: requestHeaders("admin", true),
    body: JSON.stringify({ payload: repeatedPayload, confirm: true }),
  });
  expect(second.status).toBe(200);
  expect(await second.json()).toMatchObject({ valid: true, duplicate: true, batchId: firstResult.batchId });
  const imported = await fixtureWriter`
    SELECT
      (SELECT count(*)::int FROM properties WHERE code = ${`IMPORTED-${suffix}`}) AS properties,
      (SELECT count(*)::int FROM content_revisions WHERE property_id = (SELECT id FROM properties WHERE code = ${`IMPORTED-${suffix}`})) AS revisions,
      (SELECT count(*)::int FROM service_rate_revisions WHERE service_code_id = (SELECT id FROM service_codes WHERE code = 'IMPORT-SERVICE' AND property_id = (SELECT id FROM properties WHERE code = ${`IMPORTED-${suffix}`}))) AS rates,
      (SELECT count(*)::int FROM templates WHERE property_id = (SELECT id FROM properties WHERE code = ${`IMPORTED-${suffix}`}) AND status = 'DRAFT' AND approved_by IS NULL AND approved_at IS NULL) AS draft_templates,
      (SELECT count(*)::int FROM templates WHERE property_id IS NULL AND kind = 'CFM' AND locale = 'vi' AND variant = 'VILLA' AND status = 'DRAFT' AND approved_by IS NULL AND approved_at IS NULL) AS global_draft_templates,
      (SELECT count(*)::int FROM settings_import_batches WHERE id = ${firstResult.batchId}::uuid) AS batches
  ` as Array<{ properties: number; revisions: number; rates: number; draft_templates: number; global_draft_templates: number; batches: number }>;
  expect(imported[0]).toEqual({ properties: 1, revisions: 1, rates: 1, draft_templates: 1, global_draft_templates: 1, batches: 1 });
  const listed = await app.request(`/api/admin/templates?propertyId=${sourcePropertyId}&kind=CFM&locale=vi&variant=VILLA&status=DRAFT`, {
    headers: requestHeaders("admin"),
  });
  expect(listed.status).toBe(200);
  expect(await listed.json()).toMatchObject({ items: [{ propertyId: null, kind: "CFM", locale: "vi", variant: "VILLA", status: "DRAFT" }] });
  const [draftState] = await fixtureWriter`
    SELECT status, approved_by, approved_at FROM content_revisions
    WHERE property_id = (SELECT id FROM properties WHERE code = ${`IMPORTED-${suffix}`})
  ` as Array<{ status: string; approved_by: string | null; approved_at: Date | null }>;
  expect(draftState).toEqual({ status: "DRAFT", approved_by: null, approved_at: null });
});

test.skipIf(!isolated)("T11-05: an alias-only policy change becomes a reviewable draft", async () => {
  if (!app || !fixtureWriter) throw new Error("TEST-11 application was not initialized.");
  const exported = await app.request("/api/admin/export", { headers: requestHeaders("admin") });
  const payload = await exported.json() as SettingsTransferPayload;
  const property = payload.properties.find((item) => item.code.startsWith("TRANSFER-"));
  const revision = property?.contentRevisions.find((item) => item.sourceId === sourceRevisionId);
  if (!revision) throw new Error("TEST-11 approved source revision is missing from export.");
  revision.aliasesByLocale = [{ locale: "en", aliases: ["synthetic transfer policy", "synthetic alternate policy"] }];
  const response = await app.request("/api/admin/import/apply", {
    method: "POST",
    headers: requestHeaders("admin", true),
    body: JSON.stringify({ payload, confirm: true }),
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ valid: true, duplicate: false });
  const [draft] = await fixtureWriter`
    SELECT revision.id::text AS id, revision.status, alias.normalized_aliases
    FROM content_revisions AS revision
    JOIN content_revision_aliases AS alias ON alias.content_revision_id = revision.id
    WHERE revision.property_id = ${sourcePropertyId}::uuid
      AND revision.topic_key = 'SYNTHETIC_TRANSFER_POLICY' AND revision.locale = 'en'
      AND revision.status = 'DRAFT'
    ORDER BY revision.revision DESC LIMIT 1
  ` as Array<{ id: string; status: string; normalized_aliases: string[] }>;
  expect(draft).toMatchObject({ status: "DRAFT", normalized_aliases: ["synthetic transfer policy", "synthetic alternate policy"] });
});

test.skipIf(!isolated)("T11-06: editors cannot transfer settings and admin audit exposes only admin metadata", async () => {
  if (!app || !fixtureWriter) throw new Error("TEST-11 application was not initialized.");
  const editorExport = await app.request("/api/admin/export", { headers: requestHeaders("editor") });
  expect(editorExport.status).toBe(403);
  const payload = makeImportPayload(`EDITOR-${suffix}`);
  const editorImport = await app.request("/api/admin/import/apply", {
    method: "POST",
    headers: requestHeaders("editor", true),
    body: JSON.stringify({ payload, confirm: true }),
  });
  expect(editorImport.status).toBe(403);

  await fixtureWriter`
    INSERT INTO audit_events (actor_id, action, entity_type, entity_id, outcome, source, changed_fields)
    VALUES
      (${adminId}, 'USER_ROLE_CHANGED', 'user', ${editorId}, 'SUCCESS', 'ADMIN_UI', ARRAY['role']),
      (${adminId}, 'CFM_GENERATED', 'CFM', 'synthetic-template-id', 'SUCCESS', 'ADMIN_UI', ARRAY[]::text[])
  `;

  const audit = await app.request("/api/admin/audit?limit=50", { headers: requestHeaders("admin") });
  expect(audit.status).toBe(200);
  const body = await audit.text();
  expect(body).toContain("SETTINGS_EXPORT");
  expect(body).toContain("SETTINGS_IMPORT_APPLIED");
  expect(body).toContain("USER_ROLE_CHANGED");
  expect(body).not.toContain("CFM_GENERATED");
  for (const excluded of ["SYNTHETIC-BANK-SENTINEL", "Synthetic policy body.", "Synthetic signature sentinel", "accountNo"])
    expect(body).not.toContain(excluded);
});
