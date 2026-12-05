import { sql } from "drizzle-orm";
import { check, index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";

export const settingsImportBatches = pgTable(
  "settings_import_batches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fingerprint: text("fingerprint").notNull().unique("settings_import_batches_fingerprint_unique"),
    actorId: text("actor_id").notNull().references(() => user.id, { onDelete: "restrict" }),
    counts: jsonb("counts").$type<Record<string, number>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("settings_import_batches_created_idx").on(table.createdAt, table.id),
    check("settings_import_batches_fingerprint_valid", sql`${table.fingerprint} ~ '^[0-9a-f]{64}$'`),
    check("settings_import_batches_counts_object", sql`jsonb_typeof(${table.counts}) = 'object'`),
  ],
);
