import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import type { AppDatabase } from "./client";

export function createAuthAdapter(db: AppDatabase) {
  return drizzleAdapter(db, { provider: "pg" });
}
