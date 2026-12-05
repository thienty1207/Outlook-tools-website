import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { SQL } from "bun";
import { createApp } from "../../apps/api/src/app";
import { createIdentity } from "../../apps/api/src/auth";
import { createLoginRateLimiter } from "../../apps/api/src/login-rate-limiter";
import { createCatalogService, createDatabase, createKnowledgeBaseService, createTemplateService } from "../../packages/db/src";
import { migrateDatabase } from "../../packages/db/src/migrate";

const migrationUrl = Bun.env.BRT_TEST_DATABASE_URL;
const appUrl = Bun.env.BRT_TEST_APP_DATABASE_URL;
const cleanupUrl = Bun.env.BRT_TEST_CLEANUP_DATABASE_URL;
const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 16);
const appOrigin = "http://127.0.0.1:4196";
const users = { user: `templates-user-${suffix}`, editor: `templates-editor-${suffix}`, admin: `templates-admin-${suffix}` };
const password = `synthetic-templates-${crypto.randomUUID()}-only`;
type Signature = { userId: string; displayName: string; title: string; phone: string | null; email: string | null; body: string };
let isolatedName: string | undefined;
let adminConnection: SQL | undefined;
let cleanupConnection: SQL | undefined;
let fixtureWriter: SQL | undefined;
let database: ReturnType<typeof createDatabase> | undefined;
let app: ReturnType<typeof createApp> | undefined;
let propertyId: string | undefined;
let secondPropertyId: string | undefined;
let roomTypeId: string | undefined;
let serviceCodeId: string | undefined;
let stayBoundaryServiceId: string | undefined;
const cookies: Partial<Record<keyof typeof users, string>> = {};

function parseLoopback(raw: string | undefined, databaseExpected: "test" | "postgres"): URL | undefined {
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    const local = ["127.0.0.1", "localhost", "::1"].includes(url.hostname);
    const correctDatabase = databaseExpected === "test"
      ? decodeURIComponent(url.pathname.slice(1)).endsWith("_test")
      : url.pathname === "/postgres";
    return ["postgres:", "postgresql:"].includes(url.protocol) && local && correctDatabase ? url : undefined;
  } catch {
    return undefined;
  }
}

const isolated = Boolean(parseLoopback(migrationUrl, "test") && parseLoopback(appUrl, "test") && parseLoopback(cleanupUrl, "postgres"));
if (Bun.env.BRT_REQUIRE_IDENTITY_TEST_DB === "1" && !isolated) {
  throw new Error("TEST-06 requires isolated loopback PostgreSQL migration/app URLs and the container cleanup URL.");
}

function databaseUrl(raw: string, name: string) {
  const url = new URL(raw);
  url.pathname = `/${name}`;
  return url.toString();
}

function role(raw: string) {
  const name = decodeURIComponent(new URL(raw).username);
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error("TEST-06 PostgreSQL role name is invalid.");
  return `"${name}"`;
}

