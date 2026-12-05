import { afterAll, beforeAll, expect, test } from "bun:test";
import { SQL } from "bun";
import { writeFile, rm, mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";
import { createDatabase } from "../src/client";
import { grantApplicationDatabasePrivileges, migrationLockName } from "../src/migrate";
import { properties, serviceCodes, serviceRateRevisions } from "../src/schema";

const migrationUrl = Bun.env.BRT_TEST_DATABASE_URL;
const appUrl = Bun.env.BRT_TEST_APP_DATABASE_URL;
const businessTables = [
  "properties",
  "room_types",
  "service_codes",
  "knowledge_topics",
  "aliases",
  "content_revisions",
  "content_revision_aliases",
  "service_rate_revisions",
  "templates",
  "payment_profiles",
  "signatures",
  "favorites",
  "email_favorites",
  "email_favorite_topics",
  "settings_import_batches",
  "audit_events",
  "auth_login_limits",
  "user",
  "session",
  "account",
  "verification",
];

let migrationClient: SQL;
let appClient: SQL;
let testDatabaseOpened = false;

type ReservedClient = Awaited<ReturnType<InstanceType<typeof SQL>["reserve"]>>;

function postgresCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) return undefined;
  const postgresError = error as { code?: unknown; errno?: unknown };
  if (typeof postgresError.errno === "string") return postgresError.errno;
  return typeof postgresError.code === "string" ? postgresError.code : undefined;
}

async function expectPostgresFailure(
  client: ReservedClient,
  savepoint: string,
  operation: () => Promise<unknown>,
  expectedCode: string,
): Promise<void> {
  await client.unsafe(`SAVEPOINT ${savepoint}`);
  let failure: unknown;
  try {
    await operation();
  } catch (error) {
    failure = error;
  }
  expect(postgresCode(failure)).toBe(expectedCode);
  await client.unsafe(`ROLLBACK TO SAVEPOINT ${savepoint}`);
  await client.unsafe(`RELEASE SAVEPOINT ${savepoint}`);
}

