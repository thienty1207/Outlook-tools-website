import { SQL } from "bun";
import { grantApplicationDatabasePrivileges, migrateDatabase } from "../../packages/db/src/migrate";

function isolatedUrl(raw: string | undefined, label: string): URL {
  if (!raw) throw new Error(`${label} is required for browser tests.`);
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${label} must be an isolated loopback PostgreSQL test URL.`);
  }
  if (
    !["postgres:", "postgresql:"].includes(url.protocol)
    || !["127.0.0.1", "localhost", "::1"].includes(url.hostname)
    || !decodeURIComponent(url.pathname.slice(1)).endsWith("_test")
  ) {
    throw new Error(`${label} must be an isolated loopback PostgreSQL _test URL.`);
  }
  return url;
}

const migrationUrl = isolatedUrl(Bun.env.BRT_TEST_DATABASE_URL, "BRT_TEST_DATABASE_URL");
const applicationUrl = isolatedUrl(Bun.env.BRT_TEST_APP_DATABASE_URL, "BRT_TEST_APP_DATABASE_URL");
if (
  migrationUrl.host !== applicationUrl.host
  || migrationUrl.pathname !== applicationUrl.pathname
  || migrationUrl.username === applicationUrl.username
) {
  throw new Error("Browser test roles must be separate users on the same isolated PostgreSQL database.");
}

const application = new SQL(applicationUrl.toString());
try {
  const [role] = await application`
    SELECT r.rolsuper AS is_superuser,
           has_database_privilege(current_user, current_database(), 'CREATE') AS can_create_database,
           has_schema_privilege(current_user, 'public', 'CREATE') AS can_create_schema
    FROM pg_roles AS r
    WHERE r.rolname = current_user
  ` as Array<{ is_superuser: boolean; can_create_database: boolean; can_create_schema: boolean }>;
  if (!role || role.is_superuser || role.can_create_database || role.can_create_schema) {
    throw new Error("Browser test application role must not be privileged.");
  }
} finally {
  await application.close();
}

await migrateDatabase(migrationUrl.toString());
await grantApplicationDatabasePrivileges(migrationUrl.toString(), applicationUrl.toString());
console.log("Isolated browser-test database migrations are ready.");
