import type { SQL } from "bun";
import type { AuthRole } from "@brt/contracts";

export type AdminAuditSource = "ADMIN_UI" | "CLI";

export interface PasswordHasher {
  hash(password: string): Promise<string>;
}

export interface UserAccountInput {
  name: string;
  email: string;
  password: string;
  role: AuthRole;
}

export interface InitialAdminInput {
  name: string;
  email: string;
  password: string;
}

export type AdminAccountErrorCode =
  | "INITIAL_ADMIN_ALREADY_EXISTS"
  | "DUPLICATE_EMAIL"
  | "USER_NOT_FOUND"
  | "SELF_ROLE_CHANGE"
  | "SELF_DISABLE";

export class AdminAccountError extends Error {
  constructor(readonly code: AdminAccountErrorCode) {
    super(code);
    this.name = "AdminAccountError";
  }
}

export interface AdminAccountService {
  provisionInitialAdmin(input: InitialAdminInput): Promise<{ id: string }>;
  createUser(input: UserAccountInput, actorId: string): Promise<{ id: string }>;
  listUsers(): Promise<Array<{
    id: string;
    name: string;
    email: string;
    role: AuthRole;
    disabled: boolean;
    createdAt: string;
  }>>;
  changeRole(userId: string, role: AuthRole, actorId: string): Promise<void>;
  setDisabled(userId: string, disabled: boolean, actorId: string): Promise<void>;
  resetPassword(userId: string, password: string, actorId: string): Promise<void>;
}

export function createAdminAccountService(client: SQL, passwordHasher: PasswordHasher): AdminAccountService {
  async function insertUser(
    connection: SQL,
    input: UserAccountInput,
    actorId: string | null,
    source: AdminAuditSource,
    action: string,
  ): Promise<string> {
    const id = crypto.randomUUID();
    const accountId = crypto.randomUUID();
    const passwordHash = await passwordHasher.hash(input.password);
    await connection`
      INSERT INTO "user" (id, name, email, "emailVerified", role, disabled)
      VALUES (${id}, ${input.name}, ${input.email}, true, ${input.role}, false)
    `;
    await connection`
      INSERT INTO account (id, "accountId", "providerId", "userId", password)
      VALUES (${accountId}, ${id}, 'credential', ${id}, ${passwordHash})
    `;
    await writeAudit(connection, actorId, action, id, source, input.role === "admin" ? ["role"] : []);
    return id;
  }

  return {
    async provisionInitialAdmin(input) {
      return inTransaction(client, async (connection) => {
        await connection`
          SELECT pg_advisory_xact_lock(
            hashtextextended('brt.auth.initial-admin:' || current_database(), 0)
          )
        `;
        const existing = await connection`SELECT id FROM "user" LIMIT 1`;
        if (existing.length > 0) throw new AdminAccountError("INITIAL_ADMIN_ALREADY_EXISTS");

        try {
          const id = await insertUser(connection, {
            ...input,
            email: normalizeEmail(input.email),
            role: "admin",
          }, null, "CLI", "identity.initial_admin.provisioned");
          return { id };
        } catch (error) {
          if (isUniqueViolation(error)) throw new AdminAccountError("DUPLICATE_EMAIL");
          throw error;
        }
      });
    },

    async createUser(input, actorId) {
      return inTransaction(client, async (connection) => {
        try {
          const id = await insertUser(connection, {
            ...input,
            email: normalizeEmail(input.email),
          }, actorId, "ADMIN_UI", "identity.user.created");
          return { id };
        } catch (error) {
          if (isUniqueViolation(error)) throw new AdminAccountError("DUPLICATE_EMAIL");
          throw error;
        }
      });
    },

    async listUsers() {
      return await client`
        SELECT id, name, email, role, disabled, "createdAt"::text AS "createdAt"
        FROM "user"
        ORDER BY name, email
      ` as Array<{
        id: string;
        name: string;
        email: string;
        role: AuthRole;
        disabled: boolean;
        createdAt: string;
      }>;
    },

    async changeRole(userId, role, actorId) {
      if (userId === actorId && role !== "admin") throw new AdminAccountError("SELF_ROLE_CHANGE");
      await inTransaction(client, async (connection) => {
        const updated = await connection`
          UPDATE "user" SET role = ${role}, "updatedAt" = now()
          WHERE id = ${userId}
          RETURNING id
        `;
        if (updated.length === 0) throw new AdminAccountError("USER_NOT_FOUND");
        await connection`DELETE FROM "session" WHERE "userId" = ${userId}`;
        await writeAudit(connection, actorId, "identity.user.role_changed", userId, "ADMIN_UI", ["role"]);
      });
    },

    async setDisabled(userId, disabled, actorId) {
      if (userId === actorId && disabled) throw new AdminAccountError("SELF_DISABLE");
      await inTransaction(client, async (connection) => {
        const updated = await connection`
          UPDATE "user" SET disabled = ${disabled}, "updatedAt" = now()
          WHERE id = ${userId}
          RETURNING id
        `;
        if (updated.length === 0) throw new AdminAccountError("USER_NOT_FOUND");
        await connection`DELETE FROM "session" WHERE "userId" = ${userId}`;
        await writeAudit(
          connection,
          actorId,
          disabled ? "identity.user.disabled" : "identity.user.enabled",
          userId,
          "ADMIN_UI",
          ["disabled"],
        );
      });
    },

    async resetPassword(userId, password, actorId) {
      const passwordHash = await passwordHasher.hash(password);
      await inTransaction(client, async (connection) => {
        const userRows = await connection`SELECT id FROM "user" WHERE id = ${userId}`;
        if (userRows.length === 0) throw new AdminAccountError("USER_NOT_FOUND");
        const credential = await connection`
          UPDATE account SET password = ${passwordHash}, "updatedAt" = now()
          WHERE "userId" = ${userId} AND "providerId" = 'credential'
          RETURNING id
        `;
        if (credential.length === 0) {
          await connection`
            INSERT INTO account (id, "accountId", "providerId", "userId", password)
            VALUES (${crypto.randomUUID()}, ${userId}, 'credential', ${userId}, ${passwordHash})
          `;
        }
        await connection`DELETE FROM "session" WHERE "userId" = ${userId}`;
        await writeAudit(connection, actorId, "identity.user.password_reset", userId, "ADMIN_UI", []);
      });
    },
  };
}

function normalizeEmail(email: string): string {
  return email.trim().normalize("NFKC").toLowerCase();
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "23505";
}

async function writeAudit(
  connection: SQL,
  actorId: string | null,
  action: string,
  userId: string,
  source: AdminAuditSource,
  changedFields: string[],
) {
  await connection`
    INSERT INTO audit_events (actor_id, action, entity_type, entity_id, outcome, source, changed_fields)
    VALUES (${actorId}, ${action}, 'user', ${userId}, 'SUCCESS', ${source}, ${changedFields})
  `;
}

async function inTransaction<T>(client: SQL, work: (connection: SQL) => Promise<T>): Promise<T> {
  const connection = await client.reserve();
  let open = false;
  try {
    await connection`BEGIN`;
    open = true;
    const result = await work(connection);
    await connection`COMMIT`;
    open = false;
    return result;
  } catch (error) {
    if (open) await connection`ROLLBACK`;
    throw error;
  } finally {
    await connection.release();
  }
}
