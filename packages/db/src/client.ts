import { SQL } from "bun";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";
import { user } from "./schema/auth";

export function createDatabase(connectionString: string) {
  const client = new SQL(connectionString);
  const db = drizzle({ client });

  return {
    client,
    db,
    close: () => client.close()
  };
}

export type AppDatabase = ReturnType<typeof createDatabase>["db"];

export async function checkDatabase(db: AppDatabase): Promise<void> {
  await db.select({ id: user.id }).from(user).limit(0);
}

export async function isAuthUserDisabled(db: AppDatabase, userId: string): Promise<boolean> {
  const [account] = await db
    .select({ disabled: user.disabled })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1);
  return !account || account.disabled;
}
