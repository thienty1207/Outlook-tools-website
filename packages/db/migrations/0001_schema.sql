CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint

CREATE TYPE revision_status AS ENUM ('DRAFT', 'APPROVED', 'RETIRED');
--> statement-breakpoint
CREATE TYPE content_type AS ENUM ('INFO', 'POLICY');
--> statement-breakpoint
CREATE TYPE rate_unit AS ENUM ('PER_NIGHT', 'PER_PERSON', 'PER_STAY');
--> statement-breakpoint
CREATE TYPE template_kind AS ENUM ('EMAIL', 'CFM');
--> statement-breakpoint
CREATE TYPE alias_target_type AS ENUM ('ROOM_TYPE', 'SERVICE_CODE', 'TOPIC');
--> statement-breakpoint
CREATE TYPE audit_outcome AS ENUM ('SUCCESS', 'FAILURE');
--> statement-breakpoint
CREATE TYPE audit_source AS ENUM ('ADMIN_UI', 'SYSTEM', 'CLI');
--> statement-breakpoint

CREATE TABLE "user" (
  "id" text PRIMARY KEY NOT NULL,
  "name" text NOT NULL,
  "email" text NOT NULL,
  "emailVerified" boolean DEFAULT false NOT NULL,
  "image" text,
  "role" text DEFAULT 'user' NOT NULL,
  "createdAt" timestamptz DEFAULT now() NOT NULL,
  "updatedAt" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "user_email_unique" UNIQUE ("email"),
  CONSTRAINT "user_role_allowed" CHECK ("role" IN ('user', 'editor', 'admin'))
);
--> statement-breakpoint
CREATE TABLE "session" (
  "id" text PRIMARY KEY NOT NULL,
  "expiresAt" timestamptz NOT NULL,
  "token" text NOT NULL,
  "createdAt" timestamptz DEFAULT now() NOT NULL,
  "updatedAt" timestamptz DEFAULT now() NOT NULL,
  "ipAddress" text,
  "userAgent" text,
  "userId" text NOT NULL,
  CONSTRAINT "session_token_unique" UNIQUE ("token"),
  CONSTRAINT "session_user_fk" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX "session_user_id_idx" ON "session" ("userId");
--> statement-breakpoint
CREATE TABLE "account" (
  "id" text PRIMARY KEY NOT NULL,
  "accountId" text NOT NULL,
  "providerId" text NOT NULL,
  "userId" text NOT NULL,
  "accessToken" text,
  "refreshToken" text,
  "idToken" text,
  "accessTokenExpiresAt" timestamptz,
  "refreshTokenExpiresAt" timestamptz,
  "scope" text,
  "password" text,
  "createdAt" timestamptz DEFAULT now() NOT NULL,
  "updatedAt" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "account_user_fk" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX "account_user_id_idx" ON "account" ("userId");
--> statement-breakpoint
CREATE TABLE "verification" (
  "id" text PRIMARY KEY NOT NULL,
  "identifier" text NOT NULL,
  "value" text NOT NULL,
  "expiresAt" timestamptz NOT NULL,
  "createdAt" timestamptz DEFAULT now() NOT NULL,
  "updatedAt" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" ("identifier");
--> statement-breakpoint

CREATE TABLE "properties" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "code" text NOT NULL,
  "name" text NOT NULL,
  "active" boolean DEFAULT true NOT NULL,
  CONSTRAINT "properties_code_unique" UNIQUE ("code"),
  CONSTRAINT "properties_code_not_blank" CHECK (btrim("code") <> '')
);
--> statement-breakpoint
CREATE TABLE "room_types" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "property_id" uuid NOT NULL,
  "code" text NOT NULL,
  "display_name_vi" text NOT NULL,
  "display_name_en" text NOT NULL,
  "active" boolean DEFAULT true NOT NULL,
  CONSTRAINT "room_types_property_fk" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT,
  CONSTRAINT "room_types_code_normalized" CHECK ("code" = upper(btrim("code"))),
  CONSTRAINT "room_types_code_not_blank" CHECK (btrim("code") <> ''),
  CONSTRAINT "room_types_vi_not_blank" CHECK (btrim("display_name_vi") <> ''),
  CONSTRAINT "room_types_en_not_blank" CHECK (btrim("display_name_en") <> '')
);
--> statement-breakpoint
CREATE UNIQUE INDEX "room_types_property_code_unique" ON "room_types" ("property_id", "code");
--> statement-breakpoint
CREATE UNIQUE INDEX "room_types_property_id_unique" ON "room_types" ("property_id", "id");
--> statement-breakpoint
CREATE TABLE "service_codes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "property_id" uuid NOT NULL,
  "code" text NOT NULL,
  "label_vi" text NOT NULL,
  "label_en" text NOT NULL,
  "active" boolean DEFAULT true NOT NULL,
  CONSTRAINT "service_codes_property_fk" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT,
  CONSTRAINT "service_codes_code_normalized" CHECK ("code" = upper(btrim("code"))),
  CONSTRAINT "service_codes_code_not_blank" CHECK (btrim("code") <> ''),
  CONSTRAINT "service_codes_vi_not_blank" CHECK (btrim("label_vi") <> ''),
  CONSTRAINT "service_codes_en_not_blank" CHECK (btrim("label_en") <> '')
);
--> statement-breakpoint
CREATE UNIQUE INDEX "service_codes_property_code_unique" ON "service_codes" ("property_id", "code");
--> statement-breakpoint
CREATE UNIQUE INDEX "service_codes_property_id_unique" ON "service_codes" ("property_id", "id");
--> statement-breakpoint
CREATE TABLE "knowledge_topics" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "property_id" uuid NOT NULL,
  "topic_key" text NOT NULL,
  CONSTRAINT "knowledge_topics_property_fk" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT,
  CONSTRAINT "knowledge_topics_key_not_blank" CHECK (btrim("topic_key") <> '')
);
--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_topics_property_key_unique" ON "knowledge_topics" ("property_id", "topic_key");
--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_topics_property_id_unique" ON "knowledge_topics" ("property_id", "id");
--> statement-breakpoint
CREATE TABLE "aliases" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "property_id" uuid NOT NULL,
  "locale" text NOT NULL,
  "target_type" alias_target_type NOT NULL,
  "room_type_id" uuid,
  "service_code_id" uuid,
  "topic_id" uuid,
  "normalized_alias" text NOT NULL,
  CONSTRAINT "aliases_property_fk" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT,
  CONSTRAINT "aliases_room_type_fk" FOREIGN KEY ("property_id", "room_type_id") REFERENCES "room_types"("property_id", "id") ON DELETE RESTRICT,
  CONSTRAINT "aliases_service_code_fk" FOREIGN KEY ("property_id", "service_code_id") REFERENCES "service_codes"("property_id", "id") ON DELETE RESTRICT,
  CONSTRAINT "aliases_topic_fk" FOREIGN KEY ("property_id", "topic_id") REFERENCES "knowledge_topics"("property_id", "id") ON DELETE RESTRICT,
  CONSTRAINT "aliases_locale_not_blank" CHECK (btrim("locale") <> ''),
  CONSTRAINT "aliases_target_matches_type" CHECK (("target_type" = 'ROOM_TYPE' AND "room_type_id" IS NOT NULL AND "service_code_id" IS NULL AND "topic_id" IS NULL) OR ("target_type" = 'SERVICE_CODE' AND "service_code_id" IS NOT NULL AND "room_type_id" IS NULL AND "topic_id" IS NULL) OR ("target_type" = 'TOPIC' AND "topic_id" IS NOT NULL AND "room_type_id" IS NULL AND "service_code_id" IS NULL)),
  CONSTRAINT "aliases_normalized_not_blank" CHECK ("normalized_alias" = lower(btrim("normalized_alias")) AND btrim("normalized_alias") <> '')
);
--> statement-breakpoint
CREATE UNIQUE INDEX "aliases_room_type_mapping_unique" ON "aliases" ("property_id", "locale", "normalized_alias", "room_type_id") WHERE "target_type" = 'ROOM_TYPE';
--> statement-breakpoint
CREATE UNIQUE INDEX "aliases_service_code_mapping_unique" ON "aliases" ("property_id", "locale", "normalized_alias", "service_code_id") WHERE "target_type" = 'SERVICE_CODE';
--> statement-breakpoint
CREATE UNIQUE INDEX "aliases_topic_mapping_unique" ON "aliases" ("property_id", "locale", "normalized_alias", "topic_id") WHERE "target_type" = 'TOPIC';
--> statement-breakpoint
CREATE INDEX "aliases_property_locale_normalized_idx" ON "aliases" ("property_id", "locale", "normalized_alias");
--> statement-breakpoint
CREATE INDEX "aliases_property_target_idx" ON "aliases" ("property_id", "target_type");
--> statement-breakpoint

