import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { SQL } from "bun";
import { createApp } from "../../apps/api/src/app";
import { createIdentity } from "../../apps/api/src/auth";
import { createLoginRateLimiter } from "../../apps/api/src/login-rate-limiter";
import { createCatalogService, createDatabase, createEmailFavoritesService, createKnowledgeBaseService, createTemplateService } from "../../packages/db/src";
import { migrateDatabase } from "../../packages/db/src/migrate";

const migrationUrl = Bun.env.BRT_TEST_DATABASE_URL;
const appUrl = Bun.env.BRT_TEST_APP_DATABASE_URL;
const cleanupUrl = Bun.env.BRT_TEST_CLEANUP_DATABASE_URL;
const appOrigin = "http://127.0.0.1:4198";
const secret = Bun.env.BRT_TEST_AUTH_SECRET ?? "synthetic-spec09-test-secret-with-32-characters";
const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 14);
const userId = `quick-cfm-user-${suffix}`;
const email = `${userId}@example.invalid`;
const password = `synthetic-spec09-${crypto.randomUUID()}-only`;
let databaseName: string | undefined;
let adminConnection: SQL | undefined;
let cleanupConnection: SQL | undefined;
let fixtureWriter: SQL | undefined;
let database: ReturnType<typeof createDatabase> | undefined;
let app: ReturnType<typeof createApp> | undefined;
let cookie: string | undefined;
let propertyId: string;
let emptyPropertyId: string;
let roomId: string;
let serviceIds: Record<string, string> = {};
let templateIds: Record<string, string> = {};
const routeErrors: unknown[] = [];

function databaseUrl(raw: string, name: string) {
  const url = new URL(raw);
  url.pathname = `/${name}`;
  return url.toString();
}

function quotedRole(raw: string) {
  const name = decodeURIComponent(new URL(raw).username);
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error("SPEC-09 test database role is invalid.");
  return `"${name}"`;
}

function validLoopbackUrl(raw: string | undefined, databaseSuffix: "_test" | "/postgres"): raw is string {
  if (!raw) return false;
  try {
    const url = new URL(raw);
    return ["postgres:", "postgresql:"].includes(url.protocol)
      && ["127.0.0.1", "localhost", "::1"].includes(url.hostname)
      && (databaseSuffix === "/postgres" ? url.pathname === databaseSuffix : decodeURIComponent(url.pathname.slice(1)).endsWith(databaseSuffix));
  } catch {
    return false;
  }
}

const hasIsolatedDatabase = validLoopbackUrl(migrationUrl, "_test")
  && validLoopbackUrl(appUrl, "_test")
  && validLoopbackUrl(cleanupUrl, "/postgres");

if (Bun.env.BRT_REQUIRE_QUICK_CFM_TEST_DB === "1" && !hasIsolatedDatabase) {
  throw new Error("SPEC-09 integration tests require isolated loopback PostgreSQL migration, app and cleanup URLs.");
}
if (secret.length < 32) throw new Error("SPEC-09 tests require a synthetic test-only authentication secret of at least 32 characters.");

