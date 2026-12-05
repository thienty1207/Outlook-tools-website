import { expect, test } from "bun:test";
import { getTableConfig } from "drizzle-orm/pg-core";
import { databaseSchema } from "../src/schema";

const expectedTables = [
  "account",
  "aliases",
  "auth_login_limits",
  "audit_events",
  "content_revisions",
  "content_revision_aliases",
  "email_favorites",
  "email_favorite_topics",
  "favorites",
  "knowledge_topics",
  "payment_profiles",
  "properties",
  "room_types",
  "service_codes",
  "service_rate_revisions",
  "settings_import_batches",
  "session",
  "signatures",
  "templates",
  "user",
  "verification",
].sort();

test("Drizzle schema matches SPEC-02 tables and excludes stored booking content", () => {
  const tables = Object.values(databaseSchema).map((table) =>
    getTableConfig(table as never),
  );
  const names = tables.map((table) => table.name).sort();

  expect(names).toEqual(expectedTables);
  expect(names).not.toContain("bookings");
  expect(names).not.toContain("guests");
  expect(names).not.toContain("generated_emails");
  expect(names).not.toContain("booking_amounts");
});

test("core tables expose the required contract columns", () => {
  const columnsByTable = new Map(
    Object.values(databaseSchema).map((table) => {
      const config = getTableConfig(table as never);
      return [config.name, new Set(config.columns.map((column) => column.name))];
    }),
  );

  const expectedColumns: Record<string, string[]> = {
    properties: ["id", "code", "name", "active"],
    room_types: ["id", "property_id", "code", "display_name_vi", "display_name_en", "active"],
    service_codes: ["id", "property_id", "code", "label_vi", "label_en", "active"],
    aliases: ["id", "property_id", "locale", "target_type", "room_type_id", "service_code_id", "topic_id", "normalized_alias"],
    knowledge_topics: ["id", "property_id", "topic_key"],
    content_revisions: ["id", "property_id", "topic_key", "locale", "label", "content_type", "body", "conditions", "effective_from", "effective_to", "status", "revision", "approved_by", "approved_at"],
    content_revision_aliases: ["content_revision_id", "locale", "normalized_aliases"],
    service_rate_revisions: ["id", "service_code_id", "amount_vnd", "unit", "included_text", "policy_reference", "effective_from", "effective_to", "status", "revision", "approved_by", "approved_at"],
    templates: ["id", "property_id", "kind", "locale", "revision", "status", "subject_template", "body_template", "required_fields", "approved_by", "approved_at"],
    payment_profiles: ["id", "property_id", "locale", "revision", "details", "status", "effective_from", "effective_to", "approved_by", "approved_at"],
    signatures: ["id", "user_id", "display_name", "title", "phone", "email", "body"],
    favorites: ["id", "user_id", "property_id", "locale", "label", "topic_keys"],
    email_favorites: ["id", "owner_id", "property_id", "locale", "label", "created_at"],
    email_favorite_topics: ["favorite_id", "property_id", "topic_id", "position"],
    audit_events: ["id", "actor_id", "action", "entity_type", "entity_id", "revision", "occurred_at", "outcome", "source", "changed_fields", "reason"],
    settings_import_batches: ["id", "fingerprint", "actor_id", "counts", "created_at"],
    user: ["id", "name", "email", "emailVerified", "image", "role", "disabled", "createdAt", "updatedAt"],
    auth_login_limits: ["scopeHash", "attempts", "windowStartedAt", "lastAttemptAt"],
    session: ["id", "expiresAt", "token", "createdAt", "updatedAt", "ipAddress", "userAgent", "userId"],
    account: ["id", "accountId", "providerId", "userId", "accessToken", "refreshToken", "idToken", "password", "createdAt", "updatedAt"],
    verification: ["id", "identifier", "value", "expiresAt", "createdAt", "updatedAt"],
  };

  for (const [tableName, columns] of Object.entries(expectedColumns)) {
    const actual = columnsByTable.get(tableName);
    expect(actual).toBeDefined();
    for (const column of columns) expect(actual?.has(column)).toBe(true);
  }
});
