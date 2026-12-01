import { afterAll, beforeAll, expect, test } from "bun:test";
import { SQL } from "bun";
import { copyFile, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";

const migrationUrl = Bun.env.BRT_TEST_DATABASE_URL;
const cleanupUrl = Bun.env.BRT_TEST_CLEANUP_DATABASE_URL;
const required = Bun.env.BRT_REQUIRE_SPEC07_MIGRATION_TEST_DB === "1";
const hasIsolatedPostgres = Boolean(migrationUrl && cleanupUrl);
let admin: SQL | undefined;
let connection: SQL | undefined;
let databaseName: string | undefined;
let oldMigrations: string | undefined;

function validateUrl(raw: string | undefined, name: string, isolatedDatabase = true): URL | undefined {
  if (!raw) {
    if (required) throw new Error(`${name} is required for the isolated SPEC-07 PostgreSQL migration test.`);
    return undefined;
  }
  const url = new URL(raw);
  const databaseName = decodeURIComponent(url.pathname.slice(1));
  if (!["postgres:", "postgresql:"].includes(url.protocol)
    || !["127.0.0.1", "localhost", "::1"].includes(url.hostname)
    || (isolatedDatabase ? !databaseName.endsWith("_test") : databaseName !== "postgres")) {
    throw new Error(`${name} must target loopback PostgreSQL and the expected isolated test database.`);
  }
  return url;
}

function databaseUrl(base: URL, name: string): string {
  const url = new URL(base);
  url.pathname = `/${name}`;
  return url.toString();
}

function postgresCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  if ("errno" in error && typeof error.errno === "string") return error.errno;
  if ("code" in error && typeof error.code === "string") return error.code;
  return undefined;
}

beforeAll(async () => {
  const base = validateUrl(migrationUrl, "BRT_TEST_DATABASE_URL");
  const cleanup = validateUrl(cleanupUrl, "BRT_TEST_CLEANUP_DATABASE_URL", false);
  if (!base || !cleanup) return;
  if (decodeURIComponent(cleanup.username) !== "postgres" || cleanup.pathname !== "/postgres") {
    throw new Error("SPEC-07 migration test cleanup requires the disposable loopback PostgreSQL container administrator.");
  }
  databaseName = `brt_spec07_migration_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}_test`;
  admin = new SQL(databaseUrl(base, "postgres"));
  await admin.unsafe(`CREATE DATABASE "${databaseName}" OWNER "${decodeURIComponent(base.username)}"`);
  connection = new SQL(databaseUrl(base, databaseName));

  oldMigrations = await mkdtemp(join(tmpdir(), "brt-spec07-old-schema-"));
  await mkdir(join(oldMigrations, "meta"));
  const source = resolve(import.meta.dir, "../migrations");
  for (const file of [
    "0001_schema.sql",
    "0002_spec03_identity.sql",
    "0003_spec04_knowledge_base.sql",
    "0004_spec05_catalog.sql",
    "0005_spec06_templates.sql",
  ]) {
    await copyFile(join(source, file), join(oldMigrations, file));
  }
  const journal = JSON.parse(await readFile(join(source, "meta/_journal.json"), "utf8")) as {
    version: string;
    dialect: string;
    entries: Array<Record<string, unknown>>;
  };
  await Bun.write(join(oldMigrations, "meta/_journal.json"), JSON.stringify({ ...journal, entries: journal.entries.slice(0, 5) }));
  await migrate(drizzle({ client: connection }), { migrationsFolder: oldMigrations });

  const ownerId = `spec07-migration-${crypto.randomUUID()}`;
  const propertyId = crypto.randomUUID();
  const topicIds = [crypto.randomUUID(), crypto.randomUUID()];
  await connection`
    INSERT INTO "user" (id, name, email, role, "emailVerified")
    VALUES (${ownerId}, 'Synthetic migration owner', ${`${ownerId}@example.invalid`}, 'user', true)
  `;
  await connection`
    INSERT INTO properties (id, code, name)
    VALUES (${propertyId}::uuid, ${`TEST-${crypto.randomUUID()}`}, 'Synthetic preserved property')
  `;
  await connection`
    INSERT INTO knowledge_topics (id, property_id, topic_key)
    VALUES
      (${topicIds[0]}::uuid, ${propertyId}::uuid, 'FIRST_TOPIC'),
      (${topicIds[1]}::uuid, ${propertyId}::uuid, 'SECOND_TOPIC')
  `;
  await connection`
    INSERT INTO templates (kind, locale, revision, status, subject_template, body_template, required_fields)
    VALUES ('EMAIL', 'en', 1, 'DRAFT', 'Synthetic subject', 'Synthetic body', '[]'::jsonb)
  `;

  const appState = await connection`
    SELECT
      (SELECT count(*)::int FROM properties) AS properties,
      (SELECT count(*)::int FROM knowledge_topics) AS topics,
      (SELECT count(*)::int FROM templates) AS templates
  ` as Array<{ properties: number; topics: number; templates: number }>;
  expect(appState[0]).toEqual({ properties: 1, topics: 2, templates: 1 });
  (globalThis as { __spec07MigrationFixture?: unknown }).__spec07MigrationFixture = { ownerId, propertyId, topicIds };
});

