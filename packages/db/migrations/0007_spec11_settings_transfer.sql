CREATE TABLE "settings_import_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"fingerprint" text NOT NULL,
	"actor_id" text NOT NULL,
	"counts" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "settings_import_batches_fingerprint_unique" UNIQUE ("fingerprint"),
	CONSTRAINT "settings_import_batches_fingerprint_valid" CHECK ("fingerprint" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "settings_import_batches_counts_object" CHECK (jsonb_typeof("counts") = 'object'),
	CONSTRAINT "settings_import_batches_actor_fk" FOREIGN KEY ("actor_id") REFERENCES "user"("id") ON DELETE RESTRICT
);
--> statement-breakpoint

CREATE INDEX "settings_import_batches_created_idx"
	ON "settings_import_batches" ("created_at" DESC, "id");
