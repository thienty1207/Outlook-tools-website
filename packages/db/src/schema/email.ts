import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { knowledgeTopics, properties } from "./business";
import { user } from "./auth";

export const emailFavorites = pgTable(
  "email_favorites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    propertyId: uuid("property_id").notNull(),
    locale: text("locale").notNull(),
    label: text("label").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "email_favorites_owner_fk",
      columns: [table.ownerId],
      foreignColumns: [user.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "email_favorites_property_fk",
      columns: [table.propertyId],
      foreignColumns: [properties.id],
    }).onDelete("restrict"),
    uniqueIndex("email_favorites_id_property_unique").on(table.id, table.propertyId),
    index("email_favorites_owner_created_idx").on(table.ownerId, table.createdAt, table.id),
    check("email_favorites_locale_valid", sql`${table.locale} IN ('vi', 'en')`),
    check("email_favorites_label_not_blank", sql`char_length(btrim(${table.label})) BETWEEN 1 AND 120`),
  ],
);

export const emailFavoriteTopics = pgTable(
  "email_favorite_topics",
  {
    favoriteId: uuid("favorite_id").notNull(),
    propertyId: uuid("property_id").notNull(),
    topicId: uuid("topic_id").notNull(),
    position: integer("position").notNull(),
  },
  (table) => [
    foreignKey({
      name: "email_favorite_topics_favorite_fk",
      columns: [table.favoriteId, table.propertyId],
      foreignColumns: [emailFavorites.id, emailFavorites.propertyId],
    }).onDelete("cascade"),
    foreignKey({
      name: "email_favorite_topics_topic_fk",
      columns: [table.propertyId, table.topicId],
      foreignColumns: [knowledgeTopics.propertyId, knowledgeTopics.id],
    }).onDelete("restrict"),
    primaryKey({ name: "email_favorite_topics_pk", columns: [table.favoriteId, table.topicId] }),
    uniqueIndex("email_favorite_topics_position_unique").on(table.favoriteId, table.position),
    index("email_favorite_topics_property_topic_idx").on(table.propertyId, table.topicId),
    check("email_favorite_topics_position_valid", sql`${table.position} BETWEEN 0 AND 19`),
  ],
);
