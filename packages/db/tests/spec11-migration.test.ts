import { afterAll, beforeAll, expect, test } from "bun:test";
import { SQL } from "bun";
import { copyFile, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";
import { migrateDatabase } from "../src/migrate";

const migrationUrl = Bun.env.BRT_TEST_DATABASE_URL;
const appUrl = Bun.env.BRT_TEST_APP_DATABASE_URL;
const cleanupUrl = Bun.env.BRT_TEST_CLEANUP_DATABASE_URL;
const isolated = Boolean(migrationUrl && appUrl && cleanupUrl);
let migrationClient: SQL | undefined;
let adminClient: SQL | undefined;
let databaseName: string | undefined;
let oldMigrations: string | undefined;
let preservedPropertyId: string | undefined;

function urlFor(raw: string, database: string): string {
  const url = new URL(raw);
  url.pathname = `/${database}`;
  return url.toString();
}

function roleIdentifier(raw: string): string {
  const role = decodeURIComponent(new URL(raw).username);
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(role)) throw new Error("TEST-11 role name is invalid.");
  return `"${role}"`;
}

beforeAll(async () => {
  if (!migrationUrl || !appUrl || !cleanupUrl) return;
  const migration = new URL(migrationUrl);
  const app = new URL(appUrl);
  const cleanup = new URL(cleanupUrl);
  if (![migration, app, cleanup].every((url) => ["127.0.0.1", "localhost", "::1"].includes(url.hostname))) {
    throw new Error("TEST-11 migration test requires loopback PostgreSQL only.");
  }
  if (migration.hostname !== app.hostname || migration.port !== app.port || migration.username === app.username) {
    throw new Error("TEST-11 migration test requires separate migration and app roles on one PostgreSQL instance.");
  }
  if (decodeURIComponent(cleanup.pathname.slice(1)) !== "postgres") {
    throw new Error("TEST-11 migration cleanup role must target the disposable postgres database.");
  }

  adminClient = new SQL(cleanupUrl);
  databaseName = `brt_spec11_migration_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}_test`;
  await adminClient.unsafe(`CREATE DATABASE "${databaseName}" OWNER ${roleIdentifier(migrationUrl)}`);
  await adminClient.unsafe(`GRANT CONNECT ON DATABASE "${databaseName}" TO ${roleIdentifier(appUrl)}`);
  migrationClient = new SQL(urlFor(migrationUrl, databaseName));

  oldMigrations = await mkdtemp(join(tmpdir(), "brt-spec11-old-schema-"));
  await mkdir(join(oldMigrations, "meta"));
  const source = resolve(import.meta.dir, "../migrations");
  const priorFiles = [
    "0001_schema.sql",
    "0002_spec03_identity.sql",
    "0003_spec04_knowledge_base.sql",
    "0004_spec05_catalog.sql",
    "0005_spec06_templates.sql",
    "0006_spec07_email_favorites.sql",
  ];
  for (const file of priorFiles) await copyFile(join(source, file), join(oldMigrations, file));
  const journal = JSON.parse(await readFile(join(source, "meta/_journal.json"), "utf8")) as {
    version: string;
    dialect: string;
    entries: Array<Record<string, unknown>>;
  };
  await Bun.write(join(oldMigrations, "meta/_journal.json"), JSON.stringify({ ...journal, entries: journal.entries.slice(0, 6) }));
  await migrate(drizzle({ client: migrationClient }), { migrationsFolder: oldMigrations });

  preservedPropertyId = crypto.randomUUID();
  await migrationClient`
    INSERT INTO properties (id, code, name)
    VALUES (${preservedPropertyId}::uuid, 'SPEC11-UPGRADE-SYNTHETIC', 'Synthetic preserved property')
  `;
  await migrateDatabase(urlFor(migrationUrl, databaseName));
});

afterAll(async () => {
  await migrationClient?.close();
  if (adminClient && databaseName) await adminClient.unsafe(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
  await adminClient?.close();
  if (oldMigrations) await rm(oldMigrations, { recursive: true, force: true });
});

test.skipIf(!isolated)("T11 migration adds an empty import ledger and preserves existing records", async () => {
  if (!migrationClient || !preservedPropertyId) throw new Error("TEST-11 migration database was not initialized.");
  const relations = await migrationClient`
    SELECT to_regclass('public.settings_import_batches') IS NOT NULL AS table_exists,
      (SELECT count(*)::int FROM settings_import_batches) AS import_batches,
      (SELECT count(*)::int FROM properties WHERE id = ${preservedPropertyId}::uuid) AS preserved_properties,
      (SELECT count(*)::int FROM drizzle.__drizzle_migrations) AS migrations
  ` as Array<{ table_exists: boolean; import_batches: number; preserved_properties: number; migrations: number }>;
  expect(relations).toEqual([{ table_exists: true, import_batches: 0, preserved_properties: 1, migrations: 7 }]);
  const columns = await migrationClient`
    SELECT column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'settings_import_batches' ORDER BY ordinal_position
  ` as Array<{ column_name: string }>;
  expect(columns.map(({ column_name }) => column_name)).toEqual(["id", "fingerprint", "actor_id", "counts", "created_at"]);
});
