import { SQL } from "bun";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";
import { resolve } from "node:path";

export const migrationLockName = "brt.schema.migrations";

export async function migrateDatabase(connectionString: string): Promise<void> {
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error("MIGRATION_DATABASE_URL must be a valid PostgreSQL connection URL.");
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new Error("MIGRATION_DATABASE_URL must use the PostgreSQL protocol.");
  }

  const pool = new SQL(connectionString);
  try {
    const client = await pool.reserve();
    let lockAcquired = false;
    try {
      const principals = await client`
        SELECT role.rolsuper AS is_superuser,
               has_database_privilege(current_user, current_database(), 'CREATE') AS can_create_schema,
               has_schema_privilege(current_user, 'public', 'CREATE') AS can_create_tables,
               current_schema() AS active_schema
        FROM pg_roles AS role
        WHERE role.rolname = current_user
      `;
      const principal = principals[0] as
        | { is_superuser: boolean; can_create_schema: boolean; can_create_tables: boolean; active_schema: string }
        | undefined;

      if (!principal || principal.is_superuser) {
        throw new Error("The migration role must exist and must not be a PostgreSQL superuser.");
      }
      if (principal.active_schema !== "public") {
        throw new Error("The migration role must use public as its active schema.");
      }
      if (!principal.can_create_schema || !principal.can_create_tables) {
        throw new Error("The migration role needs CREATE on this database and the public schema.");
      }

      await client`
        SELECT pg_advisory_lock(
          hashtextextended(${migrationLockName} || ':' || current_database(), 0)
        )
      `;
      lockAcquired = true;

      const database = drizzle({ client });
      await migrate(database, {
        migrationsFolder: resolve(import.meta.dir, "../migrations"),
      });
    } finally {
      try {
        if (lockAcquired) {
          await client`
            SELECT pg_advisory_unlock(
              hashtextextended(${migrationLockName} || ':' || current_database(), 0)
            )
          `;
        }
      } finally {
        await client.release();
      }
    }
  } finally {
    await pool.close();
  }
}

async function validateSeparateApplicationRole(
  migrationConnectionString: string,
  applicationConnectionString: string,
): Promise<void> {
  let migrationUrl: URL;
  let applicationUrl: URL;
  try {
    migrationUrl = new URL(migrationConnectionString);
    applicationUrl = new URL(applicationConnectionString);
  } catch {
    throw new Error("Both database connection URLs must be valid PostgreSQL URLs.");
  }
  if (
    (migrationUrl.protocol !== "postgres:" && migrationUrl.protocol !== "postgresql:") ||
    (applicationUrl.protocol !== "postgres:" && applicationUrl.protocol !== "postgresql:")
  ) {
    throw new Error("Both database connection URLs must use PostgreSQL.");
  }

  if (
    migrationUrl.hostname !== applicationUrl.hostname ||
    migrationUrl.port !== applicationUrl.port ||
    migrationUrl.pathname !== applicationUrl.pathname
  ) {
    throw new Error("Application and migration roles must target the same PostgreSQL database.");
  }
  if (decodeURIComponent(migrationUrl.username) === decodeURIComponent(applicationUrl.username)) {
    throw new Error("Application and migration credentials must use separate PostgreSQL roles.");
  }

  const client = new SQL(applicationConnectionString);
  try {
    const principals = await client`
      SELECT role.rolsuper AS is_superuser,
             has_database_privilege(current_user, current_database(), 'CREATE') AS can_create_schema,
             has_schema_privilege(current_user, 'public', 'CREATE') AS can_create_tables,
             current_schema() AS active_schema
      FROM pg_roles AS role
      WHERE role.rolname = current_user
    `;
    const principal = principals[0] as
      | { is_superuser: boolean; can_create_schema: boolean; can_create_tables: boolean; active_schema: string }
      | undefined;
    if (!principal || principal.is_superuser) {
      throw new Error("The application role must exist and must not be a PostgreSQL superuser.");
    }
    if (principal.active_schema !== "public") {
      throw new Error("The application role must use public as its active schema.");
    }
    if (principal.can_create_schema || principal.can_create_tables) {
      throw new Error("The application role must not have database or public-schema CREATE privileges.");
    }
  } finally {
    await client.close();
  }
}

