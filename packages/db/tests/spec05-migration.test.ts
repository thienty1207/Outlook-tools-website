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
  if (!raw) throw new Error(`${variableName} is required for the SPEC-05 isolated migration test.`);
  const url = new URL(raw);
  if (!["postgres:", "postgresql:"].includes(url.protocol)
    || !["127.0.0.1", "localhost", "::1"].includes(url.hostname)
    || !decodeURIComponent(url.pathname.slice(1)).endsWith("_test")) {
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
    throw new Error("SPEC-05 migration test needs separate roles on one isolated PostgreSQL instance.");
  }
  const migratorName = decodeURIComponent(migrator.username);
  const appName = decodeURIComponent(app.username);
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(migratorName) || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(appName)) {
    throw new Error("SPEC-05 migration test role names must use simple PostgreSQL identifiers.");
  }
  databaseName = `brt_spec05_upgrade_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}_test`;
  adminConnection = new SQL(databaseUrl(migrator, "postgres"));
  await adminConnection.unsafe(`CREATE DATABASE "${databaseName}" OWNER "${migratorName}"`);
  await adminConnection.unsafe(`GRANT CONNECT ON DATABASE "${databaseName}" TO "${appName}"`);
  migrationConnection = new SQL(databaseUrl(migrator, databaseName));

  migrationDirectory = await mkdtemp(join(tmpdir(), "brt-spec05-old-schema-"));
  await mkdir(join(migrationDirectory, "meta"));
  const sourceDirectory = resolve(import.meta.dir, "../migrations");
  for (const file of ["0001_schema.sql", "0002_spec03_identity.sql", "0003_spec04_knowledge_base.sql"]) {
    await copyFile(join(sourceDirectory, file), join(migrationDirectory, file));
  }
  const sourceJournal = JSON.parse(await readFile(join(sourceDirectory, "meta/_journal.json"), "utf8")) as {
    version: string;
    dialect: string;
    entries: Array<Record<string, unknown>>;
  };
  await Bun.write(join(migrationDirectory, "meta/_journal.json"), JSON.stringify({
    ...sourceJournal,
    entries: sourceJournal.entries.slice(0, 3),
  }));
  await migrate(drizzle({ client: migrationConnection }), { migrationsFolder: migrationDirectory });

  const propertyId = crypto.randomUUID();
  const roomId = crypto.randomUUID();
  const serviceId = crypto.randomUUID();
  const rateId = crypto.randomUUID();
  const actorId = `spec05-upgrade-${crypto.randomUUID()}`;
  await migrationConnection`
    INSERT INTO "user" (id, name, email, role, "emailVerified")
    VALUES (${actorId}, 'Synthetic migration actor', ${`${actorId}@example.invalid`}, 'admin', true)
  `;
  await migrationConnection`INSERT INTO properties (id, code, name) VALUES (${propertyId}::uuid, 'SPEC05-UPGRADE', 'Synthetic upgrade property')`;
  await migrationConnection`
    INSERT INTO room_types (id, property_id, code, display_name_vi, display_name_en)
    VALUES (${roomId}::uuid, ${propertyId}::uuid, 'TWIN-UPGRADE', 'Synthetic room VI', 'Synthetic room EN')
  `;
  await migrationConnection`
    INSERT INTO service_codes (id, property_id, code, label_vi, label_en)
    VALUES (${serviceId}::uuid, ${propertyId}::uuid, 'RATE-UPGRADE', 'Synthetic service VI', 'Synthetic service EN')
  `;
  await migrationConnection`
    INSERT INTO service_rate_revisions (
      id, service_code_id, amount_vnd, unit, included_text, effective_from, effective_to,
      status, revision, approved_by, approved_at
    ) VALUES (
      ${rateId}::uuid, ${serviceId}::uuid, 125000, 'PER_STAY', 'Synthetic included text',
      '2026-04-01', '2026-05-01', 'APPROVED', 1, ${actorId}, now()
    )
  `;
  await migrationConnection`
    INSERT INTO audit_events (actor_id, action, entity_type, entity_id, revision, outcome, source, changed_fields, reason)
    VALUES (${actorId}, 'SPEC04_UPGRADE_SENTINEL', 'SERVICE_RATE_REVISION', ${rateId}, 1, 'SUCCESS', 'ADMIN_UI', ARRAY['status']::text[], 'Preserved SPEC-04 upgrade evidence')
  `;
  await Bun.write(join(migrationDirectory, "fixture-ids.json"), JSON.stringify({ propertyId, roomId, serviceId, rateId, actorId }));
});

