ALTER TABLE "audit_events"
  ADD COLUMN "reason" text;
--> statement-breakpoint

ALTER TABLE "audit_events"
  ADD CONSTRAINT "audit_events_reason_valid"
  CHECK ("reason" IS NULL OR char_length(btrim("reason")) BETWEEN 3 AND 500);
--> statement-breakpoint

ALTER TABLE "audit_events"
  DROP CONSTRAINT "audit_events_changed_fields_allowlist";
--> statement-breakpoint

ALTER TABLE "audit_events"
  ADD CONSTRAINT "audit_events_changed_fields_allowlist"
  CHECK ("changed_fields" <@ ARRAY[
    'status', 'body', 'conditions', 'included_text', 'subject_template', 'body_template',
    'required_fields', 'details', 'active', 'display_name_vi', 'display_name_en', 'label_vi',
    'label_en', 'normalized_alias', 'effective_from', 'effective_to', 'role', 'disabled',
    'code', 'name', 'topic_key', 'locale', 'label', 'content_type', 'aliases'
  ]::text[]);
--> statement-breakpoint

CREATE TABLE "content_revision_aliases" (
  "content_revision_id" uuid NOT NULL,
  "locale" text NOT NULL,
  "normalized_aliases" text[] NOT NULL,
  CONSTRAINT "content_revision_aliases_revision_fk"
    FOREIGN KEY ("content_revision_id") REFERENCES "content_revisions" ("id") ON DELETE RESTRICT,
  CONSTRAINT "content_revision_aliases_revision_locale_unique"
    UNIQUE ("content_revision_id", "locale"),
  CONSTRAINT "content_revision_aliases_locale_valid"
    CHECK ("locale" IN ('vi', 'en')),
  CONSTRAINT "content_revision_aliases_count_valid"
    CHECK (cardinality("normalized_aliases") <= 20),
  CONSTRAINT "content_revision_aliases_no_nulls"
    CHECK (array_position("normalized_aliases", NULL::text) IS NULL)
);
--> statement-breakpoint

CREATE INDEX "content_revision_aliases_locale_idx"
  ON "content_revision_aliases" ("locale");
--> statement-breakpoint

INSERT INTO "content_revision_aliases" ("content_revision_id", "locale", "normalized_aliases")
SELECT revisions."id", legacy_aliases."locale", array_agg(legacy_aliases."normalized_alias" ORDER BY legacy_aliases."normalized_alias")
FROM "content_revisions" AS revisions
JOIN "knowledge_topics" AS topics
  ON topics."property_id" = revisions."property_id"
  AND topics."topic_key" = revisions."topic_key"
JOIN "aliases" AS legacy_aliases
  ON legacy_aliases."property_id" = topics."property_id"
  AND legacy_aliases."topic_id" = topics."id"
  AND legacy_aliases."target_type" = 'TOPIC'
  AND legacy_aliases."locale" IN ('vi', 'en')
GROUP BY revisions."id", legacy_aliases."locale"
ON CONFLICT ("content_revision_id", "locale") DO NOTHING;
