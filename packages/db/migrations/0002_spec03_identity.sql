ALTER TABLE "user"
  ADD COLUMN "disabled" boolean DEFAULT false NOT NULL;
--> statement-breakpoint

ALTER TABLE "audit_events"
  DROP CONSTRAINT "audit_events_changed_fields_allowlist";
--> statement-breakpoint

ALTER TABLE "audit_events"
  ADD CONSTRAINT "audit_events_changed_fields_allowlist"
  CHECK ("changed_fields" <@ ARRAY[
    'status', 'body', 'conditions', 'included_text', 'subject_template', 'body_template',
    'required_fields', 'details', 'active', 'display_name_vi', 'display_name_en', 'label_vi',
    'label_en', 'normalized_alias', 'effective_from', 'effective_to', 'role', 'disabled'
  ]::text[]);
--> statement-breakpoint

CREATE TABLE "auth_login_limits" (
  "scopeHash" text PRIMARY KEY NOT NULL,
  "attempts" integer NOT NULL,
  "windowStartedAt" timestamptz NOT NULL,
  "lastAttemptAt" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "auth_login_limits_attempts_positive" CHECK ("attempts" > 0)
);
--> statement-breakpoint
CREATE INDEX "auth_login_limits_last_attempt_idx" ON "auth_login_limits" ("lastAttemptAt");
