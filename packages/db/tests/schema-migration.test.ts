import { afterAll, beforeAll, expect, test } from "bun:test";
import { SQL } from "bun";
import { writeFile, rm, mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";
import { migrationLockName } from "../src/migrate";

const migrationUrl = Bun.env.BRT_TEST_DATABASE_URL;
const appUrl = Bun.env.BRT_TEST_APP_DATABASE_URL;
const businessTables = [
  "properties",
  "room_types",
  "service_codes",
  "knowledge_topics",
  "aliases",
  "content_revisions",
  "service_rate_revisions",
  "templates",
  "payment_profiles",
  "signatures",
  "favorites",
  "audit_events",
  "user",
  "session",
  "account",
  "verification",
];

let migrationClient: SQL;
let appClient: SQL;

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
});

afterAll(async () => {
  await Promise.all([migrationClient?.close(), appClient?.close()]);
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
  expect(Number(history[0]?.count)).toBe(1);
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
           has_table_privilege(current_user, 'public.payment_profiles', 'UPDATE') AS can_update
  ` as Array<{ can_read: boolean; can_insert: boolean; can_update: boolean }>;
  expect(paymentPermissions).toEqual([{ can_read: false, can_insert: false, can_update: false }]);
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