function validateLocalTestUrl(raw: string | undefined, variableName: string): URL {
  if (!raw) throw new Error(`${variableName} is required for the isolated PostgreSQL test.`);

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${variableName} must be a valid loopback PostgreSQL test URL.`);
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new Error(`${variableName} must be a valid loopback PostgreSQL test URL.`);
  }
  const localHosts = new Set(["127.0.0.1", "localhost", "::1"]);
  let databaseName: string;
  try {
    databaseName = decodeURIComponent(url.pathname.slice(1));
  } catch {
    throw new Error(`${variableName} must be a valid loopback PostgreSQL test URL.`);
  }
  if (!localHosts.has(url.hostname) || !databaseName.endsWith("_test")) {
    throw new Error(`${variableName} must target loopback and a database ending in _test.`);
  }
  return url;
}

function startMigration(): { isComplete: () => boolean; done: Promise<void> } {
  const child = Bun.spawn(["bun", "run", "db:migrate"], {
    cwd: process.cwd(),
    env: {
      PATH: Bun.env.PATH ?? "",
      DATABASE_URL: appUrl!,
      MIGRATION_DATABASE_URL: migrationUrl!,
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  let complete = false;
  const done = Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
    .then(([stdout, stderr, exitCode]) => {
      if (exitCode !== 0) {
        let output = `${stdout}\n${stderr}`;
        for (const connectionString of [migrationUrl, appUrl]) {
          if (connectionString) output = output.replaceAll(connectionString, "[database URL redacted]");
        }
        throw new Error(`Database migration command failed (${exitCode}): ${output}`);
      }
    })
    .finally(() => {
      complete = true;
    });

  return { isComplete: () => complete, done };
}

function runMigration(): Promise<void> {
  return startMigration().done;
}

async function existingBusinessRowCount(): Promise<number> {
  const presentTables = await migrationClient`
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public' AND tablename = ANY(${businessTables})
  ` as Array<{ tablename: string }>;
  let count = 0;
  for (const { tablename } of presentTables) {
    if (!businessTables.includes(tablename)) throw new Error("Unexpected table name in test database.");
    const rows = await migrationClient.unsafe(
      `SELECT count(*)::int AS count FROM public."${tablename}"`,
    ) as Array<{ count: number }>;
    count += Number(rows[0]?.count ?? 0);
  }
  return count;
}

beforeAll(() => {
  const migrator = validateLocalTestUrl(migrationUrl, "BRT_TEST_DATABASE_URL");
  const app = validateLocalTestUrl(appUrl, "BRT_TEST_APP_DATABASE_URL");
  if (migrator.host !== app.host || migrator.pathname !== app.pathname) {
    throw new Error("The migration and app test roles must target the same isolated database.");
  }
  if (migrator.username === app.username) {
    throw new Error("The migration and app tests must use separate PostgreSQL roles.");
  }
  migrationClient = new SQL(migrationUrl!);
  appClient = new SQL(appUrl!);
  testDatabaseOpened = true;
});

afterAll(async () => {
  try {
    if (testDatabaseOpened) expect(await existingBusinessRowCount()).toBe(0);
  } finally {
    await Promise.all([migrationClient?.close(), appClient?.close()]);
  }
});

test("invalid test database URLs produce a generic error without echoing credentials", () => {
  const technicalSentinel = "technical-url-credential-sentinel";
  let message = "";
  try {
    validateLocalTestUrl(technicalSentinel, "BRT_TEST_DATABASE_URL");
  } catch (error) {
    if (error instanceof Error) message = error.message;
  }
  expect(message).toBe("BRT_TEST_DATABASE_URL must be a valid loopback PostgreSQL test URL.");
  expect(message).not.toContain(technicalSentinel);
});

test("T02-01: concurrent and repeated migrations on a pristine database leave business tables empty", async () => {
  const initialState = await migrationClient`
    SELECT NOT EXISTS (
             SELECT 1 FROM pg_namespace WHERE nspname = 'drizzle'
           ) AS migration_schema_absent,
           (SELECT count(*)::int FROM pg_tables WHERE schemaname = 'public') AS public_table_count
  ` as Array<{ migration_schema_absent: boolean; public_table_count: number }>;
  expect(initialState[0]?.migration_schema_absent).toBe(true);
  expect(Number(initialState[0]?.public_table_count)).toBe(0);
  expect(await existingBusinessRowCount()).toBe(0);

  const lockClient = await migrationClient.reserve();
  const lockQuery = `SELECT pg_advisory_lock(hashtextextended('${migrationLockName}:' || current_database(), 0))`;
  const unlockQuery = `SELECT pg_advisory_unlock(hashtextextended('${migrationLockName}:' || current_database(), 0))`;
  const runners: Array<ReturnType<typeof startMigration>> = [];
  let lockAcquired = false;
  try {
    await lockClient.unsafe(lockQuery);
    lockAcquired = true;
    runners.push(startMigration(), startMigration());
    let waitingRunners = 0;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const waitRows = await migrationClient`
        SELECT count(*)::int AS count
        FROM pg_locks
        WHERE locktype = 'advisory' AND NOT granted
      ` as Array<{ count: number }>;
      waitingRunners = Number(waitRows[0]?.count ?? 0);
      if (waitingRunners >= 2) break;
      await Bun.sleep(10);
    }
    expect(waitingRunners).toBe(2);
  } finally {
    try {
      if (lockAcquired) {
        const unlockRows = await lockClient.unsafe(unlockQuery) as Array<{ pg_advisory_unlock: boolean }>;
        expect(unlockRows[0]?.pg_advisory_unlock).toBe(true);
      }
    } finally {
      await Promise.allSettled(runners.map((runner) => runner.done));
      await lockClient.release();
    }
  }
  await Promise.all(runners.map((runner) => runner.done));
  expect(runners.every((runner) => runner.isComplete())).toBe(true);
  expect(await existingBusinessRowCount()).toBe(0);

  await runMigration();
  expect(await existingBusinessRowCount()).toBe(0);

  const history = await migrationClient`
    SELECT count(*)::int AS count FROM drizzle.__drizzle_migrations
  ` as Array<{ count: number }>;
  expect(Number(history[0]?.count)).toBe(7);
});

test("T02-02: duplicate room codes reject within a property and remain valid across properties", async () => {
  const token = crypto.randomUUID();
  const firstPropertyId = crypto.randomUUID();
  const secondPropertyId = crypto.randomUUID();
  const firstRoomId = crypto.randomUUID();
  const duplicateRoomId = crypto.randomUUID();
  const otherPropertyRoomId = crypto.randomUUID();
  const code = `TEST-${token.slice(0, 8).toUpperCase()}`;
  const client = await migrationClient.reserve();

  try {
    await client`BEGIN`;
    await client`
      INSERT INTO properties (id, code, name)
      VALUES (${firstPropertyId}::uuid, ${`TEST-A-${token}`}, 'Synthetic test property A')
    `;
    await client`
      INSERT INTO properties (id, code, name)
      VALUES (${secondPropertyId}::uuid, ${`TEST-B-${token}`}, 'Synthetic test property B')
    `;
    await client`
      INSERT INTO room_types (id, property_id, code, display_name_vi, display_name_en)
      VALUES (${firstRoomId}::uuid, ${firstPropertyId}::uuid, ${code}, 'Synthetic room', 'Synthetic room')
    `;

    await expectPostgresFailure(
      client,
      "duplicate_room_code",
      () => client`
        INSERT INTO room_types (id, property_id, code, display_name_vi, display_name_en)
        VALUES (${duplicateRoomId}::uuid, ${firstPropertyId}::uuid, ${code}, 'Duplicate test room', 'Duplicate test room')
      `,
      "23505",
    );

    await client`
      INSERT INTO room_types (id, property_id, code, display_name_vi, display_name_en)
      VALUES (${otherPropertyRoomId}::uuid, ${secondPropertyId}::uuid, ${code}, 'Synthetic room', 'Synthetic room')
    `;
    const rows = await client`
      SELECT property_id::text AS property_id
      FROM room_types
      WHERE code = ${code}
      ORDER BY property_id
    ` as Array<{ property_id: string }>;
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.property_id).sort()).toEqual(
      [firstPropertyId, secondPropertyId].sort(),
    );
  } finally {
    await client`ROLLBACK`;
    await client.release();
  }
});

test("T02-03: only one concurrent overlapping approval commits", async () => {
  const token = crypto.randomUUID();
  const propertyId = crypto.randomUUID();
  const topicId = crypto.randomUUID();
  const userId = `test-admin-${token}`;
  const firstRevisionId = crypto.randomUUID();
  const secondRevisionId = crypto.randomUUID();
  const topicKey = `test-topic-${token}`;
  const firstClient = await migrationClient.reserve();
  const secondClient = await migrationClient.reserve();

  const cleanupFixtures = async () => {
    const cleanup = await migrationClient.reserve();
    try {
      await cleanup`BEGIN`;
      await cleanup`ALTER TABLE public.content_revisions DISABLE TRIGGER content_revisions_immutable_approved`;
      await cleanup`DELETE FROM content_revisions WHERE id = ${firstRevisionId}::uuid`;
      await cleanup`DELETE FROM content_revisions WHERE id = ${secondRevisionId}::uuid`;
      await cleanup`ALTER TABLE public.content_revisions ENABLE TRIGGER content_revisions_immutable_approved`;
      await cleanup`DELETE FROM knowledge_topics WHERE id = ${topicId}::uuid`;
      await cleanup`DELETE FROM properties WHERE id = ${propertyId}::uuid`;
      await cleanup`DELETE FROM "user" WHERE id = ${userId}`;
      await cleanup`COMMIT`;
    } catch (error) {
      await cleanup`ROLLBACK`;
      throw error;
    } finally {
      await cleanup.release();
    }
  };

  try {
    await migrationClient`
      INSERT INTO "user" (id, name, email, role)
      VALUES (${userId}, 'Synthetic test admin', ${`test-admin-${token}@example.invalid`}, 'admin')
    `;
    await migrationClient`
      INSERT INTO properties (id, code, name)
      VALUES (${propertyId}::uuid, ${`TEST-${token}`}, 'Synthetic test property')
    `;
    await migrationClient`
      INSERT INTO knowledge_topics (id, property_id, topic_key)
      VALUES (${topicId}::uuid, ${propertyId}::uuid, ${topicKey})
    `;
    for (const [id, revision, from, to] of [
      [firstRevisionId, 1, "2032-05-01", "2032-05-06"],
      [secondRevisionId, 2, "2032-05-03", "2032-05-08"],
    ] as const) {
      await migrationClient`
        INSERT INTO content_revisions (
          id, property_id, topic_key, locale, label, content_type, body,
          effective_from, effective_to, status, revision
        ) VALUES (
          ${id}::uuid, ${propertyId}::uuid, ${topicKey}, 'en', 'Synthetic test label',
          'INFO', 'Synthetic test-only revision body', ${from}::date, ${to}::date, 'DRAFT', ${revision}
        )
      `;
    }

    await firstClient`BEGIN`;
    await secondClient`BEGIN`;
    await firstClient`SET application_name = 'brt_t02_03_first'`;
    await secondClient`SET application_name = 'brt_t02_03_second'`;
    await firstClient`
      UPDATE content_revisions
      SET status = 'APPROVED', approved_by = ${userId}, approved_at = now()
      WHERE id = ${firstRevisionId}::uuid
    `;

    let secondFailure: unknown;
    let secondCompleted = false;
    const secondApproval = secondClient`
      UPDATE content_revisions
      SET status = 'APPROVED', approved_by = ${userId}, approved_at = now()
      WHERE id = ${secondRevisionId}::uuid
    `.then(
      () => { secondCompleted = true; },
      (error: unknown) => { secondFailure = error; secondCompleted = true; },
    );
    let secondWaitedForLock = false;
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const waiting = await migrationClient`
        SELECT EXISTS (
          SELECT 1 FROM pg_stat_activity
          WHERE application_name = 'brt_t02_03_second'
            AND state = 'active'
            AND wait_event_type = 'Lock'
        ) AS waiting
      ` as Array<{ waiting: boolean }>;
      if (waiting[0]?.waiting) {
        secondWaitedForLock = true;
        break;
      }
      if (secondCompleted) break;
      await Bun.sleep(10);
    }
    if (!secondWaitedForLock) {
      const activity = await migrationClient`
        SELECT application_name, state, wait_event_type, wait_event,
               position('UPDATE content_revisions' in query) > 0 AS is_approval_update
        FROM pg_stat_activity
        WHERE application_name LIKE 'brt_t02_03_%'
        ORDER BY application_name
      ` as Array<{
        application_name: string;
        state: string;
        wait_event_type: string | null;
        wait_event: string | null;
        is_approval_update: boolean;
      }>;
      throw new Error(`Concurrent approval lock wait was not observed: ${JSON.stringify(activity)}`);
    }
    expect(secondWaitedForLock).toBe(true);
    await firstClient`COMMIT`;

    await secondApproval;
    expect(postgresCode(secondFailure)).toBe("23P01");
    await secondClient`ROLLBACK`;

    const approved = await migrationClient`
      SELECT id::text AS id
      FROM content_revisions
      WHERE property_id = ${propertyId}::uuid
        AND topic_key = ${topicKey}
        AND status = 'APPROVED'
    ` as Array<{ id: string }>;
    expect(approved).toEqual([{ id: firstRevisionId }]);
  } finally {
    await Promise.allSettled([
      firstClient`ROLLBACK`,
      secondClient`ROLLBACK`,
    ]);
    await Promise.all([firstClient.release(), secondClient.release()]);
    try {
      await cleanupFixtures();
    } catch { /* afterAll verifies the disposable test database has no fixture rows */ }
  }
});

test("T02-04: invalid rate rows fail constraints and leave no partial writes", async () => {
  const token = crypto.randomUUID();
  const propertyId = crypto.randomUUID();
  const serviceId = crypto.randomUUID();
  const invalidAmountId = crypto.randomUUID();
  const invalidWindowId = crypto.randomUUID();
  const invalidForeignKeyId = crypto.randomUUID();
  const client = await migrationClient.reserve();

  try {
    await client`BEGIN`;
    await client`
      INSERT INTO properties (id, code, name)
      VALUES (${propertyId}::uuid, ${`TEST-${token}`}, 'Synthetic constraint test property')
    `;
    await client`
      INSERT INTO service_codes (id, property_id, code, label_vi, label_en)
      VALUES (${serviceId}::uuid, ${propertyId}::uuid, 'TEST-SERVICE', 'Synthetic service', 'Synthetic service')
    `;
    await expectPostgresFailure(
      client,
      "negative_rate",
      () => client`
        INSERT INTO service_rate_revisions (
          id, service_code_id, amount_vnd, unit, effective_from, revision
        ) VALUES (${invalidAmountId}::uuid, ${serviceId}::uuid, -1, 'PER_NIGHT', '2030-01-01', 1)
      `,
      "23514",
    );
    await expectPostgresFailure(
      client,
      "invalid_effective_window",
      () => client`
        INSERT INTO service_rate_revisions (
          id, service_code_id, amount_vnd, unit, effective_from, effective_to, revision
        ) VALUES (${invalidWindowId}::uuid, ${serviceId}::uuid, 1000, 'PER_NIGHT', '2030-01-01', '2030-01-01', 1)
      `,
      "23514",
    );
    await expectPostgresFailure(
      client,
      "missing_service_foreign_key",
      () => client`
        INSERT INTO service_rate_revisions (
          id, service_code_id, amount_vnd, unit, effective_from, revision
        ) VALUES (${invalidForeignKeyId}::uuid, ${crypto.randomUUID()}::uuid, 1000, 'PER_NIGHT', '2030-01-01', 1)
      `,
      "23503",
    );

    for (const id of [invalidAmountId, invalidWindowId, invalidForeignKeyId]) {
      const rows = await client`
        SELECT count(*)::int AS count FROM service_rate_revisions WHERE id = ${id}::uuid
      ` as Array<{ count: number }>;
      expect(Number(rows[0]?.count)).toBe(0);
    }
  } finally {
    await client`ROLLBACK`;
    await client.release();
  }
});

test("T02-05: Drizzle preserves synthetic BIGINT VND and DATE values across timezone settings", async () => {
  const token = crypto.randomUUID();
  const propertyId = crypto.randomUUID();
  const serviceId = crypto.randomUUID();
  const revisionId = crypto.randomUUID();
  const database = createDatabase(migrationUrl!);
  const amountVnd = 999_999_999_999n;
  const effectiveFrom = "2030-03-10";

  try {
    await database.db.transaction(async (transaction) => {
      await transaction.execute(sql`SET LOCAL TIME ZONE 'Pacific/Honolulu'`);
      await transaction.insert(properties).values({
        id: propertyId,
        code: `TEST-${token}`,
        name: "Synthetic serialization test property",
      });
      await transaction.insert(serviceCodes).values({
        id: serviceId,
        propertyId,
        code: "TEST-SERVICE",
        labelVi: "Synthetic service",
        labelEn: "Synthetic service",
      });
      await transaction.insert(serviceRateRevisions).values({
        id: revisionId,
        serviceCodeId: serviceId,
        amountVnd,
        unit: "PER_NIGHT",
        effectiveFrom,
        revision: 1,
      });
      const [stored] = await transaction
        .select({ amountVnd: serviceRateRevisions.amountVnd, effectiveFrom: serviceRateRevisions.effectiveFrom })
        .from(serviceRateRevisions)
        .where(eq(serviceRateRevisions.id, revisionId));

      expect(typeof stored?.amountVnd).toBe("bigint");
      expect(stored?.amountVnd).toBe(amountVnd);
      expect(stored?.effectiveFrom).toBe(effectiveFrom);

      await transaction.delete(serviceRateRevisions).where(eq(serviceRateRevisions.id, revisionId));
      await transaction.delete(serviceCodes).where(eq(serviceCodes.id, serviceId));
      await transaction.delete(properties).where(eq(properties.id, propertyId));
    });
  } finally {
    await database.close();
  }
});

test("T02-02 and T02-04: PostgreSQL exposes the required unique, FK, and value constraints", async () => {
  const indexes = await migrationClient`
    SELECT indexname, indexdef
    FROM pg_indexes
    WHERE schemaname = 'public'
  ` as Array<{ indexname: string; indexdef: string }>;
  const indexDefinition = (name: string) => {
    const index = indexes.find((row) => row.indexname === name);
    expect(index).toBeDefined();
    return index?.indexdef.toLowerCase() ?? "";
  };
  for (const [name, relation] of [
    ["room_types_property_code_unique", "room_types"],
    ["service_codes_property_code_unique", "service_codes"],
  ]) {
    const definition = indexDefinition(name);
    expect(definition).toContain("create unique index");
    expect(definition).toContain(`on public.${relation}`);
    expect(definition).toContain("(property_id, code)");
  }
  const aliasLookup = indexDefinition("aliases_property_locale_normalized_idx");
  expect(aliasLookup).toContain("create index");
  expect(aliasLookup).not.toContain("create unique index");
  expect(aliasLookup).toContain("(property_id, locale, normalized_alias)");
  for (const [mappingIndex, targetId, targetType] of [
    ["aliases_room_type_mapping_unique", "room_type_id", "room_type"],
    ["aliases_service_code_mapping_unique", "service_code_id", "service_code"],
    ["aliases_topic_mapping_unique", "topic_id", "topic"],
  ]) {
    const definition = indexDefinition(mappingIndex);
    expect(definition).toContain("create unique index");
    expect(definition).toContain(`(property_id, locale, normalized_alias, ${targetId})`);
    expect(definition).toContain(`'${targetType}'`);
    expect(definition).toContain("where");
  }

  const constraints = await migrationClient`
    SELECT conname, conrelid::regclass::text AS table_name, pg_get_constraintdef(oid) AS definition
    FROM pg_constraint
    WHERE connamespace = 'public'::regnamespace
  ` as Array<{ conname: string; table_name: string; definition: string }>;
  const constraintDefinition = (name: string) => {
    const constraint = constraints.find((row) => row.conname === name);
    expect(constraint).toBeDefined();
    return constraint?.definition.replaceAll('"', "").toLowerCase() ?? "";
  };
  expect(constraintDefinition("service_rate_revisions_amount_range")).toContain("amount_vnd >= 0");
  expect(constraintDefinition("service_rate_revisions_amount_range")).toContain("amount_vnd <=");
  expect(constraintDefinition("service_rate_revisions_amount_range")).toContain("1000000000000");
  for (const constraintName of [
    "service_rate_revisions_effective_window_valid",
    "content_revisions_effective_window_valid",
    "payment_profiles_effective_window_valid",
  ]) {
    expect(constraintDefinition(constraintName)).toContain("effective_to > effective_from");
  }
  expect(constraintDefinition("room_types_code_not_blank")).toContain("btrim(code) <> ''");
  expect(constraintDefinition("service_codes_code_not_blank")).toContain("btrim(code) <> ''");
  expect(constraintDefinition("content_revisions_conditions_object")).toContain("jsonb_typeof(conditions) = 'object'");
  expect(constraintDefinition("content_revisions_label_not_blank")).toContain("btrim(label) <> ''");
  expect(constraintDefinition("templates_required_fields_strings")).toContain("brt_is_jsonb_string_array(required_fields)");
  expect(constraintDefinition("favorites_topic_count_bounded")).toContain("array_position(topic_keys, null::text) is null");
  expect(constraintDefinition("aliases_room_type_fk")).toContain("references room_types(property_id, id)");
  expect(constraintDefinition("aliases_service_code_fk")).toContain("references service_codes(property_id, id)");
  expect(constraintDefinition("aliases_topic_fk")).toContain("references knowledge_topics(property_id, id)");
  for (const target of ["room_type", "service_code", "topic"]) {
    expect(constraintDefinition("aliases_target_matches_type")).toContain(`'${target}'`);
  }
  expect(constraintDefinition("content_revisions_topic_fk")).toContain("references knowledge_topics(property_id, topic_key)");
  expect(constraintDefinition("service_rate_revisions_service_fk")).toContain("references service_codes(id)");

  const exclusionConstraints = constraints.filter((row) => row.definition.startsWith("EXCLUDE"));
  expect(exclusionConstraints.map((row) => row.table_name).sort()).toEqual([
    "content_revisions",
    "payment_profiles",
    "service_rate_revisions",
  ]);
  const exclusionDefinition = (tableName: string) =>
    exclusionConstraints.find((row) => row.table_name === tableName)?.definition
      .replaceAll('"', "")
      .toLowerCase() ?? "";
  expect(exclusionDefinition("content_revisions")).toContain("property_id with =");
  expect(exclusionDefinition("content_revisions")).toContain("topic_key with =");
  expect(exclusionDefinition("content_revisions")).toContain("daterange(effective_from, effective_to, '[)'::text) with &&");
  expect(exclusionDefinition("service_rate_revisions")).toContain("service_code_id with =");
  expect(exclusionDefinition("payment_profiles")).toContain("locale with =");

  const revisionTriggers = await migrationClient`
    SELECT tgname, tgrelid::regclass::text AS table_name
    FROM pg_trigger
    WHERE NOT tgisinternal
      AND tgname IN (
        'content_revisions_immutable_approved',
        'service_rate_revisions_immutable_approved',
        'templates_immutable_approved',
        'payment_profiles_immutable_approved'
      )
  ` as Array<{ tgname: string; table_name: string }>;
  expect(revisionTriggers).toHaveLength(4);
});

test("T02-06: schema stores no booking payload and the app role is not privileged", async () => {
  const relations = await migrationClient`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public'
  ` as Array<{ tablename: string }>;
  const relationNames = relations.map((row) => row.tablename).sort();
  expect(relationNames).toEqual([...businessTables].sort());
  expect(relationNames.some((name) => /booking|guest|generated_email/i.test(name))).toBe(false);

  const columns = await migrationClient`
    SELECT table_name, column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
  ` as Array<{ table_name: string; column_name: string }>;
  expect(columns.some((row) => /booking|guest|preview|generated_email|total_amount/i.test(row.column_name))).toBe(false);
  const auditColumns = columns
    .filter((row) => row.table_name === "audit_events")
    .map((row) => row.column_name)
    .sort();
  expect(auditColumns).toEqual([
    "action",
    "actor_id",
    "changed_fields",
    "entity_id",
    "entity_type",
    "id",
    "occurred_at",
    "outcome",
    "reason",
    "revision",
    "source",
  ]);

  const roleRows = await appClient`
    SELECT r.rolsuper AS is_superuser,
           has_schema_privilege(current_user, 'public', 'CREATE') AS can_create_in_public,
           has_database_privilege(current_user, current_database(), 'CREATE') AS can_create_schema
    FROM pg_roles AS r
    WHERE r.rolname = current_user
  ` as Array<{ is_superuser: boolean; can_create_in_public: boolean; can_create_schema: boolean }>;
  expect(roleRows).toHaveLength(1);
  expect(roleRows[0]?.is_superuser).toBe(false);
  expect(roleRows[0]?.can_create_in_public).toBe(false);
  expect(roleRows[0]?.can_create_schema).toBe(false);
  const paymentPermissions = await appClient`
    SELECT has_table_privilege(current_user, 'public.payment_profiles', 'SELECT') AS can_read,
           has_table_privilege(current_user, 'public.payment_profiles', 'INSERT') AS can_insert,
           has_table_privilege(current_user, 'public.payment_profiles', 'UPDATE') AS can_update,
           has_table_privilege(current_user, 'public.payment_profiles', 'DELETE') AS can_delete
  ` as Array<{ can_read: boolean; can_insert: boolean; can_update: boolean; can_delete: boolean }>;
  expect(paymentPermissions).toEqual([{ can_read: true, can_insert: true, can_update: true, can_delete: false }]);
  const applicationMutationPermissions = await appClient`
    SELECT has_table_privilege(current_user, 'public.user', 'SELECT') AS can_read_users,
           has_table_privilege(current_user, 'public.user', 'INSERT') AS can_insert_users,
           has_table_privilege(current_user, 'public.user', 'UPDATE') AS can_update_users,
           has_table_privilege(current_user, 'public.user', 'DELETE') AS can_delete_users,
           has_table_privilege(current_user, 'public.signatures', 'SELECT') AS can_read_signatures,
           has_table_privilege(current_user, 'public.signatures', 'INSERT') AS can_insert_signatures,
           has_table_privilege(current_user, 'public.signatures', 'UPDATE') AS can_update_signatures,
           has_table_privilege(current_user, 'public.signatures', 'DELETE') AS can_delete_signatures
  ` as Array<{
    can_read_users: boolean;
    can_insert_users: boolean;
    can_update_users: boolean;
    can_delete_users: boolean;
    can_read_signatures: boolean;
    can_insert_signatures: boolean;
    can_update_signatures: boolean;
    can_delete_signatures: boolean;
  }>;
  expect(applicationMutationPermissions).toEqual([{
    can_read_users: true,
    can_insert_users: true,
    can_update_users: true,
    can_delete_users: false,
    can_read_signatures: true,
    can_insert_signatures: true,
    can_update_signatures: true,
    can_delete_signatures: false,
  }]);
});

test("SPEC-13 runtime grant refresh revokes stale DELETE access to users and signatures", async () => {
  const appRoleName = decodeURIComponent(new URL(appUrl!).username);
  const quotedAppRole = `"${appRoleName.replaceAll('"', '""')}"`;
  await migrationClient.unsafe(
    `GRANT DELETE ON TABLE public."user", public.signatures TO ${quotedAppRole}`,
  );

  await grantApplicationDatabasePrivileges(migrationUrl!, appUrl!);

  const permissions = await appClient`
    SELECT has_table_privilege(current_user, 'public.user', 'DELETE') AS can_delete_users,
           has_table_privilege(current_user, 'public.signatures', 'DELETE') AS can_delete_signatures
  ` as Array<{ can_delete_users: boolean; can_delete_signatures: boolean }>;
  expect(permissions).toEqual([{ can_delete_users: false, can_delete_signatures: false }]);
});