afterAll(async () => {
  await migrationConnection?.close();
  if (adminConnection && databaseName) await adminConnection.unsafe(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
  await adminConnection?.close();
  if (migrationDirectory) await rm(migrationDirectory, { recursive: true, force: true });
});

test("T05 migration adds policy reference and preserves SPEC-02/03/04 catalog and audit records", async () => {
  if (!migrationUrl || !appUrl || !databaseName || !migrationDirectory || !migrationConnection) {
    throw new Error("SPEC-05 migration fixture database was not initialized.");
  }
  const { propertyId, roomId, serviceId, rateId, actorId } = JSON.parse(
    await readFile(join(migrationDirectory, "fixture-ids.json"), "utf8"),
  ) as { propertyId: string; roomId: string; serviceId: string; rateId: string; actorId: string };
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
    for (const url of [migrationUrl, appUrl]) output = output.replaceAll(url, "[database URL redacted]");
    throw new Error(`SPEC-05 migration failed (${exitCode}): ${output}`);
  }

  const preserved = await migrationConnection`
    SELECT p.code, r.id::text AS rate_id, r.amount_vnd::text AS amount_vnd, r.unit,
           r.included_text, r.policy_reference, r.status, r.approved_by, a.reason
    FROM properties AS p
    JOIN service_codes AS s ON s.property_id = p.id
    JOIN service_rate_revisions AS r ON r.service_code_id = s.id
    JOIN audit_events AS a ON a.entity_id = r.id::text
    WHERE p.id = ${propertyId}::uuid AND s.id = ${serviceId}::uuid AND r.id = ${rateId}::uuid
      AND a.actor_id = ${actorId} AND a.action = 'SPEC04_UPGRADE_SENTINEL'
  ` as Array<Record<string, unknown>>;
  const room = await migrationConnection`SELECT id::text AS id, code FROM room_types WHERE id = ${roomId}::uuid` as Array<{ id: string; code: string }>;
  const policyColumn = await migrationConnection`
    SELECT column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'service_rate_revisions' AND column_name = 'policy_reference'
  ` as Array<{ column_name: string }>;
  const migrationCount = await migrationConnection`SELECT count(*)::int AS count FROM drizzle.__drizzle_migrations` as Array<{ count: number }>;
  const auditAllowlist = await migrationConnection`
    INSERT INTO audit_events (actor_id, action, entity_type, entity_id, revision, outcome, source, changed_fields, reason)
    VALUES (${actorId}, 'SPEC05_ALLOWLIST_TEST', 'SERVICE_RATE_REVISION', ${rateId}, 1, 'SUCCESS', 'ADMIN_UI', ARRAY['amount_vnd', 'unit', 'policy_reference']::text[], 'Synthetic allowlist test reason')
    RETURNING changed_fields
  ` as Array<{ changed_fields: string[] }>;

  expect(preserved).toEqual([{
    code: "SPEC05-UPGRADE",
    rate_id: rateId,
    amount_vnd: "125000",
    unit: "PER_STAY",
    included_text: "Synthetic included text",
    policy_reference: null,
    status: "APPROVED",
    approved_by: actorId,
    reason: "Preserved SPEC-04 upgrade evidence",
  }]);
  expect(room).toEqual([{ id: roomId, code: "TWIN-UPGRADE" }]);
  expect(policyColumn).toEqual([{ column_name: "policy_reference" }]);
  expect(Number(migrationCount[0]?.count)).toBe(6);
  expect(auditAllowlist).toEqual([{ changed_fields: ["amount_vnd", "unit", "policy_reference"] }]);
});