function quoteIdentifier(value: string): string {
  if (!value) throw new Error("Database role names must not be empty.");
  return `"${value.replaceAll('"', '""')}"`;
}

export async function grantApplicationDatabasePrivileges(
  migrationConnectionString: string,
  applicationConnectionString: string,
): Promise<void> {
  let migrationUrl: URL;
  let applicationUrl: URL;
  try {
    migrationUrl = new URL(migrationConnectionString);
    applicationUrl = new URL(applicationConnectionString);
  } catch {
    throw new Error("Both database connection URLs must be valid PostgreSQL URLs.");
  }
  if (
    (migrationUrl.protocol !== "postgres:" && migrationUrl.protocol !== "postgresql:") ||
    (applicationUrl.protocol !== "postgres:" && applicationUrl.protocol !== "postgresql:") ||
    migrationUrl.hostname !== applicationUrl.hostname ||
    migrationUrl.port !== applicationUrl.port ||
    migrationUrl.pathname !== applicationUrl.pathname ||
    decodeURIComponent(migrationUrl.username) === decodeURIComponent(applicationUrl.username)
  ) {
    throw new Error("Application and migration roles must target the same PostgreSQL database and use separate accounts.");
  }

  const applicationRole = quoteIdentifier(decodeURIComponent(applicationUrl.username));
  // New application tables need a deliberate least-privilege entry here.
  const grants: Array<{ privileges: string; tables: string[] }> = [
    { privileges: "SELECT, INSERT, UPDATE", tables: ["user"] },
    { privileges: "SELECT, INSERT, UPDATE, DELETE", tables: ["session", "account", "verification", "auth_login_limits"] },
    { privileges: "SELECT, INSERT, DELETE", tables: ["email_favorites", "email_favorite_topics"] },
    { privileges: "SELECT, INSERT", tables: ["properties", "knowledge_topics", "audit_events", "settings_import_batches"] },
    { privileges: "SELECT, INSERT, UPDATE", tables: ["content_revisions", "service_codes", "room_types", "service_rate_revisions", "templates", "payment_profiles", "signatures"] },
    { privileges: "SELECT, INSERT, UPDATE, DELETE", tables: ["content_revision_aliases", "aliases"] },
  ];
  const client = new SQL(migrationConnectionString);
  try {
    await client.unsafe(`GRANT USAGE ON SCHEMA public TO ${applicationRole}`);
    // Remove table-level DELETE grants from older runtime grant lists as well as fresh installs.
    await client.unsafe(`REVOKE DELETE ON TABLE public."user", public.signatures FROM ${applicationRole}`);
    for (const grant of grants) {
      const tables = grant.tables.map((table) => `public.${quoteIdentifier(table)}`).join(", ");
      await client.unsafe(`GRANT ${grant.privileges} ON TABLE ${tables} TO ${applicationRole}`);
    }
  } finally {
    await client.close();
  }
}

async function main(): Promise<void> {
  const migrationConnectionString = Bun.env.MIGRATION_DATABASE_URL;
  const applicationConnectionString = Bun.env.DATABASE_URL;
  if (!migrationConnectionString || !applicationConnectionString) {
    console.error("Set DATABASE_URL and MIGRATION_DATABASE_URL to separate roles on the target database.");
    process.exitCode = 1;
    return;
  }

  try {
    await validateSeparateApplicationRole(migrationConnectionString, applicationConnectionString);
    await migrateDatabase(migrationConnectionString);
    await grantApplicationDatabasePrivileges(migrationConnectionString, applicationConnectionString);
    console.log("Database migrations are up to date.");
  } catch (error) {
    const message = error instanceof Error
      ? error.message
          .replaceAll(migrationConnectionString, "[redacted]")
          .replaceAll(applicationConnectionString, "[redacted]")
      : "Unknown migration error.";
    console.error(`Database migration failed: ${message}`);
    process.exitCode = 1;
  }
}

if (import.meta.main) await main();