CREATE TABLE "content_revisions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "property_id" uuid NOT NULL,
  "topic_key" text NOT NULL,
  "locale" text NOT NULL,
  "label" text NOT NULL,
  "content_type" content_type NOT NULL,
  "body" text NOT NULL,
  "conditions" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "effective_from" date NOT NULL,
  "effective_to" date,
  "status" revision_status DEFAULT 'DRAFT' NOT NULL,
  "revision" integer NOT NULL,
  "approved_by" text,
  "approved_at" timestamptz,
  CONSTRAINT "content_revisions_property_fk" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT,
  CONSTRAINT "content_revisions_topic_fk" FOREIGN KEY ("property_id", "topic_key") REFERENCES "knowledge_topics"("property_id", "topic_key") ON DELETE RESTRICT,
  CONSTRAINT "content_revisions_approved_by_fk" FOREIGN KEY ("approved_by") REFERENCES "user"("id") ON DELETE RESTRICT,
  CONSTRAINT "content_revisions_topic_not_blank" CHECK (btrim("topic_key") <> ''),
  CONSTRAINT "content_revisions_locale_not_blank" CHECK (btrim("locale") <> ''),
  CONSTRAINT "content_revisions_label_not_blank" CHECK (btrim("label") <> ''),
  CONSTRAINT "content_revisions_body_not_blank" CHECK (btrim("body") <> ''),
  CONSTRAINT "content_revisions_conditions_object" CHECK (jsonb_typeof("conditions") = 'object'),
  CONSTRAINT "content_revisions_revision_positive" CHECK ("revision" > 0),
  CONSTRAINT "content_revisions_effective_window_valid" CHECK ("effective_to" IS NULL OR "effective_to" > "effective_from"),
  CONSTRAINT "content_revisions_approval_fields_consistent" CHECK (("status" = 'DRAFT' AND "approved_by" IS NULL AND "approved_at" IS NULL) OR ("status" IN ('APPROVED', 'RETIRED') AND "approved_by" IS NOT NULL AND "approved_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "content_revisions_logical_revision_unique" ON "content_revisions" ("property_id", "topic_key", "locale", "revision");
--> statement-breakpoint
CREATE INDEX "content_revisions_effective_idx" ON "content_revisions" ("property_id", "locale", "status", "effective_from", "effective_to");
--> statement-breakpoint
ALTER TABLE "content_revisions"
  ADD CONSTRAINT "content_revisions_approved_window_excl"
  EXCLUDE USING gist (
    "property_id" WITH =,
    "topic_key" WITH =,
    "locale" WITH =,
    daterange("effective_from", "effective_to", '[)') WITH &&
  ) WHERE ("status" = 'APPROVED');
--> statement-breakpoint

CREATE TABLE "service_rate_revisions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "service_code_id" uuid NOT NULL,
  "amount_vnd" bigint NOT NULL,
  "unit" rate_unit NOT NULL,
  "included_text" text,
  "effective_from" date NOT NULL,
  "effective_to" date,
  "status" revision_status DEFAULT 'DRAFT' NOT NULL,
  "revision" integer NOT NULL,
  "approved_by" text,
  "approved_at" timestamptz,
  CONSTRAINT "service_rate_revisions_service_fk" FOREIGN KEY ("service_code_id") REFERENCES "service_codes"("id") ON DELETE RESTRICT,
  CONSTRAINT "service_rate_revisions_approved_by_fk" FOREIGN KEY ("approved_by") REFERENCES "user"("id") ON DELETE RESTRICT,
  CONSTRAINT "service_rate_revisions_amount_range" CHECK ("amount_vnd" >= 0 AND "amount_vnd" <= 1000000000000),
  CONSTRAINT "service_rate_revisions_revision_positive" CHECK ("revision" > 0),
  CONSTRAINT "service_rate_revisions_effective_window_valid" CHECK ("effective_to" IS NULL OR "effective_to" > "effective_from"),
  CONSTRAINT "service_rate_revisions_approval_fields_consistent" CHECK (("status" = 'DRAFT' AND "approved_by" IS NULL AND "approved_at" IS NULL) OR ("status" IN ('APPROVED', 'RETIRED') AND "approved_by" IS NOT NULL AND "approved_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "service_rate_revisions_service_revision_unique" ON "service_rate_revisions" ("service_code_id", "revision");
--> statement-breakpoint
CREATE INDEX "service_rate_revisions_effective_idx" ON "service_rate_revisions" ("service_code_id", "status", "effective_from", "effective_to");
--> statement-breakpoint
ALTER TABLE "service_rate_revisions"
  ADD CONSTRAINT "service_rate_revisions_approved_window_excl"
  EXCLUDE USING gist (
    "service_code_id" WITH =,
    daterange("effective_from", "effective_to", '[)') WITH &&
  ) WHERE ("status" = 'APPROVED');
--> statement-breakpoint

CREATE FUNCTION brt_is_jsonb_string_array(candidate jsonb) RETURNS boolean
LANGUAGE sql
IMMUTABLE
STRICT
AS $$
  SELECT jsonb_typeof(candidate) = 'array'
     AND NOT EXISTS (
       SELECT 1
       FROM jsonb_array_elements(candidate) AS item(value)
       WHERE jsonb_typeof(item.value) <> 'string'
     )
$$;
--> statement-breakpoint

CREATE TABLE "templates" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "property_id" uuid,
  "kind" template_kind NOT NULL,
  "locale" text NOT NULL,
  "revision" integer NOT NULL,
  "status" revision_status DEFAULT 'DRAFT' NOT NULL,
  "subject_template" text NOT NULL,
  "body_template" text NOT NULL,
  "required_fields" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "approved_by" text,
  "approved_at" timestamptz,
  CONSTRAINT "templates_property_fk" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT,
  CONSTRAINT "templates_approved_by_fk" FOREIGN KEY ("approved_by") REFERENCES "user"("id") ON DELETE RESTRICT,
  CONSTRAINT "templates_locale_not_blank" CHECK (btrim("locale") <> ''),
  CONSTRAINT "templates_revision_positive" CHECK ("revision" > 0),
  CONSTRAINT "templates_subject_not_blank" CHECK (btrim("subject_template") <> ''),
  CONSTRAINT "templates_body_not_blank" CHECK (btrim("body_template") <> ''),
  CONSTRAINT "templates_required_fields_strings" CHECK (brt_is_jsonb_string_array("required_fields")),
  CONSTRAINT "templates_approval_fields_consistent" CHECK (("status" = 'DRAFT' AND "approved_by" IS NULL AND "approved_at" IS NULL) OR ("status" IN ('APPROVED', 'RETIRED') AND "approved_by" IS NOT NULL AND "approved_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "templates_logical_revision_unique" ON "templates" (coalesce("property_id", '00000000-0000-0000-0000-000000000000'::uuid), "kind", "locale", "revision");
--> statement-breakpoint
CREATE UNIQUE INDEX "templates_one_approved_per_scope_unique" ON "templates" (coalesce("property_id", '00000000-0000-0000-0000-000000000000'::uuid), "kind", "locale") WHERE "status" = 'APPROVED';
--> statement-breakpoint

CREATE TABLE "payment_profiles" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "property_id" uuid NOT NULL,
  "locale" text NOT NULL,
  "revision" integer NOT NULL,
  "details" jsonb NOT NULL,
  "status" revision_status DEFAULT 'DRAFT' NOT NULL,
  "effective_from" date NOT NULL,
  "effective_to" date,
  "approved_by" text,
  "approved_at" timestamptz,
  CONSTRAINT "payment_profiles_property_fk" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT,
  CONSTRAINT "payment_profiles_approved_by_fk" FOREIGN KEY ("approved_by") REFERENCES "user"("id") ON DELETE RESTRICT,
  CONSTRAINT "payment_profiles_locale_not_blank" CHECK (btrim("locale") <> ''),
  CONSTRAINT "payment_profiles_revision_positive" CHECK ("revision" > 0),
  CONSTRAINT "payment_profiles_details_object" CHECK (jsonb_typeof("details") = 'object'),
  CONSTRAINT "payment_profiles_effective_window_valid" CHECK ("effective_to" IS NULL OR "effective_to" > "effective_from"),
  CONSTRAINT "payment_profiles_approval_fields_consistent" CHECK (("status" = 'DRAFT' AND "approved_by" IS NULL AND "approved_at" IS NULL) OR ("status" IN ('APPROVED', 'RETIRED') AND "approved_by" IS NOT NULL AND "approved_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "payment_profiles_logical_revision_unique" ON "payment_profiles" ("property_id", "locale", "revision");
--> statement-breakpoint
CREATE INDEX "payment_profiles_effective_idx" ON "payment_profiles" ("property_id", "locale", "status", "effective_from", "effective_to");
--> statement-breakpoint
ALTER TABLE "payment_profiles"
  ADD CONSTRAINT "payment_profiles_approved_window_excl"
  EXCLUDE USING gist (
    "property_id" WITH =,
    "locale" WITH =,
    daterange("effective_from", "effective_to", '[)') WITH &&
  ) WHERE ("status" = 'APPROVED');
--> statement-breakpoint
REVOKE ALL ON TABLE "payment_profiles" FROM PUBLIC;
--> statement-breakpoint

CREATE TABLE "signatures" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" text NOT NULL,
  "display_name" text NOT NULL,
  "title" text NOT NULL,
  "phone" text,
  "email" text,
  "body" text NOT NULL,
  CONSTRAINT "signatures_user_fk" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE,
  CONSTRAINT "signatures_user_unique" UNIQUE ("user_id")
);
--> statement-breakpoint
CREATE TABLE "favorites" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" text NOT NULL,
  "property_id" uuid NOT NULL,
  "locale" text NOT NULL,
  "label" text NOT NULL,
  "topic_keys" text[] DEFAULT ARRAY[]::text[] NOT NULL,
  CONSTRAINT "favorites_user_fk" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE,
  CONSTRAINT "favorites_property_fk" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT,
  CONSTRAINT "favorites_locale_not_blank" CHECK (btrim("locale") <> ''),
  CONSTRAINT "favorites_label_not_blank" CHECK (btrim("label") <> ''),
  CONSTRAINT "favorites_topic_count_bounded" CHECK (cardinality("topic_keys") <= 100 AND array_position("topic_keys", '') IS NULL AND array_position("topic_keys", NULL::text) IS NULL)
);
--> statement-breakpoint
CREATE INDEX "favorites_user_property_idx" ON "favorites" ("user_id", "property_id");
--> statement-breakpoint
CREATE TABLE "audit_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "actor_id" text,
  "action" text NOT NULL,
  "entity_type" text NOT NULL,
  "entity_id" text,
  "revision" integer,
  "occurred_at" timestamptz DEFAULT now() NOT NULL,
  "outcome" audit_outcome NOT NULL,
  "source" audit_source NOT NULL,
  "changed_fields" text[] DEFAULT ARRAY[]::text[] NOT NULL,
  CONSTRAINT "audit_events_actor_fk" FOREIGN KEY ("actor_id") REFERENCES "user"("id") ON DELETE SET NULL,
  CONSTRAINT "audit_events_action_not_blank" CHECK (btrim("action") <> ''),
  CONSTRAINT "audit_events_entity_type_not_blank" CHECK (btrim("entity_type") <> ''),
  CONSTRAINT "audit_events_revision_positive" CHECK ("revision" IS NULL OR "revision" > 0),
  CONSTRAINT "audit_events_changed_fields_allowlist" CHECK ("changed_fields" <@ ARRAY['status', 'body', 'conditions', 'included_text', 'subject_template', 'body_template', 'required_fields', 'details', 'active', 'display_name_vi', 'display_name_en', 'label_vi', 'label_en', 'normalized_alias', 'effective_from', 'effective_to']::text[])
);
--> statement-breakpoint
CREATE INDEX "audit_events_entity_time_idx" ON "audit_events" ("entity_type", "entity_id", "occurred_at");
--> statement-breakpoint
CREATE INDEX "audit_events_actor_time_idx" ON "audit_events" ("actor_id", "occurred_at");
--> statement-breakpoint

CREATE FUNCTION brt_reject_approved_revision_mutation() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('APPROVED', 'RETIRED') THEN
      RAISE EXCEPTION 'approved revisions cannot be deleted';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status = 'RETIRED' THEN
    RAISE EXCEPTION 'retired revisions are immutable';
  END IF;

  IF OLD.status = 'APPROVED' THEN
    IF NEW.status = 'RETIRED' AND (to_jsonb(NEW) - 'status') = (to_jsonb(OLD) - 'status') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'approved revisions are immutable';
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "content_revisions_immutable_approved"
  BEFORE UPDATE OR DELETE ON "content_revisions"
  FOR EACH ROW EXECUTE FUNCTION brt_reject_approved_revision_mutation();
--> statement-breakpoint
CREATE TRIGGER "service_rate_revisions_immutable_approved"
  BEFORE UPDATE OR DELETE ON "service_rate_revisions"
  FOR EACH ROW EXECUTE FUNCTION brt_reject_approved_revision_mutation();
--> statement-breakpoint
CREATE TRIGGER "templates_immutable_approved"
  BEFORE UPDATE OR DELETE ON "templates"
  FOR EACH ROW EXECUTE FUNCTION brt_reject_approved_revision_mutation();
--> statement-breakpoint
CREATE TRIGGER "payment_profiles_immutable_approved"
  BEFORE UPDATE OR DELETE ON "payment_profiles"
  FOR EACH ROW EXECUTE FUNCTION brt_reject_approved_revision_mutation();