const integration = describe.skipIf(!hasIsolatedDatabase)("SPEC-09 CFM on isolated PostgreSQL", () => {
  beforeAll(async () => {
    if (!migrationUrl || !appUrl || !cleanupUrl) throw new Error("SPEC-09 PostgreSQL URLs are unavailable.");
    const migration = new URL(migrationUrl);
    const application = new URL(appUrl);
    if (migration.host !== application.host || migration.pathname !== application.pathname || migration.username === application.username) {
      throw new Error("SPEC-09 requires separate migration and application roles on one isolated PostgreSQL test database.");
    }
    if (decodeURIComponent(new URL(cleanupUrl).username) !== "postgres") throw new Error("SPEC-09 cleanup requires the disposable PostgreSQL administrator.");

    databaseName = `brt_quick_cfm_${suffix}_test`;
    adminConnection = new SQL(databaseUrl(migrationUrl, "postgres"));
    cleanupConnection = new SQL(cleanupUrl);
    await adminConnection.unsafe(`CREATE DATABASE "${databaseName}" OWNER ${quotedRole(migrationUrl)}`);
    await adminConnection.unsafe(`GRANT CONNECT ON DATABASE "${databaseName}" TO ${quotedRole(appUrl)}`);
    const isolatedMigrationUrl = databaseUrl(migrationUrl, databaseName);
    const isolatedAppUrl = databaseUrl(appUrl, databaseName);
    await migrateDatabase(isolatedMigrationUrl);
    fixtureWriter = new SQL(isolatedMigrationUrl);
    await fixtureWriter.unsafe(`
      GRANT USAGE ON SCHEMA public TO ${quotedRole(appUrl)};
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public."user", public.session, public.account, public.verification, public.auth_login_limits TO ${quotedRole(appUrl)};
      GRANT SELECT ON TABLE public.properties, public.room_types, public.service_codes, public.service_rate_revisions,
        public.aliases, public.knowledge_topics, public.content_revisions, public.content_revision_aliases,
        public.templates, public.payment_profiles, public.signatures TO ${quotedRole(appUrl)};
      GRANT SELECT, INSERT ON TABLE public.audit_events TO ${quotedRole(appUrl)};
    `);

    database = createDatabase(isolatedAppUrl);
    const identity = createIdentity(database.db, {
      APP_ENV: "test", APP_ORIGIN: appOrigin, DATABASE_URL: isolatedAppUrl,
      AUTH_SECRET: secret, PORT: 4198, HOST: "127.0.0.1",
    });
    const passwordHash = await (await identity.$context).password.hash(password);
    await fixtureWriter`
      INSERT INTO "user" (id, name, email, role, "emailVerified", disabled)
      VALUES (${userId}, 'Synthetic SPEC-09 account', ${email}, 'user', true, false)
    `;
    await fixtureWriter`
      INSERT INTO account (id, "accountId", "providerId", "userId", password)
      VALUES (${crypto.randomUUID()}, ${userId}, 'credential', ${userId}, ${passwordHash})
    `;

    propertyId = crypto.randomUUID();
    emptyPropertyId = crypto.randomUUID();
    roomId = crypto.randomUUID();
    await fixtureWriter`
      INSERT INTO properties (id, code, name) VALUES
        (${propertyId}::uuid, ${`QCFM-${suffix}`.toUpperCase()}, 'Synthetic SPEC-09 test property'),
        (${emptyPropertyId}::uuid, ${`QCFM-EMPTY-${suffix}`.toUpperCase()}, 'Synthetic empty property')
    `;
    await fixtureWriter`
      INSERT INTO room_types (id, property_id, code, display_name_vi, display_name_en)
      VALUES (${roomId}::uuid, ${propertyId}::uuid, 'DLX', 'Phòng tổng hợp', 'Synthetic Deluxe Room')
    `;
    await fixtureWriter`
      INSERT INTO aliases (property_id, room_type_id, target_type, locale, normalized_alias)
      VALUES (${propertyId}::uuid, ${roomId}::uuid, 'ROOM_TYPE', 'en', 'deluxe')
    `;

    serviceIds = { effective: crypto.randomUUID(), split: crypto.randomUUID(), expired: crypto.randomUUID(), dateMismatch: crypto.randomUUID() };
    await fixtureWriter`
      INSERT INTO service_codes (id, property_id, code, label_vi, label_en) VALUES
        (${serviceIds.effective}::uuid, ${propertyId}::uuid, 'BREAKFAST', 'Bữa sáng tổng hợp', 'Synthetic breakfast'),
        (${serviceIds.split}::uuid, ${propertyId}::uuid, 'SEASONAL', 'Dịch vụ theo mùa tổng hợp', 'Synthetic seasonal service'),
        (${serviceIds.expired}::uuid, ${propertyId}::uuid, 'OLD-SERVICE', 'Dịch vụ cũ tổng hợp', 'Synthetic expired service'),
        (${serviceIds.dateMismatch}::uuid, ${propertyId}::uuid, 'DATE-SPLIT', 'Dịch vụ theo ngày tổng hợp', 'Synthetic date-split service')
    `;
    await fixtureWriter`
      INSERT INTO service_rate_revisions (service_code_id, amount_vnd, unit, effective_from, effective_to, status, revision, approved_by, approved_at) VALUES
        (${serviceIds.effective}::uuid, 120000, 'PER_PERSON', '2031-01-01', NULL, 'APPROVED', 3, ${userId}, now()),
        (${serviceIds.split}::uuid, 100000, 'PER_NIGHT', '2031-01-01', '2031-04-11', 'APPROVED', 1, ${userId}, now()),
        (${serviceIds.split}::uuid, 110000, 'PER_NIGHT', '2031-04-11', NULL, 'APPROVED', 2, ${userId}, now()),
        (${serviceIds.expired}::uuid, 50000, 'PER_STAY', '2030-01-01', '2031-01-01', 'APPROVED', 1, ${userId}, now()),
        (${serviceIds.dateMismatch}::uuid, 100000, 'PER_PERSON', '2031-01-01', '2031-04-10', 'APPROVED', 1, ${userId}, now()),
        (${serviceIds.dateMismatch}::uuid, 120000, 'PER_PERSON', '2031-04-10', NULL, 'APPROVED', 2, ${userId}, now())
    `;

    await fixtureWriter`
      INSERT INTO signatures (user_id, display_name, title, phone, email, body)
      VALUES (${userId}, 'Synthetic Staff', 'Reservations', NULL, NULL, 'Synthetic signature')
    `;

    const topicId = crypto.randomUUID();
    const generalTopicId = crypto.randomUUID();
    await fixtureWriter`INSERT INTO knowledge_topics (id, property_id, topic_key) VALUES
      (${topicId}::uuid, ${propertyId}::uuid, 'CHILD_POLICY'),
      (${generalTopicId}::uuid, ${propertyId}::uuid, 'GENERAL_POLICY')`;
    await fixtureWriter`
      INSERT INTO content_revisions (property_id, topic_key, locale, label, content_type, body, conditions, effective_from, status, revision, approved_by, approved_at)
      VALUES
        (${propertyId}::uuid, 'CHILD_POLICY', 'en', 'Synthetic child policy', 'POLICY', 'Synthetic child age: {{childAge}}.', '{"childAge":{"min":0,"max":12}}'::jsonb, '2031-01-01', 'APPROVED', 1, ${userId}, now()),
        (${propertyId}::uuid, 'GENERAL_POLICY', 'en', 'Synthetic general policy EN', 'POLICY', 'Synthetic general approved policy.', '{}'::jsonb, '2031-01-01', 'APPROVED', 1, ${userId}, now()),
        (${propertyId}::uuid, 'GENERAL_POLICY', 'vi', 'Synthetic general policy VI', 'POLICY', 'Synthetic general approved policy.', '{}'::jsonb, '2031-01-01', 'APPROVED', 1, ${userId}, now())
    `;

    templateIds = {};
    for (const locale of ["en", "vi"] as const) {
      for (const variant of ["RESORT", "VILLA"] as const) {
        const id = crypto.randomUUID();
        templateIds[`${locale}-${variant}`] = id;
        await fixtureWriter`
          INSERT INTO templates (id, property_id, kind, locale, variant, revision, status, subject_template, body_template, required_fields, approved_by, approved_at)
          VALUES (${id}::uuid, ${propertyId}::uuid, 'CFM', ${locale}, ${variant}, 2, 'APPROVED',
            ${`Synthetic ${variant} ${locale.toUpperCase()} · {{guestName}}`},
            '<p>{{roomLabel}} · {{roomRateVnd}} · {{nights}}</p><p>{{adultCount}} adults · {{childCountUnder12}} children under 12</p><p>{{specialRequest}}</p><p>{{services}}</p><p>{{bookingPolicy}}</p><p>{{paymentProfile}}</p><p>{{signature}}</p><p>{{invoiceInfo}}</p>',
            '["guestName","roomLabel","roomRateVnd","adultCount","childCountUnder12","specialRequest","services","signature","invoiceInfo"]'::jsonb, ${userId}, now())
        `;
      }
    }

    app = createApp({
      auth: identity,
      knowledgeBase: createKnowledgeBaseService(database.db),
      catalog: createCatalogService(database.db),
      templates: createTemplateService(database.db),
      emailFavorites: createEmailFavoritesService(database.db),
      appOrigin,
      loginRateLimiter: createLoginRateLimiter(database.client, secret),
      checkDatabase: async () => undefined,
      onQuickCfmInternalError: (error) => routeErrors.push(error),
    });
    const signIn = await app.request("/api/auth/sign-in/email", {
      method: "POST",
      headers: { origin: appOrigin, "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (!signIn.ok) throw new Error(`Synthetic SPEC-09 authentication setup failed (${signIn.status}).`);
    cookie = signIn.headers.getSetCookie().find((header) => /(?:__Secure-)?brt\.session_token=/i.test(header))?.split(";")[0];
    if (!cookie) throw new Error("Synthetic SPEC-09 authentication cookie was not issued.");
  });

  afterAll(async () => {
    try {
      if (fixtureWriter) {
        const remaining = await fixtureWriter`
          SELECT
            (SELECT count(*)::int FROM properties WHERE id IN (${propertyId!}::uuid, ${emptyPropertyId!}::uuid)) AS properties,
            (SELECT count(*)::int FROM room_types WHERE id = ${roomId!}::uuid) AS rooms,
            (SELECT count(*)::int FROM audit_events WHERE action = 'CFM_GENERATED') AS cfm_audits
        ` as Array<{ properties: number; rooms: number; cfm_audits: number }>;
        if (Number(remaining[0]?.properties) !== 2 || Number(remaining[0]?.rooms) !== 1 || Number(remaining[0]?.cfm_audits) < 1) {
          throw new Error("SPEC-09 isolated database did not retain expected evidence before database cleanup.");
        }
      }
    } finally {
      await database?.close();
      await fixtureWriter?.close();
      await adminConnection?.close();
      if (cleanupConnection && databaseName) {
        await cleanupConnection.unsafe(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
      }
      await cleanupConnection?.close();
      database = undefined;
      fixtureWriter = undefined;
      adminConnection = undefined;
      cleanupConnection = undefined;
    }
  });

  function request(body: unknown, options: { cookie?: string; origin?: string } = {}) {
    return app!.request("/api/cfm/generate", {
      method: "POST",
      headers: {
        origin: options.origin ?? appOrigin,
        ...(options.cookie === undefined ? {} : { cookie: options.cookie }),
        "content-type": "application/json",
      },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
  }

  function parseBooking(input: unknown, options: { cookie?: string; origin?: string } = {}) {
    return app!.request("/api/cfm/parse", {
      method: "POST",
      headers: {
        origin: options.origin ?? appOrigin,
        ...(options.cookie === undefined ? {} : { cookie: options.cookie }),
        "content-type": "application/json",
      },
      body: typeof input === "string" ? input : JSON.stringify(input),
    });
  }

  const baseRequest = (overrides: Record<string, unknown> = {}) => ({
    propertyId,
    locale: "en",
    variant: "RESORT",
    asOf: "2031-04-01",
    booking: {
      guestName: "Synthetic Guest T09",
      checkIn: "2031-04-10",
      checkOut: "2031-04-12",
      roomCode: "DLX",
      roomRateVnd: "7654321",
      services: [{ code: "BREAKFAST", quantity: 2 }],
      adultCount: 2,
      childCountUnder12: 1,
      specialRequest: "Synthetic TEST-09 request",
      invoiceInfo: "Synthetic invoice info",
    },
    context: { policyTopicKeys: ["GENERAL_POLICY"] },
    ...overrides,
  });

  test("SPEC-12 S15: generation attempts are HMAC-keyed per user and capped at the configured window limit", async () => {
    if (!database || !fixtureWriter) throw new Error("Synthetic SPEC-12 rate-limit database is unavailable.");
    const syntheticUserId = `generation-limit-${suffix}`;
    const limiter = createLoginRateLimiter(database.client, secret, {
      maxGenerationAttempts: 2,
      generationWindowSeconds: 60,
    });
    expect(await limiter.registerGenerationAttempt(syntheticUserId)).toEqual({ allowed: true, retryAfterSeconds: 0 });
    expect(await limiter.registerGenerationAttempt(syntheticUserId)).toEqual({ allowed: true, retryAfterSeconds: 0 });
    const blocked = await limiter.registerGenerationAttempt(syntheticUserId);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    const expectedHash = createHmac("sha256", secret).update(`generation:${syntheticUserId}`).digest("hex");
    const [stored] = await fixtureWriter`
      SELECT "scopeHash", attempts FROM auth_login_limits WHERE "scopeHash" = ${expectedHash}
    ` as Array<{ scopeHash: string; attempts: number }>;
    expect(stored).toEqual({ scopeHash: expectedHash, attempts: 3 });
    expect(stored?.scopeHash).not.toContain(syntheticUserId);
  });

  test("T08-01/T08-03/T08-05/T08-08/T08-11: authenticated parse uses only the selected property's active code dictionary", async () => {
    const line = [
      "Mã booking: SYN-BOOKING-08",
      "Tên khách: Synthetic Guest T08",
      "Người lớn: 2",
      "Trẻ dưới 12 tuổi: 1",
      "Check-in: 02nd Feb 2027",
      "Check-out: 05th Feb 2027",
      "Số đêm: 3",
      "Loại phòng: 2×DLX",
      "Giá phòng: 8,765,432 VND/room/night",
      "Dịch vụ: BREAKFAST x2",
      "Tổng: 9,876,543 VND",
    ].join(" | ");
    const beforeAudits = await fixtureWriter!`SELECT count(*)::int AS count FROM audit_events` as Array<{ count: number }>;
    expect((await parseBooking({ input: line, propertyId, locale: "en" })).status).toBe(401);
    expect((await parseBooking({ input: line, propertyId, locale: "en" }, { cookie, origin: "https://invalid.example" })).status).toBe(403);

    const response = await parseBooking({ input: line, propertyId, locale: "en" }, { cookie });
    expect(response.status).toBe(200);
    const result = await response.json() as {
      readyForReview: boolean;
      parsed: Record<string, unknown> & { services: Array<{ code: string; quantity: number | null }> };
      issues: Array<{ code: string; field: string }>;
    };
    expect(result).toMatchObject({
      readyForReview: true,
      parsed: {
        bookingCode: "SYN-BOOKING-08",
        guestName: "Synthetic Guest T08",
        adultCount: 2,
        childCountUnder12: 1,
        checkIn: "2027-02-02",
        checkOut: "2027-02-05",
        nights: 3,
        roomCode: "DLX",
        roomCount: 2,
        roomRateVnd: "8765432",
        totalAmountManual: "9876543",
        services: [{ code: "BREAKFAST", quantity: 2 }],
      },
      issues: [],
    });
    expect("confirmationNo" in result.parsed).toBe(false);
    expect(JSON.stringify(result)).not.toContain("120000");

    const crossProperty = await parseBooking({ input: line, propertyId: emptyPropertyId, locale: "en" }, { cookie });
    expect(crossProperty.status).toBe(200);
    expect(await crossProperty.json()).toMatchObject({
      readyForReview: false,
      issues: expect.arrayContaining([expect.objectContaining({ code: "UNKNOWN_ROOM", field: "roomCode" })]),
    });

    const afterAudits = await fixtureWriter!`SELECT count(*)::int AS count FROM audit_events` as Array<{ count: number }>;
    expect(Number(afterAudits[0]?.count)).toBe(Number(beforeAudits[0]?.count));
    expect((await parseBooking("{" , { cookie })).status).toBe(400);
    expect((await parseBooking(JSON.stringify({ input: "x".repeat(5_000), propertyId, locale: "en" }), { cookie })).status).toBe(413);
  });

  test("T09-08: empty property/catalog/template state is blocking, and anonymous or foreign-origin requests are rejected", async () => {
    const noRoom = await request(baseRequest({ propertyId: emptyPropertyId }), { cookie });
    expect(noRoom.status).toBe(422);
    const emptyResult = await noRoom.json() as { ready: boolean; subject: string; html: string; issues: Array<{ code: string }> };
    expect(emptyResult).toMatchObject({ ready: false, subject: "", html: "" });
    expect(emptyResult.issues.map(({ code }) => code)).toContain("UNKNOWN_ROOM");
    expect((await request(baseRequest(), { cookie: undefined })).status).toBe(401);
    expect((await request(baseRequest(), { cookie, origin: "https://invalid.example" })).status).toBe(403);
  });

  test("T09-02/T09-04: all four approved template variants use canonical labels/rates and preserve manual amounts", async () => {
    for (const locale of ["en", "vi"] as const) {
      for (const variant of ["RESORT", "VILLA"] as const) {
        const response = await request(baseRequest({ locale, variant } ), { cookie });
        expect(response.status, "CFM generation request should return HTTP 200").toBe(200);
        const result = await response.json() as {
          ready: boolean;
          subject: string;
          html: string;
          revisions: { template: { id: string; revision: number } | null; services: Array<{ code: string; id: string; revision: number }> };
        };
        expect(result.ready).toBe(true);
        expect(result.subject).toContain(`${variant} ${locale.toUpperCase()}`);
        expect(result.html).toContain(locale === "en" ? "Synthetic Deluxe Room" : "Phòng tổng hợp");
        expect(result.html).toContain("7,654,321");
        expect(result.html).toContain("2 adults · 1 children under 12");
        expect(result.html).toContain("Synthetic TEST-09 request");
        expect(result.html).toContain("120,000 VND / PER_PERSON · quantity 2");
        expect(result.html).not.toContain("240,000");
        expect(result.revisions).toMatchObject({ template: { id: templateIds[`${locale}-${variant}`], revision: 2 }, services: [{ code: "BREAKFAST", id: expect.any(String), revision: 3 }] });
      }
    }
  });

  test("T09-03/T09-05: invalid stays, unknown room/service and expired/conflicting rate windows block without a preview", async () => {
    const cases = [
      { request: baseRequest({ booking: { ...(baseRequest().booking as object), checkOut: "2031-04-10" } }), code: "INVALID_INPUT", status: 422 },
      { request: baseRequest({ booking: { ...(baseRequest().booking as object), roomCode: "UNKNOWN" } }), code: "UNKNOWN_ROOM", status: 422 },
      { request: baseRequest({ booking: { ...(baseRequest().booking as object), services: [{ code: "UNKNOWN" }] } }), code: "UNKNOWN_SERVICE", status: 422 },
      { request: baseRequest({ booking: { ...(baseRequest().booking as object), services: [{ code: "OLD-SERVICE" }] } }), code: "SERVICE_RATE_UNAVAILABLE", status: 422 },
      { request: baseRequest({ booking: { ...(baseRequest().booking as object), services: [{ code: "SEASONAL" }] } }), code: "SERVICE_RATE_CONFLICT", status: 422 },
    ];
    for (const item of cases) {
      const response = await request(item.request, { cookie });
      expect(response.status).toBe(item.status);
      const result = await response.json() as {
        ready?: boolean;
        subject?: string;
        issues?: Array<{ code: string }>;
        error?: { code: string };
      };
      if (item.code === "INVALID_INPUT") {
        expect(result).toMatchObject({ error: { code: "INVALID_INPUT" } });
        continue;
      }
      expect(result.ready).toBe(false);
      expect(result.subject).toBe("");
      expect(result.issues?.some((entry) => entry.code === item.code)).toBe(true);
    }
  });

  test("T09-03: policy conditions require the selected context and block non-applicable policy", async () => {
    const requestValue = baseRequest({ context: { policyTopicKeys: ["CHILD_POLICY"] } });
    const missingContext = await request(requestValue, { cookie });
    expect(missingContext.status).toBe(422);
    expect(await missingContext.json()).toMatchObject({ ready: false, issues: [{ code: "POLICY_CONTEXT_MISSING" }] });
    const notApplicable = await request({
      ...requestValue,
      context: { policyTopicKeys: ["CHILD_POLICY"], childAge: 16 },
    }, { cookie });
    expect(notApplicable.status).toBe(422);
    expect(await notApplicable.json()).toMatchObject({ ready: false, issues: [{ code: "POLICY_NOT_APPLICABLE" }] });
  });

  test("T09-03: selected date and full stay must resolve to the same approved service rate", async () => {
    const value = baseRequest({ booking: { ...(baseRequest().booking as object), services: [{ code: "DATE-SPLIT" }] } });
    const response = await request(value, { cookie });
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ ready: false, issues: [{ code: "SERVICE_RATE_DATE_MISMATCH", field: "services" }] });
  });

  test("T09-02: unapproved payload fields are rejected and required template fields yield a not-ready preview", async () => {
    const tampered = JSON.parse(JSON.stringify(baseRequest())) as {
      booking: { [key: string]: unknown; services: Array<Record<string, unknown>> };
      [key: string]: unknown;
    };
    tampered.booking.services[0].rate = "1";
    tampered.booking.roomLabel = "Client supplied label";
    expect((await request(tampered, { cookie })).status).toBe(422);

    const missingRequest = structuredClone(baseRequest()) as { booking: Record<string, unknown> } & Record<string, unknown>;
    delete missingRequest.booking.invoiceInfo;
    const missing = await request(missingRequest, { cookie });
    expect(missing.status).toBe(200);
    const missingResult = await missing.json() as { ready: boolean; missingFields: string[] };
    expect(missingResult.ready).toBe(false);
    expect(missingResult.missingFields).toContain("invoiceInfo");

    const missingRoomRate = structuredClone(baseRequest()) as { booking: Record<string, unknown> } & Record<string, unknown>;
    delete missingRoomRate.booking.roomRateVnd;
    const noRate = await request(missingRoomRate, { cookie });
    expect(noRate.status).toBe(422);
    expect(await noRate.json()).toMatchObject({ ready: false, issues: [{ code: "MISSING_REQUIRED_FIELD", field: "booking.roomRateVnd" }] });
  });

  test("T09-07: successful generation audit contains only template provenance and no booking content", async () => {
    const rows = await fixtureWriter!`
      SELECT action, entity_type, entity_id, revision, changed_fields, actor_id
      FROM audit_events WHERE action = 'CFM_GENERATED' ORDER BY occurred_at DESC
    ` as Array<{ action: string; entity_type: string; entity_id: string; revision: number; changed_fields: string[]; actor_id: string }>;
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.action === "CFM_GENERATED" && row.entity_type === "CFM" && row.changed_fields.length === 0)).toBe(true);
    expect(rows.some((row) => JSON.stringify(row).includes("Synthetic Guest T09"))).toBe(false);
    const totalGuestMatches = await fixtureWriter!`SELECT count(*)::int AS total FROM audit_events WHERE entity_id = ${"Synthetic Guest T09"} OR action LIKE '%Synthetic Guest T09%'` as Array<{ total: number }>;
    expect(Number(totalGuestMatches[0]?.total)).toBe(0);
  });
});

void integration;
