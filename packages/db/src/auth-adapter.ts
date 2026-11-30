import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import type { AppDatabase } from "./client";
import { databaseSchema } from "./schema";

export function createAuthAdapter(db: AppDatabase) {
  return drizzleAdapter(db, {
    provider: "pg",
    schema: {
      user: databaseSchema.user,
      session: databaseSchema.session,
      account: databaseSchema.account,
      verification: databaseSchema.verification,
    },
  });
}
