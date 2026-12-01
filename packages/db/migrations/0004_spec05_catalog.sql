ALTER TABLE "service_rate_revisions"
  ADD COLUMN "policy_reference" text;
--> statement-breakpoint

ALTER TABLE "service_rate_revisions"
  ADD CONSTRAINT "service_rate_revisions_policy_reference_valid"
  CHECK ("policy_reference" IS NULL OR char_length(btrim("policy_reference")) BETWEEN 1 AND 160);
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
    'amount_vnd', 'unit', 'policy_reference'
  ]::text[]);
