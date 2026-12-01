CREATE TABLE "email_favorites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"property_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"label" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_favorites_owner_fk" FOREIGN KEY ("owner_id") REFERENCES "user"("id") ON DELETE CASCADE,
	CONSTRAINT "email_favorites_property_fk" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT,
	CONSTRAINT "email_favorites_id_property_unique" UNIQUE ("id", "property_id"),
	CONSTRAINT "email_favorites_locale_valid" CHECK ("locale" IN ('vi', 'en')),
	CONSTRAINT "email_favorites_label_not_blank" CHECK (char_length(btrim("label")) BETWEEN 1 AND 120)
);
--> statement-breakpoint

CREATE INDEX "email_favorites_owner_created_idx"
	ON "email_favorites" USING btree ("owner_id", "created_at" DESC, "id");
--> statement-breakpoint

CREATE TABLE "email_favorite_topics" (
	"favorite_id" uuid NOT NULL,
	"property_id" uuid NOT NULL,
	"topic_id" uuid NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "email_favorite_topics_pk" PRIMARY KEY ("favorite_id", "topic_id"),
	CONSTRAINT "email_favorite_topics_favorite_fk" FOREIGN KEY ("favorite_id", "property_id")
		REFERENCES "email_favorites"("id", "property_id") ON DELETE CASCADE,
	CONSTRAINT "email_favorite_topics_topic_fk" FOREIGN KEY ("property_id", "topic_id")
		REFERENCES "knowledge_topics"("property_id", "id") ON DELETE RESTRICT,
	CONSTRAINT "email_favorite_topics_position_unique" UNIQUE ("favorite_id", "position"),
	CONSTRAINT "email_favorite_topics_position_valid" CHECK ("position" BETWEEN 0 AND 19)
);
--> statement-breakpoint

CREATE INDEX "email_favorite_topics_property_topic_idx"
	ON "email_favorite_topics" USING btree ("property_id", "topic_id");
