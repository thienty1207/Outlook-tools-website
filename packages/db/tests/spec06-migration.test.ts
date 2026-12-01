import { afterAll, beforeAll, expect, test } from "bun:test";
import { SQL } from "bun";
import { copyFile, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";

const migrationUrl = Bun.env.BRT_TEST_DATABASE_URL;
const cleanupUrl = Bun.env.BRT_TEST_CLEANUP_DATABASE_URL;
const required = Bun.env.BRT_REQUIRE_SPEC06_MIGRATION_TEST_DB === "1";
let admin: SQL | undefined;
let connection: SQL | undefined;
let databaseName: string | undefined;
let oldMigrations: string | undefined;
const hasIsolatedPostgres = Boolean(migrationUrl && cleanupUrl);

function validateUrl(raw: string | undefined, name: string, isolatedDatabase = true): URL | undefined {
  if (!raw) {
    if (required) throw new Error(`${name} is required for the isolated SPEC-06 PostgreSQL migration test.`);
    return undefined;
  }
  const url = new URL(raw);
  const databaseName = decodeURIComponent(url.pathname.slice(1));
  if (!['postgres:', 'postgresql:'].includes(url.protocol)
    || !['127.0.0.1', 'localhost', '::1'].includes(url.hostname)
    || (isolatedDatabase ? !databaseName.endsWith('_test') : databaseName !== 'postgres')) {
    throw new Error(`${name} must target loopback PostgreSQL and the expected isolated test database.`);
  }
  return url;
}

function databaseUrl(base: URL, name: string): string {
  const url = new URL(base);
  url.pathname = `/${name}`;
  return url.toString();
}

beforeAll(async () => {
  const base = validateUrl(migrationUrl, 'BRT_TEST_DATABASE_URL');
  const cleanup = validateUrl(cleanupUrl, 'BRT_TEST_CLEANUP_DATABASE_URL', false);
  if (!base || !cleanup) return;
  if (decodeURIComponent(cleanup.username) !== 'postgres' || cleanup.pathname !== '/postgres') {
    throw new Error('SPEC-06 migration test cleanup requires the disposable loopback PostgreSQL container administrator.');
  }
  databaseName = `brt_spec06_migration_${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}_test`;
  admin = new SQL(databaseUrl(base, 'postgres'));
  await admin.unsafe(`CREATE DATABASE "${databaseName}" OWNER "${decodeURIComponent(base.username)}"`);
  connection = new SQL(databaseUrl(base, databaseName));

  oldMigrations = await mkdtemp(join(tmpdir(), 'brt-spec06-old-schema-'));
  await mkdir(join(oldMigrations, 'meta'));
  const source = resolve(import.meta.dir, '../migrations');
  for (const file of ['0001_schema.sql', '0002_spec03_identity.sql', '0003_spec04_knowledge_base.sql', '0004_spec05_catalog.sql']) {
    await copyFile(join(source, file), join(oldMigrations, file));
  }
  const journal = JSON.parse(await readFile(join(source, 'meta/_journal.json'), 'utf8')) as {
    version: string;
    dialect: string;
    entries: Array<Record<string, unknown>>;
  };
  await Bun.write(join(oldMigrations, 'meta/_journal.json'), JSON.stringify({ ...journal, entries: journal.entries.slice(0, 4) }));
  await migrate(drizzle({ client: connection }), { migrationsFolder: oldMigrations });
  await connection`
    INSERT INTO templates (kind, locale, revision, status, subject_template, body_template, required_fields)
    VALUES ('CFM', 'en', 1, 'DRAFT', 'Legacy subject', 'Legacy body', '[]'::jsonb)
  `;
});

afterAll(async () => {
  await connection?.close();
  if (admin && databaseName) await admin.unsafe(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
  await admin?.close();
  if (oldMigrations) await rm(oldMigrations, { recursive: true, force: true });
});

test.skipIf(!hasIsolatedPostgres)('T06-01: migration preserves legacy templates and partitions new revisions by CFM variant', async () => {
  if (!migrationUrl || !databaseName || !connection) throw new Error('SPEC-06 isolated migration test was not initialized.');
  const latest = resolve(import.meta.dir, '../migrations');
  await migrate(drizzle({ client: connection }), { migrationsFolder: latest });

  const columns = await connection`
    SELECT column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'templates' AND column_name = 'variant'
  ` as Array<{ column_name: string }>;
  const legacy = await connection`SELECT kind, locale, revision, variant, status FROM templates` as Array<Record<string, unknown>>;
  expect(columns).toEqual([{ column_name: 'variant' }]);
  expect(legacy).toEqual([{ kind: 'CFM', locale: 'en', revision: 1, variant: null, status: 'DRAFT' }]);

  await connection`
    INSERT INTO templates (kind, locale, variant, revision, status, subject_template, body_template, required_fields)
    VALUES
      ('CFM', 'en', 'RESORT', 1, 'DRAFT', 'Resort', 'Resort body', '[]'::jsonb),
      ('CFM', 'en', 'VILLA', 1, 'DRAFT', 'Villa', 'Villa body', '[]'::jsonb)
  `;
  const variants = await connection`SELECT variant FROM templates WHERE revision = 1 ORDER BY variant NULLS FIRST` as Array<{ variant: string | null }>;
  expect(variants).toEqual([{ variant: null }, { variant: 'RESORT' }, { variant: 'VILLA' }]);

  const duplicate = await connection.reserve();
  await duplicate.unsafe('BEGIN');
  await duplicate.unsafe('SAVEPOINT spec06_duplicate_variant');
  let duplicateCode: string | undefined;
  try {
    await duplicate.unsafe(`INSERT INTO templates (kind, locale, variant, revision, status, subject_template, body_template, required_fields)
      VALUES ('CFM', 'en', 'RESORT', 1, 'DRAFT', 'Duplicate', 'Duplicate body', '[]'::jsonb)`);
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'errno' in error) duplicateCode = String(error.errno);
    else if (typeof error === 'object' && error !== null && 'code' in error) duplicateCode = String(error.code);
  }
  await duplicate.unsafe('ROLLBACK TO SAVEPOINT spec06_duplicate_variant');
  await duplicate.unsafe('RELEASE SAVEPOINT spec06_duplicate_variant');
  await duplicate.unsafe('COMMIT');
  await duplicate.release();
  expect(duplicateCode).toBe('23505');

  const migrationCount = await connection`SELECT count(*)::int AS count FROM drizzle.__drizzle_migrations` as Array<{ count: number }>;
  expect(Number(migrationCount[0]?.count)).toBe(6);
});
