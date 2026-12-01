import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth";

export const revisionStatus = pgEnum("revision_status", ["DRAFT", "APPROVED", "RETIRED"]);
export const contentType = pgEnum("content_type", ["INFO", "POLICY"]);
export const rateUnit = pgEnum("rate_unit", ["PER_NIGHT", "PER_PERSON", "PER_STAY"]);
export const templateKind = pgEnum("template_kind", ["EMAIL", "CFM"]);
export const aliasTargetType = pgEnum("alias_target_type", ["ROOM_TYPE", "SERVICE_CODE", "TOPIC"]);
export const auditOutcome = pgEnum("audit_outcome", ["SUCCESS", "FAILURE"]);
export const auditSource = pgEnum("audit_source", ["ADMIN_UI", "SYSTEM", "CLI"]);

export const properties = pgTable(
  "properties",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull().unique("properties_code_unique"),
    name: text("name").notNull(),
    active: boolean("active").notNull().default(true),
  },
  (table) => [check("properties_code_not_blank", sql`btrim(${table.code}) <> ''`)],
);

export const roomTypes = pgTable(
  "room_types",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "restrict" }),
    code: text("code").notNull(),
    displayNameVi: text("display_name_vi").notNull(),
    displayNameEn: text("display_name_en").notNull(),
    active: boolean("active").notNull().default(true),
  },
  (table) => [
    uniqueIndex("room_types_property_code_unique").on(table.propertyId, table.code),
    uniqueIndex("room_types_property_id_unique").on(table.propertyId, table.id),
    check("room_types_code_normalized", sql`${table.code} = upper(btrim(${table.code}))`),
    check("room_types_code_not_blank", sql`btrim(${table.code}) <> ''`),
    check("room_types_vi_not_blank", sql`btrim(${table.displayNameVi}) <> ''`),
    check("room_types_en_not_blank", sql`btrim(${table.displayNameEn}) <> ''`),
  ],
);

export const serviceCodes = pgTable(
  "service_codes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "restrict" }),
    code: text("code").notNull(),
    labelVi: text("label_vi").notNull(),
    labelEn: text("label_en").notNull(),
    active: boolean("active").notNull().default(true),
  },
  (table) => [
    uniqueIndex("service_codes_property_code_unique").on(table.propertyId, table.code),
    uniqueIndex("service_codes_property_id_unique").on(table.propertyId, table.id),
    check("service_codes_code_normalized", sql`${table.code} = upper(btrim(${table.code}))`),
    check("service_codes_code_not_blank", sql`btrim(${table.code}) <> ''`),
    check("service_codes_vi_not_blank", sql`btrim(${table.labelVi}) <> ''`),
    check("service_codes_en_not_blank", sql`btrim(${table.labelEn}) <> ''`),
  ],
);

export const knowledgeTopics = pgTable(
  "knowledge_topics",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "restrict" }),
    topicKey: text("topic_key").notNull(),
  },
  (table) => [
    uniqueIndex("knowledge_topics_property_key_unique").on(table.propertyId, table.topicKey),
    uniqueIndex("knowledge_topics_property_id_unique").on(table.propertyId, table.id),
    check("knowledge_topics_key_not_blank", sql`btrim(${table.topicKey}) <> ''`),
  ],
);