afterAll(async () => {
  await connection?.close();
  if (admin && databaseName) await admin.unsafe(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
  await admin?.close();
  if (oldMigrations) await rm(oldMigrations, { recursive: true, force: true });
  delete (globalThis as { __spec07MigrationFixture?: unknown }).__spec07MigrationFixture;
});

test.skipIf(!hasIsolatedPostgres)("SPEC-07 migration creates empty favorite tables and preserves prior business rows", async () => {
  if (!migrationUrl || !databaseName || !connection) throw new Error("SPEC-07 isolated migration test was not initialized.");
  await migrate(drizzle({ client: connection }), { migrationsFolder: resolve(import.meta.dir, "../migrations") });

  const fixture = (globalThis as { __spec07MigrationFixture?: { ownerId: string; propertyId: string; topicIds: string[] } }).__spec07MigrationFixture;
  if (!fixture) throw new Error("SPEC-07 migration fixtures were not initialized.");
  const tables = await connection`
    SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name IN ('email_favorites', 'email_favorite_topics')
    ORDER BY table_name
  ` as Array<{ table_name: string }>;
  expect(tables).toEqual([{ table_name: "email_favorite_topics" }, { table_name: "email_favorites" }]);

  const beforeFixtures = await connection`
    SELECT
      (SELECT count(*)::int FROM email_favorites) AS favorites,
      (SELECT count(*)::int FROM email_favorite_topics) AS favorite_topics,
      (SELECT count(*)::int FROM properties) AS properties,
      (SELECT count(*)::int FROM knowledge_topics) AS topics,
      (SELECT count(*)::int FROM templates) AS templates
  ` as Array<{ favorites: number; favorite_topics: number; properties: number; topics: number; templates: number }>;
  expect(beforeFixtures[0]).toEqual({ favorites: 0, favorite_topics: 0, properties: 1, topics: 2, templates: 1 });

  const favoriteId = crypto.randomUUID();
  const secondFavoriteId = crypto.randomUUID();
  const otherPropertyId = crypto.randomUUID();
  const otherTopicId = crypto.randomUUID();
  await connection`
    INSERT INTO properties (id, code, name)
    VALUES (${otherPropertyId}::uuid, ${`TEST-OTHER-${crypto.randomUUID()}`}, 'Synthetic other property')
  `;
  await connection`
    INSERT INTO knowledge_topics (id, property_id, topic_key)
    VALUES (${otherTopicId}::uuid, ${otherPropertyId}::uuid, 'OTHER_PROPERTY_TOPIC')
  `;
  await connection`
    INSERT INTO email_favorites (id, owner_id, property_id, locale, label)
    VALUES (${favoriteId}::uuid, ${fixture.ownerId}, ${fixture.propertyId}::uuid, 'en', 'Synthetic topic selection')
  `;
  await connection`
    INSERT INTO email_favorite_topics (favorite_id, property_id, topic_id, position)
    VALUES
      (${favoriteId}::uuid, ${fixture.propertyId}::uuid, ${fixture.topicIds[0]}::uuid, 0),
      (${favoriteId}::uuid, ${fixture.propertyId}::uuid, ${fixture.topicIds[1]}::uuid, 1)
  `;
  const ordered = await connection`
    SELECT topic.topic_key FROM email_favorite_topics AS favorite_topic
    INNER JOIN knowledge_topics AS topic
      ON topic.property_id = favorite_topic.property_id AND topic.id = favorite_topic.topic_id
    WHERE favorite_topic.favorite_id = ${favoriteId}::uuid
    ORDER BY favorite_topic.position
  ` as Array<{ topic_key: string }>;
  expect(ordered).toEqual([{ topic_key: "FIRST_TOPIC" }, { topic_key: "SECOND_TOPIC" }]);

  const reserved = await connection.reserve();
  await reserved.unsafe("BEGIN");
  await reserved.unsafe("SAVEPOINT spec07_wrong_property_topic");
  let propertyViolation: string | undefined;
  try {
    await reserved.unsafe(`INSERT INTO email_favorite_topics (favorite_id, property_id, topic_id, position)
      VALUES ('${favoriteId}'::uuid, '${otherPropertyId}'::uuid, '${otherTopicId}'::uuid, 2)`);
  } catch (error) {
    propertyViolation = postgresCode(error);
  }
  await reserved.unsafe("ROLLBACK TO SAVEPOINT spec07_wrong_property_topic");
  await reserved.unsafe("RELEASE SAVEPOINT spec07_wrong_property_topic");
  await reserved.unsafe("SAVEPOINT spec07_duplicate_position");
  let positionViolation: string | undefined;
  try {
    await reserved.unsafe(`INSERT INTO email_favorite_topics (favorite_id, property_id, topic_id, position)
      VALUES ('${favoriteId}'::uuid, '${fixture.propertyId}'::uuid, '${crypto.randomUUID()}'::uuid, 0)`);
  } catch (error) {
    positionViolation = postgresCode(error);
  }
  await reserved.unsafe("ROLLBACK TO SAVEPOINT spec07_duplicate_position");
  await reserved.unsafe("RELEASE SAVEPOINT spec07_duplicate_position");
  await reserved.unsafe("COMMIT");
  await reserved.release();
  expect(propertyViolation).toBe("23503");
  expect(positionViolation).toBe("23505");

  await connection`
    INSERT INTO email_favorites (id, owner_id, property_id, locale, label)
    VALUES (${secondFavoriteId}::uuid, ${fixture.ownerId}, ${fixture.propertyId}::uuid, 'vi', 'Synthetic second favorite')
  `;
  await connection`DELETE FROM email_favorites WHERE id = ${favoriteId}::uuid`;
  const removedTopics = await connection`
    SELECT count(*)::int AS count FROM email_favorite_topics WHERE favorite_id = ${favoriteId}::uuid
  ` as Array<{ count: number }>;
  expect(Number(removedTopics[0]?.count)).toBe(0);

  await connection`DELETE FROM "user" WHERE id = ${fixture.ownerId}`;
  const removedFavorites = await connection`
    SELECT count(*)::int AS count FROM email_favorites WHERE owner_id = ${fixture.ownerId}
  ` as Array<{ count: number }>;
  expect(Number(removedFavorites[0]?.count)).toBe(0);

  const migrationCount = await connection`SELECT count(*)::int AS count FROM drizzle.__drizzle_migrations` as Array<{ count: number }>;
  expect(Number(migrationCount[0]?.count)).toBe(6);
});
