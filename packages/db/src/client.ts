import { SQL } from "bun";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sql";

export function createDatabase(connectionString: string) {
  const client = new SQL(connectionString);
  const db = drizzle({ client });

  return {
    db,
    close: () => client.close()
  };
}

export type AppDatabase = ReturnType<typeof createDatabase>["db"];

export async function checkDatabase(db: AppDatabase): Promise<void> {
  await db.execute(sql`select 1`);
}
