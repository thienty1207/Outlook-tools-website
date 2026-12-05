import { afterAll, beforeAll, expect, test } from "bun:test";
import { SQL } from "bun";
import { copyFile, mkdtemp, readFile, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";

const migrationUrl = Bun.env.BRT_TEST_DATABASE_URL;
const appUrl = Bun.env.BRT_TEST_APP_DATABASE_URL;
let adminConnection: SQL | undefined;
let migrationConnection: SQL | undefined;
let databaseName: string | undefined;
let migrationDirectory: string | undefined;

function testUrl(raw: string | undefined, variableName: string): URL {
  if (!raw) throw new Error(`${variableName} is required for the SPEC-04 isolated schema test.`);
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${variableName} must be a loopback PostgreSQL _test URL.`);
  }
  if (
    !["postgres:", "postgresql:"].includes(url.protocol)
    || !["127.0.0.1", "localhost", "::1"].includes(url.hostname)
    || !decodeURIComponent(url.pathname.slice(1)).endsWith("_test")
    || !/^[a-zA-Z0-9_]+$/.test(decodeURIComponent(url.username))
  ) {
    throw new Error(`${variableName} must be a loopback PostgreSQL _test URL.`);
  }
  return url;
}

function databaseUrl(base: URL, name: string): string {
  const url = new URL(base);
  url.pathname = `/${name}`;
  return url.toString();
}

beforeAll(async () => {
  const migrator = testUrl(migrationUrl, "BRT_TEST_DATABASE_URL");
  const app = testUrl(appUrl, "BRT_TEST_APP_DATABASE_URL");
  if (migrator.host !== app.host || migrator.username === app.username) {
    throw new Error("SPEC-04 migration test needs separate roles on one isolated PostgreSQL instance.");
  }
  const migratorName = decodeURIComponent(migrator.username);
  const appName = decodeURIComponent(app.username);
  databaseName = `brt_spec04_upgrade_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}_test`;
  adminConnection = new SQL(databaseUrl(migrator, "postgres"));
  await adminConnection.unsafe(`CREATE DATABASE "${databaseName}" OWNER "${migratorName}"`);
  await adminConnection.unsafe(`GRANT CONNECT ON DATABASE "${databaseName}" TO "${appName}"`);
  migrationConnection = new SQL(databaseUrl(migrator, databaseName));

  migrationDirectory = await mkdtemp(join(tmpdir(), "brt-spec04-old-schema-"));
  await mkdir(join(migrationDirectory, "meta"));
  const sourceDirectory = resolve(import.meta.dir, "../migrations");
  await copyFile(join(sourceDirectory, "0001_schema.sql"), join(migrationDirectory, "0001_schema.sql"));
  await copyFile(join(sourceDirectory, "0002_spec03_identity.sql"), join(migrationDirectory, "0002_spec03_identity.sql"));
  const sourceJournal = JSON.parse(await readFile(join(sourceDirectory, "meta/_journal.json"), "utf8")) as {
    version: string;
    dialect: string;
    entries: Array<Record<string, unknown>>;
  };
  await Bun.write(join(migrationDirectory, "meta/_journal.json"), JSON.stringify({
    ...sourceJournal,
    entries: sourceJournal.entries.slice(0, 2),
  }));
  await migrate(drizzle({ client: migrationConnection }), { migrationsFolder: migrationDirectory });

  const propertyId = crypto.randomUUID();
  const revisionId = crypto.randomUUID();
  const approvedRevisionId = crypto.randomUUID();
  const actorId = `spec04-upgrade-${crypto.randomUUID()}`;
  await migrationConnection`
    INSERT INTO "user" (id, name, email, role, "emailVerified")
    VALUES (${actorId}, 'Synthetic migration actor', ${`${actorId}@example.invalid`}, 'admin', true)
  `;
  await migrationConnection`
    INSERT INTO properties (id, code, name) VALUES (${propertyId}::uuid, 'SYNTHETIC-UPGRADE', 'Synthetic upgrade property')
  `;
  await migrationConnection`
    INSERT INTO knowledge_topics (property_id, topic_key) VALUES (${propertyId}::uuid, 'upgrade_policy')
  `;
  await migrationConnection`
    INSERT INTO content_revisions (id, property_id, topic_key, locale, label, content_type, body, conditions, effective_from, status, revision)
    VALUES (${revisionId}::uuid, ${propertyId}::uuid, 'upgrade_policy', 'vi', 'Synthetic preserved policy', 'POLICY', 'Synthetic preserved body', '{}'::jsonb, '2026-01-01', 'DRAFT', 1)
  `;
  await migrationConnection`
    INSERT INTO content_revisions (id, property_id, topic_key, locale, label, content_type, body, conditions, effective_from, status, revision, approved_by, approved_at)
    VALUES (${approvedRevisionId}::uuid, ${propertyId}::uuid, 'upgrade_policy', 'vi', 'Synthetic approved migration policy', 'POLICY', 'Synthetic approved migration body', '{}'::jsonb, '2026-01-01', 'APPROVED', 2, ${actorId}, now())
  `;
  await migrationConnection`
    INSERT INTO aliases (property_id, locale, target_type, topic_id, normalized_alias)
    SELECT ${propertyId}::uuid, 'en', 'TOPIC', id, 'legacy approved migration alias'
    FROM knowledge_topics WHERE property_id = ${propertyId}::uuid AND topic_key = 'upgrade_policy'
  `;
  await migrationConnection`
    INSERT INTO audit_events (actor_id, action, entity_type, entity_id, revision, outcome, source, changed_fields)
    VALUES (${actorId}, 'SPEC02_UPGRADE_SENTINEL', 'CONTENT_REVISION', ${revisionId}, 1, 'SUCCESS', 'ADMIN_UI', ARRAY['body']::text[])
  `;
  await Bun.write(join(migrationDirectory, "fixture-ids.json"), JSON.stringify({ propertyId, revisionId, approvedRevisionId, actorId }));
});

afterAll(async () => {
  await migrationConnection?.close();
  if (adminConnection && databaseName) await adminConnection.unsafe(`DROP DATABASE IF EXISTS "${databaseName}"`);
  await adminConnection?.close();
  if (migrationDirectory) await rm(migrationDirectory, { recursive: true, force: true });
});

test("T04 migration preserves existing schema-02 topic/revision/audit rows while adding reason metadata", async () => {
  if (!migrationUrl || !appUrl || !databaseName || !migrationDirectory || !migrationConnection) {
    throw new Error("SPEC-04 migration fixture database was not initialized.");
  }
  const { propertyId, revisionId, approvedRevisionId, actorId } = JSON.parse(
    await readFile(join(migrationDirectory, "fixture-ids.json"), "utf8"),
  ) as { propertyId: string; revisionId: string; approvedRevisionId: string; actorId: string };
  const child = Bun.spawn(["bun", "run", "db:migrate"], {
    cwd: process.cwd(),
    env: {
      PATH: Bun.env.PATH ?? "",
      DATABASE_URL: databaseUrl(testUrl(appUrl, "BRT_TEST_APP_DATABASE_URL"), databaseName),
      MIGRATION_DATABASE_URL: databaseUrl(testUrl(migrationUrl, "BRT_TEST_DATABASE_URL"), databaseName),
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (exitCode !== 0) {
    let output = `${stdout}\n${stderr}`;
    for (const url of [migrationUrl, appUrl]) output = output.replaceAll(url!, "[database URL redacted]");
    throw new Error(`SPEC-04 migration failed (${exitCode}): ${output}`);
  }

  const preserved = await migrationConnection`
    SELECT p.code, t.topic_key, r.id::text AS revision_id, r.body, r.status, a.actor_id,
           a.action, a.reason
    FROM properties AS p
    JOIN knowledge_topics AS t ON t.property_id = p.id
    JOIN content_revisions AS r ON r.property_id = t.property_id AND r.topic_key = t.topic_key
    JOIN audit_events AS a ON a.entity_id = r.id::text
    WHERE p.id = ${propertyId}::uuid AND r.id = ${revisionId}::uuid AND a.actor_id = ${actorId}
  ` as Array<{ code: string; topic_key: string; revision_id: string; body: string; status: string; actor_id: string; action: string; reason: string | null }>;
  const columns = await migrationConnection`
    SELECT column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'audit_events' AND column_name = 'reason'
  ` as Array<{ column_name: string }>;
  const migratedAliases = await migrationConnection`
    SELECT locale, normalized_aliases
    FROM content_revision_aliases
    WHERE content_revision_id = ${approvedRevisionId}::uuid
  ` as Array<{ locale: string; normalized_aliases: string[] }>;
  const migrationCount = await migrationConnection`SELECT count(*)::int AS count FROM drizzle.__drizzle_migrations` as Array<{ count: number }>;

  expect(preserved).toEqual([{
    code: "SYNTHETIC-UPGRADE",
    topic_key: "upgrade_policy",
    revision_id: revisionId,
    body: "Synthetic preserved body",
    status: "DRAFT",
    actor_id: actorId,
    action: "SPEC02_UPGRADE_SENTINEL",
    reason: null,
  }]);
  expect(columns).toEqual([{ column_name: "reason" }]);
  expect(migratedAliases).toEqual([{ locale: "en", normalized_aliases: ["legacy approved migration alias"] }]);
  expect(Number(migrationCount[0]?.count)).toBe(7);
});