describe.skipIf(!isolated)("TEST-06 templates on isolated PostgreSQL", () => {
  beforeAll(async () => {
    if (!migrationUrl || !appUrl || !cleanupUrl) throw new Error("TEST-06 database URLs are unavailable.");
    const migration = new URL(migrationUrl);
    const application = new URL(appUrl);
    if (migration.host !== application.host || migration.pathname !== application.pathname || migration.username === application.username) {
      throw new Error("TEST-06 requires separate migration and application roles on the same isolated PostgreSQL database.");
    }
    isolatedName = `brt_templates_${suffix}_test`;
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
      GRANT SELECT, INSERT, UPDATE ON TABLE public.properties, public.room_types, public.service_codes, public.content_revisions, public.service_rate_revisions, public.templates, public.payment_profiles TO ${role(appUrl)};
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.aliases, public.signatures TO ${role(appUrl)};
      GRANT SELECT ON TABLE public.knowledge_topics, public.content_revision_aliases TO ${role(appUrl)};
      GRANT SELECT, INSERT ON TABLE public.audit_events TO ${role(appUrl)};
    `);
    database = createDatabase(isolatedApp);
    const knowledgeBase = createKnowledgeBaseService(database.db);
    const catalog = createCatalogService(database.db);
    const templates = createTemplateService(database.db);
    const secret = Bun.env.BRT_TEST_AUTH_SECRET;
    if (!secret || secret.length < 32) throw new Error("TEST-06 requires an isolated authentication secret.");
    const identity = createIdentity(database.db, {
      APP_ENV: "test", APP_ORIGIN: appOrigin, DATABASE_URL: isolatedApp,
      AUTH_SECRET: secret, PORT: 4196, HOST: "127.0.0.1",
    });
    const passwordHash = await (await identity.$context).password.hash(password);
    for (const [kind, id] of Object.entries(users)) {
      await fixtureWriter`
        INSERT INTO "user" (id, name, email, role, "emailVerified", disabled)
        VALUES (${id}, ${`Synthetic ${kind}`}, ${`${id}@example.invalid`}, ${kind}, true, false)
      `;
      await fixtureWriter`
        INSERT INTO account (id, "accountId", "providerId", "userId", password)
        VALUES (${crypto.randomUUID()}, ${id}, 'credential', ${id}, ${passwordHash})
      `;
    }
    propertyId = crypto.randomUUID();
    secondPropertyId = crypto.randomUUID();
    await fixtureWriter`
      INSERT INTO properties (id, code, name) VALUES
        (${propertyId}::uuid, ${`TEMPLATE-${suffix}`}, 'Synthetic TEST-06 property'),
        (${secondPropertyId}::uuid, ${`TEMPLATE-OTHER-${suffix}`}, 'Synthetic second property')
    `;
    roomTypeId = crypto.randomUUID();
    await fixtureWriter`
      INSERT INTO room_types (id, property_id, code, display_name_vi, display_name_en)
      VALUES (${roomTypeId}::uuid, ${propertyId}::uuid, ${`ROOM-${suffix}`.toUpperCase()}, 'Synthetic Deluxe VI', 'Synthetic Deluxe EN')
    `;
    serviceCodeId = crypto.randomUUID();
    await fixtureWriter`
      INSERT INTO service_codes (id, property_id, code, label_vi, label_en)
      VALUES (${serviceCodeId}::uuid, ${propertyId}::uuid, ${`SVC-${suffix}`.toUpperCase()}, 'Synthetic service VI', 'Synthetic service EN')
    `;
    await fixtureWriter`
      INSERT INTO service_rate_revisions
        (service_code_id, amount_vnd, unit, effective_from, status, revision, approved_by, approved_at)
      VALUES (${serviceCodeId}::uuid, 80000, 'PER_STAY', '2030-01-01', 'APPROVED', 1, ${users.admin}, now())
    `;
    stayBoundaryServiceId = crypto.randomUUID();
    await fixtureWriter`
      INSERT INTO service_codes (id, property_id, code, label_vi, label_en)
      VALUES (${stayBoundaryServiceId}::uuid, ${propertyId}::uuid, ${`BOUNDARY-${suffix}`.toUpperCase()}, 'Synthetic boundary VI', 'Synthetic boundary EN')
    `;
    await fixtureWriter`
      INSERT INTO service_rate_revisions
        (service_code_id, amount_vnd, unit, effective_from, effective_to, status, revision, approved_by, approved_at)
      VALUES
        (${stayBoundaryServiceId}::uuid, 70000, 'PER_STAY', '2030-03-01', '2030-04-01', 'APPROVED', 1, ${users.admin}, now()),
        (${stayBoundaryServiceId}::uuid, 90000, 'PER_STAY', '2030-04-01', null, 'APPROVED', 2, ${users.admin}, now())
    `;
    app = createApp({
      auth: identity,
      knowledgeBase,
      catalog,
      templates,
      checkDatabase: async () => undefined,
      appOrigin,
      loginRateLimiter: createLoginRateLimiter(database.client, secret),
    });
    for (const kind of Object.keys(users) as Array<keyof typeof users>) {
      const response = await app.request("/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: appOrigin },
        body: JSON.stringify({ email: `${users[kind]}@example.invalid`, password }),
      });
      if (!response.ok) throw new Error(`Synthetic TEST-06 ${kind} login failed (${response.status}).`);
      const cookie = response.headers.getSetCookie()
        .find((header) => /(?:__Secure-)?brt\.session_token=/i.test(header))?.split(";")[0];
      if (!cookie) throw new Error(`Synthetic TEST-06 ${kind} session cookie was not issued.`);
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
    for (const kind of Object.keys(cookies) as Array<keyof typeof cookies>) delete cookies[kind];
  });

  function requestHeaders(kind: keyof typeof users, json = false) {
    return new Headers({
      ...(cookies[kind] ? { cookie: cookies[kind]! } : {}),
      ...(json ? { "content-type": "application/json", origin: appOrigin } : {}),
    });
  }

  async function createTemplate(): Promise<string> {
    if (!app || !propertyId) throw new Error("TEST-06 setup is missing.");
    const response = await app.request("/api/admin/templates", {
      method: "POST",
      headers: requestHeaders("admin", true),
      body: JSON.stringify({
        propertyId, kind: "EMAIL", locale: "en",
        subjectTemplate: "Hello {{ guestName }}",
        bodyTemplate: "<p>{{ guestName }} · {{ totalAmountManual }} · {{ paymentProfile }} · {{ services }}</p><img src=x onerror=alert(1)><script>alert(1)</script>",
        requiredFields: ["guestName", "totalAmountManual"],
      }),
    });
    if (response.status !== 201) throw new Error(`Synthetic TEST-06 template create failed (${response.status}): ${await response.text()}`);
    const result = await response.json() as { item: { id: string } };
    const updated = await app.request(`/api/admin/templates/${result.item.id}`, {
      method: "PATCH", headers: requestHeaders("admin", true),
      body: JSON.stringify({ requiredFields: ["guestName", "totalAmountManual"] }),
    });
    if (!updated.ok) throw new Error(`Synthetic TEST-06 template draft update failed (${updated.status}).`);
    const approved = await app.request(`/api/admin/templates/${result.item.id}/approve`, {
      method: "POST", headers: requestHeaders("admin", true), body: JSON.stringify({ reason: "Synthetic isolated TEST-06 approval" }),
    });
    if (!approved.ok) throw new Error(`Synthetic TEST-06 template approval failed (${approved.status}).`);
    return result.item.id;
  }

  test("T06-01: a new database contains no template, payment-profile, or signature rows", async () => {
    if (!fixtureWriter) throw new Error("TEST-06 fixture writer is missing.");
    const jsonChecks = await fixtureWriter`SELECT brt_is_jsonb_string_array('["guestName","totalAmountManual"]'::jsonb) AS strings_ok, jsonb_typeof('{"institution":"Synthetic test institution"}'::jsonb) AS object_type` as Array<{ strings_ok: boolean; object_type: string }>;
    expect(jsonChecks[0]).toEqual({ strings_ok: true, object_type: "object" });
    const rows = await fixtureWriter`
      SELECT (SELECT count(*)::int FROM templates) AS templates,
             (SELECT count(*)::int FROM payment_profiles) AS payment_profiles,
             (SELECT count(*)::int FROM signatures) AS signatures
    ` as Array<{ templates: number; payment_profiles: number; signatures: number }>;
    expect(rows[0]).toEqual({ templates: 0, payment_profiles: 0, signatures: 0 });
  });

  test("T06-02/T06-03/T06-04: template access is authenticated; render is escaped, transient and reports missing manual fields", async () => {
    if (!app || !propertyId || !fixtureWriter) throw new Error("TEST-06 setup is missing.");
    const unauthenticated = await app.request(`/api/templates?propertyId=${propertyId}&kind=EMAIL&locale=en`);
    expect(unauthenticated.status).toBe(401);
    expect(unauthenticated.headers.get("Cache-Control")).toBe("no-store");
    const templateId = await createTemplate();
    const payload = {
      propertyId, kind: "EMAIL", locale: "en", asOf: "2030-01-01",
      guestName: "<img src=x onerror=alert(1)>Synthetic guest",
      serviceItems: [{ serviceCodeId, quantity: 2 }],
    };
    const response = await app.request("/api/templates/render", {
      method: "POST", headers: requestHeaders("user", true), body: JSON.stringify(payload),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const result = await response.json() as {
      html: string;
      text: string;
      ready: boolean;
      missingFields: string[];
      requiredMissingFields: string[];
      revisions: { template: { id: string } };
    };
    expect(result.ready).toBe(false);
    expect(result.missingFields).toEqual(["totalAmountManual", "paymentProfile"]);
    expect(result.requiredMissingFields).toEqual(["totalAmountManual"]);
    expect(result.revisions.template.id).toBe(templateId);
    expect(result.html).not.toContain("<img");
    expect(result.html).not.toContain("<script");
    expect(result.html).toContain("&lt;img");
    expect(result.text).toContain("Synthetic guest");
    expect(result.text).toContain("Synthetic service EN — 80,000 VND / PER_STAY · quantity 2");
    expect(result.text).not.toContain("160000");
    const persisted = await fixtureWriter`SELECT count(*)::int AS count FROM templates` as Array<{ count: number }>;
    const auditLeak = await fixtureWriter`SELECT count(*)::int AS count FROM audit_events WHERE entity_id = ${templateId} AND reason LIKE '%Synthetic guest%'` as Array<{ count: number }>;
    expect(persisted[0]?.count).toBe(1);
    expect(auditLeak[0]?.count).toBe(0);
  });

  test("T06/S05: rendering uses the complete stay window and blocks a service-rate boundary conflict", async () => {
    if (!app || !propertyId || !stayBoundaryServiceId) throw new Error("TEST-06 stay-window fixture is missing.");
    const created = await app.request("/api/admin/templates", {
      method: "POST",
      headers: requestHeaders("admin", true),
      body: JSON.stringify({
        propertyId, kind: "EMAIL", locale: "vi",
        subjectTemplate: "Stay rate",
        bodyTemplate: "<p>{{ services }}</p>",
        requiredFields: ["services"],
      }),
    });
    expect(created.status).toBe(201);
    const templateId = (await created.json() as { item: { id: string } }).item.id;
    const approval = await app.request(`/api/admin/templates/${templateId}/approve`, {
      method: "POST", headers: requestHeaders("admin", true),
      body: JSON.stringify({ reason: "Synthetic stay-boundary test approval" }),
    });
    expect(approval.status).toBe(200);

    const rendered = await app.request("/api/templates/render", {
      method: "POST", headers: requestHeaders("user", true),
      body: JSON.stringify({
        propertyId, kind: "EMAIL", locale: "vi", asOf: "2030-03-31",
        checkIn: "2030-03-31", checkOut: "2030-04-02",
        serviceItems: [{ serviceCodeId: stayBoundaryServiceId }],
      }),
    });
    expect(rendered.status).toBe(200);
    const result = await rendered.json() as { ready: boolean; missingFields: string[]; text: string };
    expect(result.ready).toBe(false);
    expect(result.missingFields).toContain("services");
    expect(result.text).not.toContain("70000");
    expect(result.text).not.toContain("90000");
  });

  test("T06-05: only admin can read or change payment profiles; approvals are scoped and audited without payment values", async () => {
    if (!app || !propertyId || !secondPropertyId || !fixtureWriter) throw new Error("TEST-06 setup is missing.");
    const before = await fixtureWriter`SELECT count(*)::int AS profiles FROM payment_profiles` as Array<{ profiles: number }>;
    const auditBefore = await fixtureWriter`SELECT count(*)::int AS audits FROM audit_events` as Array<{ audits: number }>;
    for (const kind of ["user", "editor"] as const) {
      const get = await app.request(`/api/admin/payment-profiles?propertyId=${propertyId}&locale=en`, { headers: requestHeaders(kind) });
      expect(get.status).toBe(403);
      const write = await app.request("/api/admin/payment-profiles", {
        method: "POST", headers: requestHeaders(kind, true),
        body: JSON.stringify({ propertyId, locale: "en", details: { institution: "Synthetic test bank" }, effectiveFrom: "2030-01-01" }),
      });
      expect(write.status).toBe(403);
    }
    const afterDenied = await fixtureWriter`SELECT count(*)::int AS profiles FROM payment_profiles` as Array<{ profiles: number }>;
    const auditAfterDenied = await fixtureWriter`SELECT count(*)::int AS audits FROM audit_events` as Array<{ audits: number }>;
    expect(afterDenied[0]?.profiles).toBe(before[0]?.profiles);
    expect(auditAfterDenied[0]?.audits).toBe(auditBefore[0]?.audits);

    const missingReason = await app.request("/api/admin/payment-profiles", {
      method: "POST", headers: requestHeaders("admin", true),
      body: JSON.stringify({
        propertyId, locale: "en", details: { institution: "Synthetic test institution" },
        effectiveFrom: "2030-01-01",
      }),
    });
    expect(missingReason.status).toBe(422);
    const profileReason = "Synthetic TEST-06 profile lifecycle change";

    const first = await app.request("/api/admin/payment-profiles", {
      method: "POST", headers: requestHeaders("admin", true),
      body: JSON.stringify({ propertyId, locale: "en", details: { institution: "Synthetic test institution", accountLabel: "Synthetic test account" }, effectiveFrom: "2030-01-01", effectiveTo: "2030-04-01", reason: profileReason }),
    });
    if (first.status !== 201) throw new Error(`Synthetic TEST-06 payment create failed (${first.status}): ${await first.text()}`);
    expect(first.status).toBe(201);
    const firstItem = (await first.json() as { item: { id: string } }).item;
    const updateWithoutReason = await app.request(`/api/admin/payment-profiles/${firstItem.id}`, {
      method: "PATCH", headers: requestHeaders("admin", true),
      body: JSON.stringify({ effectiveTo: "2030-04-01" }),
    });
    expect(updateWithoutReason.status).toBe(422);
    const updatedFirst = await app.request(`/api/admin/payment-profiles/${firstItem.id}`, {
      method: "PATCH", headers: requestHeaders("admin", true),
      body: JSON.stringify({ details: { institution: "Synthetic test institution", accountLabel: "Synthetic test account" }, effectiveFrom: "2030-01-01", effectiveTo: "2030-04-01", reason: profileReason }),
    });
    expect(updatedFirst.status).toBe(200);
    const approveWithoutReason = await app.request(`/api/admin/payment-profiles/${firstItem.id}/approve`, { method: "POST", headers: requestHeaders("admin", true), body: "{}" });
    expect(approveWithoutReason.status).toBe(422);
    const approve = await app.request(`/api/admin/payment-profiles/${firstItem.id}/approve`, {
      method: "POST", headers: requestHeaders("admin", true), body: JSON.stringify({ reason: profileReason }),
    });
    expect(approve.status).toBe(200);
    const secondPropertyDraft = await app.request("/api/admin/payment-profiles", {
      method: "POST", headers: requestHeaders("admin", true),
      body: JSON.stringify({ propertyId: secondPropertyId, locale: "en", details: { institution: "Different synthetic institution" }, effectiveFrom: "2030-01-01", reason: profileReason }),
    });
    expect(secondPropertyDraft.status).toBe(201);
    const secondPropertyProfile = (await secondPropertyDraft.json() as { item: { id: string } }).item;
    const approveOtherProperty = await app.request(`/api/admin/payment-profiles/${secondPropertyProfile.id}/approve`, {
      method: "POST", headers: requestHeaders("admin", true), body: JSON.stringify({ reason: profileReason }),
    });
    expect(approveOtherProperty.status).toBe(200);

    const overlapDraft = await app.request("/api/admin/payment-profiles", {
      method: "POST", headers: requestHeaders("admin", true),
      body: JSON.stringify({ propertyId, locale: "en", details: { institution: "Synthetic overlap test profile" }, effectiveFrom: "2030-03-01", effectiveTo: "2030-05-01", reason: profileReason }),
    });
    expect(overlapDraft.status).toBe(201);
    const overlapId = (await overlapDraft.json() as { item: { id: string } }).item.id;
    const overlapApproval = await app.request(`/api/admin/payment-profiles/${overlapId}/approve`, {
      method: "POST", headers: requestHeaders("admin", true), body: JSON.stringify({ reason: profileReason }),
    });
    expect(overlapApproval.status).toBe(409);
    const overlapStored = await fixtureWriter`SELECT status FROM payment_profiles WHERE id = ${overlapId}::uuid` as Array<{ status: string }>;
    expect(overlapStored).toEqual([{ status: "DRAFT" }]);

    const rendered = await app.request("/api/templates/render", {
      method: "POST", headers: requestHeaders("user", true),
      body: JSON.stringify({
        propertyId, kind: "EMAIL", locale: "en", asOf: "2030-02-01",
        guestName: "Synthetic transient guest", totalAmountManual: "120000",
        serviceItems: [{ serviceCodeId, quantity: 2 }],
      }),
    });
    expect(rendered.status).toBe(200);
    const renderedResult = await rendered.json() as { text: string; ready: boolean };
    expect(renderedResult.ready).toBe(true);
    expect(renderedResult.text).toContain("120,000");
    expect(renderedResult.text).toContain("Synthetic test institution");
    expect(renderedResult.text).not.toContain("Different synthetic institution");
    expect(renderedResult.text).not.toContain("160,000");

    const retireWithoutReason = await app.request(`/api/admin/payment-profiles/${firstItem.id}/retire`, {
      method: "POST", headers: requestHeaders("admin", true), body: "{}",
    });
    expect(retireWithoutReason.status).toBe(422);
    const retired = await app.request(`/api/admin/payment-profiles/${firstItem.id}/retire`, {
      method: "POST", headers: requestHeaders("admin", true), body: JSON.stringify({ reason: profileReason }),
    });
    expect(retired.status).toBe(200);

    const malformedTemplate = await app.request("/api/admin/templates", {
      method: "POST", headers: requestHeaders("admin", true),
      body: JSON.stringify({ propertyId, kind: "EMAIL", locale: "en", subjectTemplate: "{{ 7 * 7 }}", bodyTemplate: "{% include '/etc/passwd' %}", requiredFields: [] }),
    });
    expect(malformedTemplate.status).toBe(422);
    const storedAudit = await fixtureWriter`SELECT reason, changed_fields FROM audit_events WHERE entity_id = ${firstItem.id}` as Array<{ reason: string | null; changed_fields: string[] }>;
    expect(storedAudit).toHaveLength(4);
    expect(storedAudit.every((event) => event.reason === profileReason)).toBe(true);
    expect(storedAudit.flatMap((event) => event.changed_fields).includes("details")).toBe(true);
  });

  test("T06-01/T06-07: render all four exact CFM selections with synthetic runtime data and no fallback", async () => {
    if (!app || !propertyId || !secondPropertyId || !roomTypeId || !fixtureWriter || !serviceCodeId) throw new Error("TEST-06 setup is missing.");
    const policyTopicKey = "synthetic-cancellation";
    const topicId = crypto.randomUUID();
    await fixtureWriter`INSERT INTO knowledge_topics (id, property_id, topic_key) VALUES (${topicId}::uuid, ${propertyId}::uuid, ${policyTopicKey})`;
    for (const locale of ["vi", "en"] as const) {
      const profile = await app.request("/api/admin/payment-profiles", {
        method: "POST", headers: requestHeaders("admin", true),
        body: JSON.stringify({
          propertyId, locale,
          details: {
            beneficiaryName: "Synthetic TEST-06 beneficiary",
            accountNo: "TEST-ACCOUNT-06",
            bankName: "Synthetic TEST-06 bank",
          },
          effectiveFrom: "2030-06-01",
          reason: "Synthetic isolated T06-07 preview setup",
        }),
      });
      if (profile.status !== 201) throw new Error(`Synthetic TEST-06 payment profile create failed (${profile.status}).`);
      const profileId = (await profile.json() as { item: { id: string } }).item.id;
      const profileApproval = await app.request(`/api/admin/payment-profiles/${profileId}/approve`, {
        method: "POST", headers: requestHeaders("admin", true),
        body: JSON.stringify({ reason: "Synthetic isolated T06-07 preview setup" }),
      });
      if (!profileApproval.ok) throw new Error(`Synthetic TEST-06 payment profile approval failed (${profileApproval.status}).`);

      await fixtureWriter`
        INSERT INTO content_revisions
          (id, property_id, topic_key, locale, label, content_type, body, conditions, effective_from, status, revision, approved_by, approved_at)
        VALUES
          (${crypto.randomUUID()}::uuid, ${propertyId}::uuid, ${policyTopicKey}, ${locale}, 'Synthetic policy', 'POLICY', 'Synthetic cancellation text for isolated TEST-06 only', '{}'::jsonb, '2030-06-01', 'APPROVED', 1, ${users.admin}, now())
      `;
    }

    for (const variant of ["RESORT", "VILLA"] as const) {
      for (const locale of ["vi", "en"] as const) {
        const marker = `Synthetic ${variant} ${locale}`;
        const labels = locale === "en"
          ? {
              confirmation: "Confirmation No.", guest: "Guest’s Name", guests: "Number of Guests",
              arrival: "Arrival date", departure: "Departure date", nights: "Room night(s)",
              room: variant === "RESORT" ? "Room type" : "Villa type", request: "Special request",
              rate: variant === "RESORT" ? "Room rate" : "Villa rate", total: "Total",
              bank: "Bank account", policy: "Cancellation Policy", invoice: "VAT invoice",
              pickup: "4 Pick-up", dropoff: variant === "RESORT" ? "4Drop- off" : "4Drop-off",
            }
          : {
              confirmation: "Mã xác nhận", guest: "Tên khách", guests: "Số lượng khách",
              arrival: "Ngày nhận phòng", departure: "Ngày trả phòng", nights: "Số đêm",
              room: variant === "RESORT" ? "Loại phòng" : "Loại villa", request: "Yêu cầu đặt biệt",
              rate: variant === "RESORT" ? "Giá phòng" : "Giá villa", total: "Tổng cộng",
              bank: "Tài khoản ngân hàng", policy: "Chính sách hủy", invoice: "Thông tin xuất hóa đơn",
              pickup: "4Chuyến đón", dropoff: "4Chuyến tiễn",
            };
        const guestCountTemplate = locale === "en"
          ? "Adults: {{adultCount}} · Children under 12: {{childCountUnder12}}"
          : "{{adultCount}} người lớn · {{childCountUnder12}} trẻ dưới 12 tuổi";
        const bodyTemplate = `<table border="1" cellpadding="4" cellspacing="0" width="100%"><tbody>
          <tr><th colspan="2" width="24%">${labels.confirmation}:</th><td colspan="4" width="76%">{{confirmationNo}}</td></tr>
          <tr><th colspan="2" width="24%">${labels.guest}:</th><td colspan="4" width="76%">{{guestName}}</td></tr>
          <tr><th colspan="2" width="24%">${labels.guests}:</th><td colspan="4" width="76%">${guestCountTemplate}</td></tr>
          <tr><th colspan="2" width="24%">${labels.arrival}:</th><td colspan="2" width="51%">{{checkIn}}</td><th width="17%">${locale === "en" ? "Check-in time" : "Giờ nhận phòng"}:</th><td width="8%">15:00</td></tr>
          <tr><th colspan="2" width="24%">${labels.departure}:</th><td colspan="2" width="51%">{{checkOut}}</td><th width="17%">${locale === "en" ? "Check-out time" : "Giờ trả phòng"}:</th><td width="8%">12:00</td></tr>
          <tr><th colspan="2" width="24%">${labels.nights}:</th><td colspan="4" width="76%">{{nights}}</td></tr>
          <tr><th colspan="2" width="24%">${labels.room}:</th><td colspan="4" width="76%">{{roomCount}} × {{roomLabel}}</td></tr>
          <tr><th colspan="2" width="24%">${labels.request}:</th><td colspan="4" width="76%">{{specialRequest}}</td></tr>
          <tr><th colspan="2" width="24%">${labels.rate}:</th><td colspan="4" width="76%">{{roomRateVnd}} VND/room/night<br>{{services}}</td></tr>
          <tr><th colspan="2" width="24%">${labels.total}:</th><td colspan="4" width="76%">{{totalAmountManual}} VND</td></tr>
          <tr><th colspan="2">${locale === "en" ? "Rate inclusion" : "Giá phòng bao gồm"}:</th><td colspan="4">Synthetic inclusion text for TEST-06</td></tr>
          <tr><th colspan="2" rowspan="2">${locale === "en" ? "Payment method" : "Hình thức thanh toán"}:</th><td colspan="4">Synthetic total-payment instruction for TEST-06</td></tr>
          <tr><td colspan="4">Synthetic incidental-charge instruction for TEST-06</td></tr>
          <tr><th colspan="2" rowspan="4" width="24%">${labels.bank}:</th><th width="16%">Beneficiary Name</th><td colspan="3" width="60%">{{paymentBeneficiaryName}}</td></tr>
          <tr><th width="16%">Account No.</th><td colspan="3" width="60%">{{paymentAccountNo}}</td></tr>
          <tr><th width="16%">Bank name</th><td colspan="3" width="60%">{{paymentBankName}}</td></tr>
          <tr><th width="16%">Details</th><td colspan="3" width="60%">{{confirmationNo}}</td></tr>
          <tr><th colspan="2">${labels.policy}:</th><td colspan="4">{{bookingPolicy}}</td></tr>
          <tr><th colspan="2">${locale === "en" ? "Miscellaneous" : "Thông tin khác"}:</th><td colspan="4">Synthetic miscellaneous terms for TEST-06</td></tr>
          <tr><td colspan="6" width="100%">${locale === "en" ? "Transportation Service by fixed Shuttle Bus" : "Dịch vụ đón tiễn sân bay theo lịch trình Shuttle Bus cố định"}: Synthetic shuttle terms for TEST-06</td></tr>
          <tr><th width="16%">${labels.pickup}:</th><td colspan="5" width="84%">Synthetic pickup terms for TEST-06</td></tr>
          <tr><th width="16%">${labels.dropoff}:</th><td colspan="5" width="84%">Synthetic drop-off terms for TEST-06</td></tr>
          <tr><th colspan="2">${labels.invoice}:</th><td colspan="4">{{invoiceInfo}}</td></tr>
        </tbody></table>`;
        const created = await app.request("/api/admin/templates", {
          method: "POST", headers: requestHeaders("admin", true),
          body: JSON.stringify({
            propertyId, kind: "CFM", variant, locale,
            subjectTemplate: marker,
            bodyTemplate,
            requiredFields: [
              "confirmationNo", "guestName", "adultCount", "childCountUnder12", "checkIn", "checkOut", "nights", "roomLabel",
              "roomCount", "roomRateVnd", "services", "paymentBeneficiaryName", "paymentAccountNo", "paymentBankName",
              "specialRequest", "bookingPolicy", "invoiceInfo", "totalAmountManual",
            ],
          }),
        });
        expect(created.status).toBe(201);
        const item = (await created.json() as { item: { id: string } }).item;
        const approved = await app.request(`/api/admin/templates/${item.id}/approve`, {
          method: "POST", headers: requestHeaders("admin", true), body: JSON.stringify({ reason: "Synthetic isolated CFM fixture approval" }),
        });
        expect(approved.status).toBe(200);
        const exact = await app.request(`/api/templates?propertyId=${propertyId}&kind=CFM&variant=${variant}&locale=${locale}`, { headers: requestHeaders("user") });
        const exactResult = await exact.json() as { configured: boolean; item: { subjectTemplate: string } | null };
        expect(exactResult.configured).toBe(true);
        expect(exactResult.item?.subjectTemplate).toBe(marker);

        const rendered = await app.request("/api/templates/render", {
          method: "POST", headers: requestHeaders("user", true),
          body: JSON.stringify({
            propertyId, kind: "CFM", variant, locale, asOf: "2030-06-01",
            guestName: "Synthetic TEST-06 guest", confirmationNo: "TEST-CFM-001", adultCount: 2, childCountUnder12: 1,
            specialRequest: "Synthetic TEST-06 request value",
            checkIn: "2030-06-01", checkOut: "2030-06-04", roomTypeId, roomCount: 1,
            roomRateVnd: "2345678", serviceItems: [{ serviceCodeId, quantity: 2 }],
            policyTopicKeys: [policyTopicKey], invoiceInfo: "Synthetic invoice test value", totalAmountManual: "7654321",
          }),
        });
        expect(rendered.status).toBe(200);
        const preview = await rendered.json() as { html: string; text: string; ready: boolean; missingFields: string[]; revisions: { template: { revision: number }; paymentProfile: { revision: number } | null } };
        expect(preview.ready).toBe(true);
        expect(preview.missingFields).toEqual([]);
        expect(preview.revisions.template.revision).toBe(1);
        expect(preview.revisions.paymentProfile).not.toBeNull();
        expect(preview.revisions.paymentProfile?.revision).toBeGreaterThan(0);
        expect(preview.html).toMatch(/<table\b/);
        expect(preview.html).toContain(`border="1" cellpadding="4" cellspacing="0" width="100%"`);
        expect(preview.html).toContain(`colspan="2" rowspan="4"`);
        expect(preview.html).toContain(`colspan="4"`);
        expect(preview.html).toContain(`width="24%"`);
        expect(preview.html.match(/<tr>/g)).toHaveLength(23);
        expect(preview.text).toContain("Synthetic TEST-06 guest");
        expect(preview.text).toContain("TEST-CFM-001");
        expect(preview.text).toContain(locale === "en" ? "Adults: 2 · Children under 12: 1" : "2 người lớn · 1 trẻ dưới 12 tuổi");
        expect(preview.text).toContain("Synthetic TEST-06 request value");
        expect(preview.text).toContain("Beneficiary Name | Synthetic TEST-06 beneficiary");
        expect(preview.text).toContain("Account No. | TEST-ACCOUNT-06");
        expect(preview.text).toContain("Bank name | Synthetic TEST-06 bank");
        expect(preview.text).toContain("Details | TEST-CFM-001");
        expect(preview.text).toContain(locale === "en" ? "01st Jun 2030" : "01/06/2030");
        expect(preview.text).toContain("2,345,678 VND/room/night");
        expect(preview.text).toContain("7,654,321 VND");
        expect(preview.text).toContain("80,000 VND / PER_STAY · quantity 2");
        expect(preview.text).toContain("Synthetic cancellation text for isolated TEST-06 only");
        expect(preview.text).not.toContain("160,000");

        const outputDirectory = Bun.env.BRT_SPEC06_PREVIEW_DIR;
        if (outputDirectory) {
          if (outputDirectory !== "/tmp/brt-spec06-t06-07/previews") throw new Error("T06-07 synthetic previews may only be written to the dedicated /tmp directory.");
          const safeHtml = `<!doctype html><html lang="${locale}"><meta charset="utf-8"><title>${marker}</title><style>body{font:11pt Arial,sans-serif;margin:24px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #777;padding:5px;text-align:left;vertical-align:top}th{white-space:nowrap}</style><body><h1>${marker} · synthetic preview</h1>${preview.html}</body></html>`;
          await Bun.write(`${outputDirectory}/${variant}-${locale}.html`, safeHtml);
          await Bun.write(`${outputDirectory}/${variant}-${locale}.txt`, preview.text);
        }
      }
    }
    const wrongVariant = await app.request(`/api/templates?propertyId=${propertyId}&kind=CFM&variant=VILLA&locale=en`, { headers: requestHeaders("user") });
    const wrongResult = await wrongVariant.json() as { item: { subjectTemplate: string } | null };
    expect(wrongResult.item?.subjectTemplate).toBe("Synthetic VILLA en");
    const wrongProperty = await app.request(`/api/templates?propertyId=${secondPropertyId}&kind=CFM&variant=VILLA&locale=en`, { headers: requestHeaders("user") });
    expect(await wrongProperty.json()).toMatchObject({ item: null, configured: false });
  });

  test("T06-06: signatures are session-owned, including when the principal is admin", async () => {
    if (!app || !fixtureWriter) throw new Error("TEST-06 setup is missing.");
    for (const kind of ["user", "editor", "admin"] as const) {
      const saved = await app.request("/api/me/signature", {
        method: "PUT", headers: requestHeaders(kind, true),
        body: JSON.stringify({ displayName: `Synthetic ${kind}`, title: "Test role", body: `Signature ${kind}` }),
      });
      expect(saved.status).toBe(200);
    }
    const userSignature = await app.request("/api/me/signature", { headers: requestHeaders("user") });
    const userBody = await userSignature.json() as { item: Signature | null };
    expect(userBody.item?.displayName).toBe("Synthetic user");
    const adminOwn = await app.request(`/api/me/signature?userId=${encodeURIComponent(users.user)}`, { headers: requestHeaders("admin") });
    const adminBody = await adminOwn.json() as { item: Signature | null };
    expect(adminBody.item?.displayName).toBe("Synthetic admin");
    expect(adminBody.item?.userId).not.toBe(users.user);
    const attemptedOverride = await app.request("/api/me/signature", {
      method: "PUT", headers: requestHeaders("admin", true),
      body: JSON.stringify({ userId: users.user, displayName: "Synthetic attack", title: "No override", body: "Synthetic body" }),
    });
    expect(attemptedOverride.status).toBe(422);
    const rowCount = await fixtureWriter`SELECT count(*)::int AS count FROM signatures` as Array<{ count: number }>;
    expect(rowCount[0]?.count).toBe(3);
  });
});
