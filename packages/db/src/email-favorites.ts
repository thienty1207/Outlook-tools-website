import { and, asc, desc, eq } from "drizzle-orm";
import type { EmailFavoriteCreate, EmailFavoriteListQuery } from "@brt/contracts";
import type { AppDatabase } from "./client";
import { emailFavoriteTopics, emailFavorites } from "./schema/email";

export type EmailFavoritesErrorCode = "NOT_FOUND" | "CONFLICT" | "INVALID_INPUT";

export class EmailFavoritesError extends Error {
  constructor(readonly code: EmailFavoritesErrorCode) {
    super(code);
    this.name = "EmailFavoritesError";
  }
}

export interface EmailFavoriteMetadata {
  id: string;
  propertyId: string;
  locale: "vi" | "en";
  label: string;
  topicIds: string[];
  createdAt: string;
}

export interface EmailFavoritesService {
  listFavorites(ownerId: string, query?: EmailFavoriteListQuery): Promise<EmailFavoriteMetadata[]>;
  createFavorite(ownerId: string, input: EmailFavoriteCreate): Promise<EmailFavoriteMetadata>;
  getFavoriteOwnerId(id: string): Promise<string | null>;
  deleteFavorite(id: string, ownerId: string): Promise<boolean>;
}

function databaseCode(error: unknown): string | undefined {
  const seen = new Set<object>();
  let current = error;
  let generic: string | undefined;
  while (typeof current === "object" && current !== null && !seen.has(current)) {
    seen.add(current);
    if ("errno" in current && typeof current.errno === "string") return current.errno;
    if ("code" in current && typeof current.code === "string") {
      if (/^[0-9A-Z]{5}$/.test(current.code)) return current.code;
      generic ??= current.code;
    }
    current = "cause" in current ? current.cause : undefined;
  }
  return generic;
}

function mapDatabaseError(error: unknown): never {
  if (error instanceof EmailFavoritesError) throw error;
  const code = databaseCode(error);
  if (["23P01", "23505"].includes(code ?? "")) throw new EmailFavoritesError("CONFLICT");
  if (["23503", "23514", "22P02"].includes(code ?? "")) throw new EmailFavoritesError("INVALID_INPUT");
  throw error;
}

async function loadTopicIds(db: AppDatabase, favoriteId: string): Promise<string[]> {
  const rows = await db.select({ topicId: emailFavoriteTopics.topicId })
    .from(emailFavoriteTopics)
    .where(eq(emailFavoriteTopics.favoriteId, favoriteId))
    .orderBy(asc(emailFavoriteTopics.position));
  return rows.map((row) => row.topicId);
}

export function createEmailFavoritesService(db: AppDatabase): EmailFavoritesService {
  return {
    async listFavorites(ownerId, query = {}) {
      const rows = await db.select().from(emailFavorites).where(and(
        eq(emailFavorites.ownerId, ownerId),
        query.propertyId ? eq(emailFavorites.propertyId, query.propertyId) : undefined,
        query.locale ? eq(emailFavorites.locale, query.locale) : undefined,
      )).orderBy(desc(emailFavorites.createdAt), asc(emailFavorites.label), asc(emailFavorites.id));
      const items: EmailFavoriteMetadata[] = [];
      for (const row of rows) {
        items.push({
          id: row.id,
          propertyId: row.propertyId,
          locale: row.locale as "vi" | "en",
          label: row.label,
          topicIds: await loadTopicIds(db, row.id),
          createdAt: row.createdAt.toISOString(),
        });
      }
      return items;
    },

    async createFavorite(ownerId, input) {
      try {
        const created = await db.transaction(async (tx) => {
          const [row] = await tx.insert(emailFavorites).values({
            ownerId,
            propertyId: input.propertyId,
            locale: input.locale,
            label: input.label,
          }).returning();
          if (!row) throw new EmailFavoritesError("INVALID_INPUT");
          await tx.insert(emailFavoriteTopics).values(input.topicIds.map((topicId, position) => ({
            favoriteId: row.id,
            propertyId: input.propertyId,
            topicId,
            position,
          })));
          return row;
        });
        return {
          id: created.id,
          propertyId: created.propertyId,
          locale: created.locale as "vi" | "en",
          label: created.label,
          topicIds: [...input.topicIds],
          createdAt: created.createdAt.toISOString(),
        };
      } catch (error) {
        mapDatabaseError(error);
      }
    },

    async getFavoriteOwnerId(id) {
      const [row] = await db.select({ ownerId: emailFavorites.ownerId })
        .from(emailFavorites).where(eq(emailFavorites.id, id)).limit(1);
      return row?.ownerId ?? null;
    },

    async deleteFavorite(id, ownerId) {
      const rows = await db.delete(emailFavorites).where(and(
        eq(emailFavorites.id, id),
        eq(emailFavorites.ownerId, ownerId),
      )).returning({ id: emailFavorites.id });
      return rows.length > 0;
    },
  };
}
