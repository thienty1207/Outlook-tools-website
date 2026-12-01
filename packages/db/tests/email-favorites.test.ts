import { afterAll, beforeAll, expect, test } from "bun:test";
import { SQL } from "bun";
import { createDatabase, createEmailFavoritesService } from "../src";
import { migrateDatabase } from "../src/migrate";

const migrationUrl = Bun.env.BRT_TEST_DATABASE_URL;
const cleanupUrl = Bun.env.BRT_TEST_CLEANUP_DATABASE_URL;
const required = Bun.env.BRT_REQUIRE_EMAIL_FAVORITES_TEST_DB === "1";
const isolated = Boolean(migrationUrl && cleanupUrl);
const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 16);
let isolatedName: string | undefined;
let admin: SQL | undefined;
let cleanup: SQL | undefined;
let fixtureWriter: SQL | undefined;
let database: ReturnType<typeof createDatabase> | undefined;
let service: ReturnType<typeof createEmailFavoritesService> | undefined;
let ownerId: string;
let otherOwnerId: string;
let propertyId: string;
let firstTopicId: string;
let secondTopicId: string;

function testUrl(raw: string | undefined, name: string, expected: "test" | "postgres"): URL | undefined {
  if (!raw) {
    if (required) throw new Error(`${name} is required for the isolated email favorites PostgreSQL test.`);
    return undefined;
  }
  const url = new URL(raw);
  const local = ["127.0.0.1", "localhost", "::1"].includes(url.hostname);
  const validDatabase = expected === "test"
    ? decodeURIComponent(url.pathname.slice(1)).endsWith("_test")
    : url.pathname === "/postgres";
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !local || !validDatabase) {
    throw new Error(`${name} must target the expected loopback PostgreSQL database.`);
  }
  return url;
}

function databaseUrl(base: URL, name: string): string {
  const url = new URL(base);
  url.pathname = `/${name}`;
  return url.toString();
}

function quotedRole(raw: string): string {
  const name = decodeURIComponent(new URL(raw).username);
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error("Test PostgreSQL role is invalid.");
  return `"${name}"`;
}

beforeAll(async () => {
  const base = testUrl(migrationUrl, "BRT_TEST_DATABASE_URL", "test");
  const cleanupConnectionUrl = testUrl(cleanupUrl, "BRT_TEST_CLEANUP_DATABASE_URL", "postgres");
  if (!base || !cleanupConnectionUrl) return;
  if (decodeURIComponent(cleanupConnectionUrl.username) !== "postgres") {
    throw new Error("Email favorites cleanup requires the disposable loopback PostgreSQL administrator.");
  }
  isolatedName = `brt_email_favorites_${suffix}_test`;
  admin = new SQL(databaseUrl(base, "postgres"));
  cleanup = new SQL(cleanupConnectionUrl);
  await admin.unsafe(`CREATE DATABASE "${isolatedName}" OWNER ${quotedRole(migrationUrl!)}`);
  const isolatedDatabaseUrl = databaseUrl(base, isolatedName);
  await migrateDatabase(isolatedDatabaseUrl);
  fixtureWriter = new SQL(isolatedDatabaseUrl);
  database = createDatabase(isolatedDatabaseUrl);
  service = createEmailFavoritesService(database.db);

  ownerId = `email-favorites-owner-${suffix}`;
  otherOwnerId = `email-favorites-other-${suffix}`;
  propertyId = crypto.randomUUID();
  firstTopicId = crypto.randomUUID();
  secondTopicId = crypto.randomUUID();
  await fixtureWriter`
    INSERT INTO "user" (id, name, email, role) VALUES
      (${ownerId}, 'Synthetic favorites owner', ${`${ownerId}@example.invalid`}, 'user'),
      (${otherOwnerId}, 'Synthetic other owner', ${`${otherOwnerId}@example.invalid`}, 'editor')
  `;
  await fixtureWriter`
    INSERT INTO properties (id, code, name)
    VALUES (${propertyId}::uuid, ${`FAVORITES-${suffix}`}, 'Synthetic favorites property')
  `;
  await fixtureWriter`
    INSERT INTO knowledge_topics (id, property_id, topic_key) VALUES
      (${firstTopicId}::uuid, ${propertyId}::uuid, 'CHECK_IN'),
      (${secondTopicId}::uuid, ${propertyId}::uuid, 'CANCELLATION')
  `;
  await fixtureWriter`
    INSERT INTO content_revisions (
      property_id, topic_key, locale, label, content_type, body, conditions,
      effective_from, status, revision, approved_by, approved_at
    ) VALUES (
      ${propertyId}::uuid, 'CHECK_IN', 'vi', 'Synthetic retired topic', 'INFO', 'Synthetic content', '{}'::jsonb,
      '2030-01-01', 'RETIRED', 1, ${ownerId}, now()
    )
  `;
});

afterAll(async () => {
  await database?.close();
  await fixtureWriter?.close();
  await admin?.close();
  if (cleanup && isolatedName) await cleanup.unsafe(`DROP DATABASE IF EXISTS "${isolatedName}" WITH (FORCE)`);
  await cleanup?.close();
  service = undefined;
  database = undefined;
  fixtureWriter = undefined;
  admin = undefined;
  cleanup = undefined;
});

test.skipIf(!isolated)("email favorites are owner-scoped ordered metadata and retain stale topic selections", async () => {
  if (!service) throw new Error("Email favorites service is not initialized.");
  const created = await service.createFavorite(ownerId, {
    label: "Arrival essentials",
    propertyId,
    locale: "vi",
    topicIds: [firstTopicId, secondTopicId],
  });

  expect(typeof created.id).toBe("string");
  expect(created).toMatchObject({
    propertyId,
    locale: "vi",
    label: "Arrival essentials",
    topicIds: [firstTopicId, secondTopicId],
  });
  expect(await service.getFavoriteOwnerId(created.id)).toBe(ownerId);
  expect(await service.listFavorites(otherOwnerId)).toEqual([]);
  expect(await service.deleteFavorite(created.id, otherOwnerId)).toBe(false);

  const filtered = await service.listFavorites(ownerId, { propertyId, locale: "vi" });
  expect(filtered).toEqual([created]);
  const remaining = await fixtureWriter!`
    SELECT count(*)::int AS count FROM content_revisions
    WHERE property_id = ${propertyId}::uuid AND topic_key = 'CHECK_IN' AND status = 'APPROVED'
  ` as Array<{ count: number }>;
  expect(Number(remaining[0]?.count)).toBe(0);
  expect((await service.listFavorites(ownerId))[0]?.topicIds).toContain(firstTopicId);
  expect(await service.deleteFavorite(created.id, ownerId)).toBe(true);
  expect(await service.getFavoriteOwnerId(created.id)).toBeNull();
});