export const aliases = pgTable(
  "aliases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propertyId: uuid("property_id").notNull(),
    locale: text("locale").notNull(),
    targetType: aliasTargetType("target_type").notNull(),
    roomTypeId: uuid("room_type_id"),
    serviceCodeId: uuid("service_code_id"),
    topicId: uuid("topic_id"),
    normalizedAlias: text("normalized_alias").notNull(),
  },
  (table) => [
    foreignKey({
      name: "aliases_property_fk",
      columns: [table.propertyId],
      foreignColumns: [properties.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "aliases_room_type_fk",
      columns: [table.propertyId, table.roomTypeId],
      foreignColumns: [roomTypes.propertyId, roomTypes.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "aliases_service_code_fk",
      columns: [table.propertyId, table.serviceCodeId],
      foreignColumns: [serviceCodes.propertyId, serviceCodes.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "aliases_topic_fk",
      columns: [table.propertyId, table.topicId],
      foreignColumns: [knowledgeTopics.propertyId, knowledgeTopics.id],
    }).onDelete("restrict"),
    uniqueIndex("aliases_room_type_mapping_unique")
      .on(table.propertyId, table.locale, table.normalizedAlias, table.roomTypeId)
      .where(sql`${table.targetType} = 'ROOM_TYPE'`),
    uniqueIndex("aliases_service_code_mapping_unique")
      .on(table.propertyId, table.locale, table.normalizedAlias, table.serviceCodeId)
      .where(sql`${table.targetType} = 'SERVICE_CODE'`),
    uniqueIndex("aliases_topic_mapping_unique")
      .on(table.propertyId, table.locale, table.normalizedAlias, table.topicId)
      .where(sql`${table.targetType} = 'TOPIC'`),
    index("aliases_property_locale_normalized_idx").on(
      table.propertyId,
      table.locale,
      table.normalizedAlias,
    ),
    index("aliases_property_target_idx").on(table.propertyId, table.targetType),
    check("aliases_locale_not_blank", sql`btrim(${table.locale}) <> ''`),
    check(
      "aliases_target_matches_type",
      sql`(${table.targetType} = 'ROOM_TYPE' AND ${table.roomTypeId} IS NOT NULL AND ${table.serviceCodeId} IS NULL AND ${table.topicId} IS NULL) OR (${table.targetType} = 'SERVICE_CODE' AND ${table.serviceCodeId} IS NOT NULL AND ${table.roomTypeId} IS NULL AND ${table.topicId} IS NULL) OR (${table.targetType} = 'TOPIC' AND ${table.topicId} IS NOT NULL AND ${table.roomTypeId} IS NULL AND ${table.serviceCodeId} IS NULL)`,
    ),
    check(
      "aliases_normalized_not_blank",
      sql`${table.normalizedAlias} = lower(btrim(${table.normalizedAlias})) AND btrim(${table.normalizedAlias}) <> ''`,
    ),
  ],
);

export const contentRevisions = pgTable(
  "content_revisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "restrict" }),
    topicKey: text("topic_key").notNull(),
    locale: text("locale").notNull(),
    label: text("label").notNull(),
    contentType: contentType("content_type").notNull(),
    body: text("body").notNull(),
    conditions: jsonb("conditions").$type<Record<string, unknown>>().notNull().default({}),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
    effectiveTo: date("effective_to", { mode: "string" }),
    status: revisionStatus("status").notNull().default("DRAFT"),
    revision: integer("revision").notNull(),
    approvedBy: text("approved_by").references(() => user.id, { onDelete: "restrict" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      name: "content_revisions_topic_fk",
      columns: [table.propertyId, table.topicKey],
      foreignColumns: [knowledgeTopics.propertyId, knowledgeTopics.topicKey],
    }).onDelete("restrict"),
    uniqueIndex("content_revisions_logical_revision_unique").on(
      table.propertyId,
      table.topicKey,
      table.locale,
      table.revision,
    ),
    index("content_revisions_effective_idx").on(
      table.propertyId,
      table.locale,
      table.status,
      table.effectiveFrom,
      table.effectiveTo,
    ),
    check("content_revisions_topic_not_blank", sql`btrim(${table.topicKey}) <> ''`),
    check("content_revisions_locale_not_blank", sql`btrim(${table.locale}) <> ''`),
    check("content_revisions_label_not_blank", sql`btrim(${table.label}) <> ''`),
    check("content_revisions_body_not_blank", sql`btrim(${table.body}) <> ''`),
    check(
      "content_revisions_conditions_object",
      sql`jsonb_typeof(${table.conditions}) = 'object'`,
    ),
    check("content_revisions_revision_positive", sql`${table.revision} > 0`),
    check(
      "content_revisions_effective_window_valid",
      sql`${table.effectiveTo} IS NULL OR ${table.effectiveTo} > ${table.effectiveFrom}`,
    ),
    check(
      "content_revisions_approval_fields_consistent",
      sql`(${table.status} = 'DRAFT' AND ${table.approvedBy} IS NULL AND ${table.approvedAt} IS NULL) OR (${table.status} IN ('APPROVED', 'RETIRED') AND ${table.approvedBy} IS NOT NULL AND ${table.approvedAt} IS NOT NULL)`,
    ),
  ],
);

export const contentRevisionAliases = pgTable(
  "content_revision_aliases",
  {
    contentRevisionId: uuid("content_revision_id").notNull(),
    locale: text("locale").notNull(),
    normalizedAliases: text("normalized_aliases").array().notNull(),
  },
  (table) => [
    foreignKey({
      name: "content_revision_aliases_revision_fk",
      columns: [table.contentRevisionId],
      foreignColumns: [contentRevisions.id],
    }).onDelete("restrict"),
    uniqueIndex("content_revision_aliases_revision_locale_unique").on(
      table.contentRevisionId,
      table.locale,
    ),
    index("content_revision_aliases_locale_idx").on(table.locale),
    check("content_revision_aliases_locale_valid", sql`${table.locale} IN ('vi', 'en')`),
    check("content_revision_aliases_count_valid", sql`cardinality(${table.normalizedAliases}) <= 20`),
    check("content_revision_aliases_no_nulls", sql`array_position(${table.normalizedAliases}, NULL::text) IS NULL`),
  ],
);

export const serviceRateRevisions = pgTable(
  "service_rate_revisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    serviceCodeId: uuid("service_code_id")
      .notNull()
      .references(() => serviceCodes.id, { onDelete: "restrict" }),
    amountVnd: bigint("amount_vnd", { mode: "bigint" }).notNull(),
    unit: rateUnit("unit").notNull(),
    includedText: text("included_text"),
    policyReference: text("policy_reference"),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
    effectiveTo: date("effective_to", { mode: "string" }),
    status: revisionStatus("status").notNull().default("DRAFT"),
    revision: integer("revision").notNull(),
    approvedBy: text("approved_by").references(() => user.id, { onDelete: "restrict" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("service_rate_revisions_service_revision_unique").on(
      table.serviceCodeId,
      table.revision,
    ),
    index("service_rate_revisions_effective_idx").on(
      table.serviceCodeId,
      table.status,
      table.effectiveFrom,
      table.effectiveTo,
    ),
    check(
      "service_rate_revisions_amount_range",
      sql`${table.amountVnd} >= 0 AND ${table.amountVnd} <= 1000000000000`,
    ),
    check(
      "service_rate_revisions_policy_reference_valid",
      sql`${table.policyReference} IS NULL OR (char_length(btrim(${table.policyReference})) BETWEEN 1 AND 160)`,
    ),
    check("service_rate_revisions_revision_positive", sql`${table.revision} > 0`),
    check(
      "service_rate_revisions_effective_window_valid",
      sql`${table.effectiveTo} IS NULL OR ${table.effectiveTo} > ${table.effectiveFrom}`,
    ),
    check(
      "service_rate_revisions_approval_fields_consistent",
      sql`(${table.status} = 'DRAFT' AND ${table.approvedBy} IS NULL AND ${table.approvedAt} IS NULL) OR (${table.status} IN ('APPROVED', 'RETIRED') AND ${table.approvedBy} IS NOT NULL AND ${table.approvedAt} IS NOT NULL)`,
    ),
  ],
);

export const templates = pgTable(
  "templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propertyId: uuid("property_id").references(() => properties.id, { onDelete: "restrict" }),
    kind: templateKind("kind").notNull(),
    locale: text("locale").notNull(),
    variant: text("variant"),
    revision: integer("revision").notNull(),
    status: revisionStatus("status").notNull().default("DRAFT"),
    subjectTemplate: text("subject_template").notNull(),
    bodyTemplate: text("body_template").notNull(),
    requiredFields: jsonb("required_fields").$type<string[]>().notNull().default([]),
    approvedBy: text("approved_by").references(() => user.id, { onDelete: "restrict" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("templates_logical_revision_unique").on(
      sql`coalesce(${table.propertyId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
      table.kind,
      table.locale,
      sql`coalesce(${table.variant}, 'LEGACY')`,
      table.revision,
    ),
    uniqueIndex("templates_one_approved_per_scope_unique")
      .on(
        sql`coalesce(${table.propertyId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
        table.kind,
        table.locale,
        sql`coalesce(${table.variant}, 'LEGACY')`,
      )
      .where(sql`${table.status} = 'APPROVED'`),
    check("templates_locale_not_blank", sql`btrim(${table.locale}) <> ''`),
    check(
      "templates_variant_valid",
      sql`${table.variant} IS NULL OR (${table.kind} = 'CFM' AND ${table.variant} IN ('RESORT', 'VILLA'))`,
    ),
    check("templates_revision_positive", sql`${table.revision} > 0`),
    check("templates_subject_not_blank", sql`btrim(${table.subjectTemplate}) <> ''`),
    check("templates_body_not_blank", sql`btrim(${table.bodyTemplate}) <> ''`),
    check(
      "templates_required_fields_strings",
      sql`brt_is_jsonb_string_array(${table.requiredFields})`,
    ),
    check(
      "templates_approval_fields_consistent",
      sql`(${table.status} = 'DRAFT' AND ${table.approvedBy} IS NULL AND ${table.approvedAt} IS NULL) OR (${table.status} IN ('APPROVED', 'RETIRED') AND ${table.approvedBy} IS NOT NULL AND ${table.approvedAt} IS NOT NULL)`,
    ),
  ],
);

export const paymentProfiles = pgTable(
  "payment_profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "restrict" }),
    locale: text("locale").notNull(),
    revision: integer("revision").notNull(),
    details: jsonb("details").$type<Record<string, unknown>>().notNull(),
    status: revisionStatus("status").notNull().default("DRAFT"),
    effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
    effectiveTo: date("effective_to", { mode: "string" }),
    approvedBy: text("approved_by").references(() => user.id, { onDelete: "restrict" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("payment_profiles_logical_revision_unique").on(
      table.propertyId,
      table.locale,
      table.revision,
    ),
    index("payment_profiles_effective_idx").on(
      table.propertyId,
      table.locale,
      table.status,
      table.effectiveFrom,
      table.effectiveTo,
    ),
    check("payment_profiles_locale_not_blank", sql`btrim(${table.locale}) <> ''`),
    check("payment_profiles_revision_positive", sql`${table.revision} > 0`),
    check(
      "payment_profiles_details_object",
      sql`jsonb_typeof(${table.details}) = 'object'`,
    ),
    check(
      "payment_profiles_effective_window_valid",
      sql`${table.effectiveTo} IS NULL OR ${table.effectiveTo} > ${table.effectiveFrom}`,
    ),
    check(
      "payment_profiles_approval_fields_consistent",
      sql`(${table.status} = 'DRAFT' AND ${table.approvedBy} IS NULL AND ${table.approvedAt} IS NULL) OR (${table.status} IN ('APPROVED', 'RETIRED') AND ${table.approvedBy} IS NOT NULL AND ${table.approvedAt} IS NOT NULL)`,
    ),
  ],
);

export const signatures = pgTable("signatures", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id")
    .notNull()
    .unique()
    .references(() => user.id, { onDelete: "cascade" }),
  displayName: text("display_name").notNull(),
  title: text("title").notNull(),
  phone: text("phone"),
  email: text("email"),
  body: text("body").notNull(),
});

export const favorites = pgTable(
  "favorites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "restrict" }),
    locale: text("locale").notNull(),
    label: text("label").notNull(),
    topicKeys: text("topic_keys").array().notNull().default(sql`ARRAY[]::text[]`),
  },
  (table) => [
    index("favorites_user_property_idx").on(table.userId, table.propertyId),
    check("favorites_locale_not_blank", sql`btrim(${table.locale}) <> ''`),
    check("favorites_label_not_blank", sql`btrim(${table.label}) <> ''`),
    check(
      "favorites_topic_count_bounded",
      sql`cardinality(${table.topicKeys}) <= 100 AND array_position(${table.topicKeys}, '') IS NULL AND array_position(${table.topicKeys}, NULL::text) IS NULL`,
    ),
  ],
);

export const auditEvents = pgTable(
  "audit_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorId: text("actor_id").references(() => user.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id"),
    revision: integer("revision"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    outcome: auditOutcome("outcome").notNull(),
    source: auditSource("source").notNull(),
    changedFields: text("changed_fields").array().notNull().default(sql`ARRAY[]::text[]`),
    reason: text("reason"),
  },
  (table) => [
    index("audit_events_entity_time_idx").on(table.entityType, table.entityId, table.occurredAt),
    index("audit_events_actor_time_idx").on(table.actorId, table.occurredAt),
    check("audit_events_action_not_blank", sql`btrim(${table.action}) <> ''`),
    check("audit_events_entity_type_not_blank", sql`btrim(${table.entityType}) <> ''`),
    check(
      "audit_events_reason_valid",
      sql`${table.reason} IS NULL OR (char_length(btrim(${table.reason})) BETWEEN 3 AND 500)`,
    ),
    check(
      "audit_events_revision_positive",
      sql`${table.revision} IS NULL OR ${table.revision} > 0`,
    ),
    check(
      "audit_events_changed_fields_allowlist",
      sql`${table.changedFields} <@ ARRAY['status', 'body', 'conditions', 'included_text', 'subject_template', 'body_template', 'required_fields', 'details', 'active', 'display_name_vi', 'display_name_en', 'label_vi', 'label_en', 'normalized_alias', 'effective_from', 'effective_to', 'role', 'disabled', 'code', 'name', 'topic_key', 'locale', 'label', 'content_type', 'aliases', 'amount_vnd', 'unit', 'policy_reference']::text[]`,
    ),
  ],
);
