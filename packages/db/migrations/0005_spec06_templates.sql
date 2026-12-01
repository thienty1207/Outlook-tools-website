ALTER TABLE "templates"
  ADD COLUMN "variant" text;
--> statement-breakpoint

ALTER TABLE "templates"
  ADD CONSTRAINT "templates_variant_valid"
  CHECK ("variant" IS NULL OR ("kind" = 'CFM' AND "variant" IN ('RESORT', 'VILLA')));
--> statement-breakpoint

DROP INDEX "templates_logical_revision_unique";
--> statement-breakpoint

DROP INDEX "templates_one_approved_per_scope_unique";
--> statement-breakpoint

CREATE UNIQUE INDEX "templates_logical_revision_unique"
  ON "templates" (
    coalesce("property_id", '00000000-0000-0000-0000-000000000000'::uuid),
    "kind", "locale", coalesce("variant", 'LEGACY'), "revision"
  );
--> statement-breakpoint

CREATE UNIQUE INDEX "templates_one_approved_per_scope_unique"
  ON "templates" (
    coalesce("property_id", '00000000-0000-0000-0000-000000000000'::uuid),
    "kind", "locale", coalesce("variant", 'LEGACY')
  ) WHERE "status" = 'APPROVED';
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
    'code', 'name', 'topic_key', 'locale', 'label', 'content_type', 'aliases',
    'amount_vnd', 'unit', 'policy_reference', 'variant'
  ]::text[]);