test("T02-04: a failed Drizzle migration leaves no partial schema change", async () => {
  const token = crypto.randomUUID().replaceAll("-", "");
  const schemaName = `brt_migration_validation_${token}`;
  const tableName = `brt_migration_atomicity_${token}`;
  const migrationDirectory = await mkdtemp(join(tmpdir(), "brt-migration-validation-"));
  const tag = "0001_atomicity_check";

  try {
    await mkdir(join(migrationDirectory, "meta"));
    await writeFile(
      join(migrationDirectory, "meta", "_journal.json"),
      JSON.stringify({
        version: "7",
        dialect: "postgresql",
        entries: [{ idx: 0, version: "7", when: Date.now(), tag, breakpoints: true }],
      }),
    );
    await writeFile(
      join(migrationDirectory, `${tag}.sql`),
      `CREATE TABLE public."${tableName}" (id integer);\n--> statement-breakpoint\nSELECT brt_invalid_migration_statement;`,
    );

    await expect(
      migrate(drizzle({ client: migrationClient }), {
        migrationsFolder: migrationDirectory,
        migrationsSchema: schemaName,
      }),
    ).rejects.toThrow();

    const rows = await migrationClient`
      SELECT to_regclass(${`public.${tableName}`}) IS NULL AS rolled_back
    ` as Array<{ rolled_back: boolean }>;
    expect(rows[0]?.rolled_back).toBe(true);
  } finally {
    await migrationClient.unsafe(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
    await rm(migrationDirectory, { recursive: true, force: true });
  }
});
