import { afterAll, beforeAll, expect, test } from "bun:test";
import { SQL } from "bun";
import { readFile, rm, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";

const migrationUrl = Bun.env.BRT_TEST_DATABASE_URL;
const appUrl = Bun.env.BRT_TEST_APP_DATABASE_URL;
let adminConnection: SQL | undefined;
let migrationConnection: SQL | undefined;
let appConnection: SQL | undefined;
let databaseName: string | undefined;
let migrationDirectory: string | undefined;

function isolatedUrl(raw: string | undefined, key: string): URL {
  if (!raw) throw new Error(`${key} is required for the isolated PostgreSQL upgrade test.`);
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${key} must be a loopback PostgreSQL _test URL.`);
  }
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !["127.0.0.1", "localhost", "::1"].includes(url.hostname) ||
    !decodeURIComponent(url.pathname.slice(1)).endsWith("_test")
  ) {
    throw new Error(`${key} must be a loopback PostgreSQL _test URL.`);
  }
  return url;
}

function dbUrl(base: URL, name: string): string {
  const url = new URL(base);
  url.pathname = `/${name}`;
  return url.toString();
}

beforeAll(async () => {
  const migrator = isolatedUrl(migrationUrl, "BRT_TEST_DATABASE_URL");
  const app = isolatedUrl(appUrl, "BRT_TEST_APP_DATABASE_URL");
  if (
    migrator.hostname !== app.hostname ||
    migrator.port !== app.port ||
    migrator.username === app.username
  ) {
    throw new Error("Upgrade tests need separate migration/app roles on one isolated PostgreSQL instance.");
  }

  databaseName = `brt_upgrade_${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}_test`;
  adminConnection = new SQL(dbUrl(migrator, "postgres"));
  await adminConnection.unsafe(`CREATE DATABASE "${databaseName}" OWNER "${migrator.username}"`);
  await adminConnection.unsafe(`GRANT CONNECT ON DATABASE "${databaseName}" TO "${app.username}"`);
  migrationConnection = new SQL(dbUrl(migrator, databaseName));
  appConnection = new SQL(dbUrl(app, databaseName));

  migrationDirectory = await mkdtemp(join(tmpdir(), "brt-spec03-old-schema-"));
  await mkdir(join(migrationDirectory, "meta"));
  const oldMigration = await readFile(resolve(import.meta.dir, "../migrations/0001_schema.sql"), "utf8");
  await writeFile(join(migrationDirectory, "0001_schema.sql"), oldMigration);
  await writeFile(
    join(migrationDirectory, "meta", "_journal.json"),
    JSON.stringify({
      version: "7",
      dialect: "postgresql",
      entries: [{ idx: 0, version: "7", when: 1796038156000, tag: "0001_schema", breakpoints: true }],
    }),
  );
  await migrate(drizzle({ client: migrationConnection }), { migrationsFolder: migrationDirectory });
  await migrationConnection`
    INSERT INTO properties (id, code, name, active)
    VALUES ('b4a513b0-ea77-4d53-bf48-78b894f2a452', 'SYNTHETIC-UPGRADE', 'Synthetic upgrade property', true)
  `;
});

afterAll(async () => {
  await Promise.allSettled([
    migrationConnection?.close(),
    appConnection?.close(),
  ]);
  if (adminConnection && databaseName) {
    await adminConnection.unsafe(`DROP DATABASE IF EXISTS "${databaseName}"`);
  }
  await adminConnection?.close();
  if (migrationDirectory) await rm(migrationDirectory, { recursive: true, force: true });
});

test("T02-07: the first SPEC-03 schema upgrade preserves existing business rows", async () => {
  const environment = {
    PATH: Bun.env.PATH ?? "",
    DATABASE_URL: dbUrl(isolatedUrl(appUrl, "BRT_TEST_APP_DATABASE_URL"), databaseName!),
    MIGRATION_DATABASE_URL: dbUrl(isolatedUrl(migrationUrl, "BRT_TEST_DATABASE_URL"), databaseName!),
  };
  const child = Bun.spawn(["bun", "run", "db:migrate"], {
    cwd: process.cwd(),
    env: environment,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (exitCode !== 0) throw new Error(`SPEC-03 migration failed: ${stdout}\n${stderr}`);

  const property = await migrationConnection!`
    SELECT id::text AS id, code, name, active FROM properties WHERE code = 'SYNTHETIC-UPGRADE'
  `;
  const schema = await migrationConnection!`
    SELECT column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'user' AND column_name = 'disabled'
  `;
  const limitTable = await migrationConnection!`
    SELECT to_regclass('public.auth_login_limits')::text AS name
  ` as Array<{ name: string | null }>;
  const history = await migrationConnection!`SELECT count(*)::int AS count FROM drizzle.__drizzle_migrations`;

  expect(property).toEqual([{
    id: "b4a513b0-ea77-4d53-bf48-78b894f2a452",
    code: "SYNTHETIC-UPGRADE",
    name: "Synthetic upgrade property",
    active: true,
  }]);
  expect(schema).toEqual([{ column_name: "disabled" }]);
  expect(limitTable).toEqual([{ name: "auth_login_limits" }]);
  expect(Number((history[0] as { count: number }).count)).toBe(2);
});
