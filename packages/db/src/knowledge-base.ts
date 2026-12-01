import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  lte,
  or,
  sql,
} from "drizzle-orm";
import {
  kbPolicyConditionsSchema,
  type KbAliasesByLocale,
  type KbPropertyCreate,
  type KbRevisionCreate,
  type KbRevisionListQuery,
  type KbRevisionPatch,
  type KbServiceCodeAliases,
  type KbTopicsQuery,
  type KbSearchQuery,
} from "@brt/contracts";
import { normalizeAlias, searchKnowledgeBase, type KnowledgeSearchCandidate } from "@brt/domain";
import type { AppDatabase } from "./client";
import {
  aliases,
  auditEvents,
  contentRevisionAliases,
  contentRevisions,
  knowledgeTopics,
  properties,
  serviceCodes,
} from "./schema/business";
import { user } from "./schema/auth";

export type KnowledgeBaseErrorCode = "NOT_FOUND" | "CONFLICT" | "INVALID_CONDITIONS";

export class KnowledgeBaseError extends Error {
  constructor(readonly code: KnowledgeBaseErrorCode) {
    super(code);
    this.name = "KnowledgeBaseError";
  }
}

type DatabaseExecutor = Pick<AppDatabase, "insert" | "select" | "update" | "delete">;

type AuditInput = {
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  revision?: number;
  changedFields?: string[];
  reason?: string | null;
};

export interface KnowledgeBaseProperty {
  id: string;
  code: string;
  name: string;
}

export interface KnowledgeBaseAuditMetadata {
  actorId: string | null;
  actorName: string | null;
  occurredAt: string | null;
  reason: string | null;
}

export interface KnowledgeBaseRevision {
  id: string;
  propertyId: string;
  topicKey: string;
  locale: string;
  label: string;
  contentType: "INFO" | "POLICY";
  body: string;
  conditions: Record<string, unknown>;
  effectiveFrom: string;
  effectiveTo: string | null;
  status: "DRAFT" | "APPROVED" | "RETIRED";
  revision: number;
  aliases?: string[];
  approval?: KnowledgeBaseAuditMetadata | null;
  retirement?: KnowledgeBaseAuditMetadata | null;
}

export interface KnowledgeBaseApprovedTopic {
  topicId: string;
  topicKey: string;
  revisionId: string;
  revision: number;
  label: string;
  contentType: "INFO" | "POLICY";
  body: string;
  conditions: Record<string, unknown>;
  effectiveFrom: string;
  effectiveTo: string | null;
  aliases: string[];
}

export interface KnowledgeBaseServiceCode {
  id: string;
  code: string;
  label: string;
  active: boolean;
  aliases: string[];
}

function postgresCode(error: unknown): string | undefined {
  const seen = new Set<object>();
  let current = error;
  let genericCode: string | undefined;
  while (typeof current === "object" && current !== null && !seen.has(current)) {
    seen.add(current);
    if ("errno" in current && typeof current.errno === "string") return current.errno;
    if ("code" in current && typeof current.code === "string") {
      if (/^[0-9A-Z]{5}$/.test(current.code)) return current.code;
      genericCode ??= current.code;
    }
    current = "cause" in current ? current.cause : undefined;
  }
  return genericCode;
}

async function mapDatabaseConflict<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof KnowledgeBaseError) throw error;
    if (["23P01", "23505"].includes(postgresCode(error) ?? "")) {
      throw new KnowledgeBaseError("CONFLICT");
    }
    throw error;
  }
}

async function recordAudit(executor: DatabaseExecutor, input: AuditInput): Promise<void> {
  await executor.insert(auditEvents).values({
    actorId: input.actorId,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    revision: input.revision ?? null,
    outcome: "SUCCESS",
    source: "ADMIN_UI",
    changedFields: input.changedFields ?? [],
    reason: input.reason ?? null,
  });
}

function aliasesForLocale(aliasesByLocale: KbAliasesByLocale | undefined, locale: "vi" | "en") {
  const values = aliasesByLocale?.[locale];
  return values?.map(normalizeAlias).filter(Boolean);
}

async function replaceRevisionAliases(
  executor: DatabaseExecutor,
  revisionId: string,
  aliasesByLocale: KbAliasesByLocale,
): Promise<void> {
  for (const locale of ["vi", "en"] as const) {
    const normalizedAliases = aliasesForLocale(aliasesByLocale, locale);
    if (!normalizedAliases) continue;
    await executor.delete(contentRevisionAliases).where(and(
      eq(contentRevisionAliases.contentRevisionId, revisionId),
      eq(contentRevisionAliases.locale, locale),
    ));
    await executor.insert(contentRevisionAliases).values({
      contentRevisionId: revisionId,
      locale,
      normalizedAliases,
    });
  }
}

async function loadRevisionAliases(
  executor: DatabaseExecutor,
  locale: "vi" | "en",
  revisionIds: string[],
): Promise<Map<string, string[]>> {
  if (revisionIds.length === 0) return new Map();
  const rows = await executor.select({
    revisionId: contentRevisionAliases.contentRevisionId,
    aliases: contentRevisionAliases.normalizedAliases,
  }).from(contentRevisionAliases).where(and(
    eq(contentRevisionAliases.locale, locale),
    inArray(contentRevisionAliases.contentRevisionId, revisionIds),
  ));
  return new Map(rows.map((row) => [row.revisionId, row.aliases]));
}

export interface KnowledgeBaseService {
  listProperties(): Promise<KnowledgeBaseProperty[]>;
  createProperty(input: KbPropertyCreate, actorId: string): Promise<KnowledgeBaseProperty>;
  listApprovedTopics(query: KbTopicsQuery): Promise<{ items: KnowledgeBaseApprovedTopic[]; page: number; limit: number; total: number }>;
  searchApprovedTopics(query: KbSearchQuery): Promise<{ items: Array<ReturnType<typeof searchKnowledgeBase>[number]>; page: number; limit: number; total: number }>;
  listRevisions(query: KbRevisionListQuery): Promise<{ items: KnowledgeBaseRevision[]; page: number; limit: number; total: number }>;
  listServiceCodesWithAliases(query: { propertyId: string; locale: "vi" | "en" }): Promise<{ items: KnowledgeBaseServiceCode[] }>;
  replaceServiceCodeAliases(id: string, input: KbServiceCodeAliases, actorId: string): Promise<void>;
  createDraft(input: KbRevisionCreate, actorId: string): Promise<KnowledgeBaseRevision>;
  updateDraft(id: string, input: KbRevisionPatch, actorId: string): Promise<KnowledgeBaseRevision>;
  approveDraft(id: string, reason: string, actorId: string): Promise<Pick<KnowledgeBaseRevision, "id" | "topicKey" | "locale" | "status" | "revision">>;
  retireRevision(id: string, reason: string, actorId: string): Promise<void>;
}

export function createKnowledgeBaseService(db: AppDatabase): KnowledgeBaseService {
  return {
    async listProperties() {
      return db.select({ id: properties.id, code: properties.code, name: properties.name })
        .from(properties)
        .where(eq(properties.active, true))
        .orderBy(asc(properties.name));
    },

    async createProperty(input: KbPropertyCreate, actorId: string) {
      return mapDatabaseConflict(() => db.transaction(async (tx) => {
        const [property] = await tx.insert(properties).values({ code: input.code, name: input.name }).returning({
          id: properties.id,
          code: properties.code,
          name: properties.name,
        });
        if (!property) throw new Error("Property insert did not return a record.");
        await recordAudit(tx, {
          actorId,
          action: "KB_PROPERTY_CREATED",
          entityType: "PROPERTY",
          entityId: property.id,
          changedFields: ["code", "name"],
        });
        return property;
      }));
    },

    async listApprovedTopics(query) {
      const window = and(
        eq(contentRevisions.propertyId, query.propertyId),
        eq(contentRevisions.locale, query.locale),
        eq(contentRevisions.status, "APPROVED"),
        lte(contentRevisions.effectiveFrom, query.asOf),
        or(isNull(contentRevisions.effectiveTo), gt(contentRevisions.effectiveTo, query.asOf)),
      );
      const [totalRow] = await db.select({ count: sql<number>`count(*)::int` })
        .from(contentRevisions).where(window);
      const rows = await db.select({
        topicId: knowledgeTopics.id,
        topicKey: contentRevisions.topicKey,
        revisionId: contentRevisions.id,
        revision: contentRevisions.revision,
        label: contentRevisions.label,
        contentType: contentRevisions.contentType,
        body: contentRevisions.body,
        conditions: contentRevisions.conditions,
        effectiveFrom: contentRevisions.effectiveFrom,
        effectiveTo: contentRevisions.effectiveTo,
      }).from(contentRevisions)
        .innerJoin(knowledgeTopics, and(
          eq(knowledgeTopics.propertyId, contentRevisions.propertyId),
          eq(knowledgeTopics.topicKey, contentRevisions.topicKey),
        ))
        .where(window)
        .orderBy(asc(contentRevisions.topicKey))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);
      const aliasGroups = await loadRevisionAliases(db, query.locale, rows.map((row) => row.revisionId));
      return {
        items: rows.map((row) => ({ ...row, aliases: aliasGroups.get(row.revisionId) ?? [] })),
        page: query.page,
        limit: query.limit,
        total: Number(totalRow?.count ?? 0),
      };
    },

    async searchApprovedTopics(query) {
      const window = and(
        eq(contentRevisions.propertyId, query.propertyId),
        eq(contentRevisions.locale, query.locale),
        eq(contentRevisions.status, "APPROVED"),
        lte(contentRevisions.effectiveFrom, query.asOf),
        or(isNull(contentRevisions.effectiveTo), gt(contentRevisions.effectiveTo, query.asOf)),
      );
      const topicRows = await db.select({
        topicId: knowledgeTopics.id,
        topicKey: contentRevisions.topicKey,
        revisionId: contentRevisions.id,
        label: contentRevisions.label,
      }).from(contentRevisions)
        .innerJoin(knowledgeTopics, and(
          eq(knowledgeTopics.propertyId, contentRevisions.propertyId),
          eq(knowledgeTopics.topicKey, contentRevisions.topicKey),
        ))
        .where(window)
        .orderBy(asc(contentRevisions.topicKey));
      const aliasGroups = await loadRevisionAliases(db, query.locale, topicRows.map((row) => row.revisionId));
      const topicCandidates: KnowledgeSearchCandidate[] = topicRows.map((row) => ({
        targetType: "TOPIC",
        key: row.topicKey,
        topicKey: row.topicKey,
        topicId: row.topicId,
        label: row.label,
        revisionId: row.revisionId,
        aliases: aliasGroups.get(row.revisionId) ?? [],
      }));
      const serviceRows = await db.select({
        id: serviceCodes.id,
        code: serviceCodes.code,
        label: query.locale === "vi" ? serviceCodes.labelVi : serviceCodes.labelEn,
      }).from(serviceCodes).where(and(
        eq(serviceCodes.propertyId, query.propertyId),
        eq(serviceCodes.active, true),
      ));
      const serviceIds = serviceRows.map((row) => row.id);
      const serviceAliasRows = serviceIds.length === 0
        ? []
        : await db.select({ serviceCodeId: aliases.serviceCodeId, alias: aliases.normalizedAlias })
          .from(aliases).where(and(
            eq(aliases.propertyId, query.propertyId),
            eq(aliases.locale, query.locale),
            eq(aliases.targetType, "SERVICE_CODE"),
            inArray(aliases.serviceCodeId, serviceIds),
          ));
      const serviceAliasGroups = new Map<string, string[]>();
      for (const row of serviceAliasRows) {
        if (!row.serviceCodeId) continue;
        const current = serviceAliasGroups.get(row.serviceCodeId) ?? [];
        current.push(row.alias);
        serviceAliasGroups.set(row.serviceCodeId, current);
      }
      const serviceCandidates: KnowledgeSearchCandidate[] = serviceRows.map((row) => ({
        targetType: "SERVICE_CODE",
        key: row.code,
        serviceCodeId: row.id,
        label: row.label,
        revisionId: null,
        aliases: serviceAliasGroups.get(row.id) ?? [],
      }));
      const results = searchKnowledgeBase(query.q, [...topicCandidates, ...serviceCandidates]);
      const start = (query.page - 1) * query.limit;
      return {
        items: results.slice(start, start + query.limit),
        page: query.page,
        limit: query.limit,
        total: results.length,
      };
    },

    async listRevisions(query) {
      const filters = [eq(contentRevisions.propertyId, query.propertyId), eq(contentRevisions.locale, query.locale)];
      if (query.topicKey) filters.push(eq(contentRevisions.topicKey, query.topicKey));
      if (query.status) filters.push(eq(contentRevisions.status, query.status));
      const where = and(...filters);
      const [totalRow] = await db.select({ count: sql<number>`count(*)::int` })
        .from(contentRevisions).where(where);
      const rows = await db.select().from(contentRevisions)
        .where(where)
        .orderBy(desc(contentRevisions.revision), asc(contentRevisions.topicKey))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);
      const rowIds = rows.map((row) => row.id);
      const audits = rowIds.length === 0
        ? []
        : await db.select({
          entityId: auditEvents.entityId,
          action: auditEvents.action,
          actorId: auditEvents.actorId,
          actorName: user.name,
          occurredAt: auditEvents.occurredAt,
          reason: auditEvents.reason,
        }).from(auditEvents)
          .leftJoin(user, eq(user.id, auditEvents.actorId))
          .where(and(
            eq(auditEvents.entityType, "CONTENT_REVISION"),
            inArray(auditEvents.entityId, rowIds),
          ));
      const auditById = new Map<string, typeof audits>();
      for (const audit of audits) {
        if (!audit.entityId) continue;
        const current = auditById.get(audit.entityId) ?? [];
        current.push(audit);
        auditById.set(audit.entityId, current);
      }
      const aliasesByRevision = await loadRevisionAliases(db, query.locale, rowIds);
      return {
        items: rows.map((row) => {
          const auditRows = auditById.get(row.id) ?? [];
          const auditRecord = (action: string) => {
            const entry = auditRows.find((candidate) => candidate.action === action);
            return entry ? {
              actorId: entry.actorId,
              actorName: entry.actorName,
              occurredAt: entry.occurredAt?.toISOString() ?? null,
              reason: entry.reason,
            } : null;
          };
          return {
            id: row.id,
            propertyId: row.propertyId,
            topicKey: row.topicKey,
            locale: row.locale,
            label: row.label,
            contentType: row.contentType,
            body: row.body,
            conditions: row.conditions,
            effectiveFrom: row.effectiveFrom,
            effectiveTo: row.effectiveTo,
            status: row.status,
            revision: row.revision,
            aliases: aliasesByRevision.get(row.id) ?? [],
            approval: auditRecord("KB_REVISION_APPROVED"),
            retirement: auditRecord("KB_REVISION_RETIRED"),
          };
        }),
        page: query.page,
        limit: query.limit,
        total: Number(totalRow?.count ?? 0),
      };
    },

    async listServiceCodesWithAliases(query) {
      const rows = await db.select({
        id: serviceCodes.id,
        code: serviceCodes.code,
        label: query.locale === "vi" ? serviceCodes.labelVi : serviceCodes.labelEn,
        active: serviceCodes.active,
      }).from(serviceCodes).where(and(
        eq(serviceCodes.propertyId, query.propertyId),
        eq(serviceCodes.active, true),
      )).orderBy(asc(serviceCodes.code));
      const ids = rows.map((row) => row.id);
      const aliasRows = ids.length === 0
        ? []
        : await db.select({ serviceCodeId: aliases.serviceCodeId, alias: aliases.normalizedAlias })
          .from(aliases).where(and(
            eq(aliases.propertyId, query.propertyId),
            eq(aliases.locale, query.locale),
            eq(aliases.targetType, "SERVICE_CODE"),
            inArray(aliases.serviceCodeId, ids),
          ));
      const grouped = new Map<string, string[]>();
      for (const row of aliasRows) {
        if (!row.serviceCodeId) continue;
        const current = grouped.get(row.serviceCodeId) ?? [];
        current.push(row.alias);
        grouped.set(row.serviceCodeId, current);
      }
      return { items: rows.map((row) => ({ ...row, aliases: grouped.get(row.id) ?? [] })) };
    },

    async replaceServiceCodeAliases(id, input, actorId) {
      await mapDatabaseConflict(() => db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('kb-service-alias:' || ${id} || ':' || ${input.locale}, 0))`);
        const [service] = await tx.select({ id: serviceCodes.id, propertyId: serviceCodes.propertyId })
          .from(serviceCodes).where(and(eq(serviceCodes.id, id), eq(serviceCodes.active, true))).limit(1);
        if (!service) throw new KnowledgeBaseError("NOT_FOUND");
        await tx.delete(aliases).where(and(
          eq(aliases.propertyId, service.propertyId),
          eq(aliases.serviceCodeId, id),
          eq(aliases.targetType, "SERVICE_CODE"),
          eq(aliases.locale, input.locale),
        ));
        if (input.aliases.length > 0) {
          await tx.insert(aliases).values(input.aliases.map((value) => ({
            propertyId: service.propertyId,
            serviceCodeId: id,
            targetType: "SERVICE_CODE" as const,
            locale: input.locale,
            normalizedAlias: normalizeAlias(value),
          })));
        }
        await recordAudit(tx, {
          actorId,
          action: "KB_SERVICE_ALIASES_REPLACED",
          entityType: "SERVICE_CODE",
          entityId: id,
          changedFields: ["normalized_alias"],
        });
      }));
    },

    async createDraft(input, actorId) {
      return mapDatabaseConflict(() => db.transaction(async (tx) => {
        const [property] = await tx.select({ id: properties.id }).from(properties)
          .where(and(eq(properties.id, input.propertyId), eq(properties.active, true))).limit(1);
        if (!property) throw new KnowledgeBaseError("NOT_FOUND");

        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${input.propertyId} || ':' || ${input.topicKey} || ':' || ${input.locale}, 0))`);
        await tx.insert(knowledgeTopics).values({ propertyId: input.propertyId, topicKey: input.topicKey })
          .onConflictDoNothing();
        const [topic] = await tx.select({ id: knowledgeTopics.id }).from(knowledgeTopics)
          .where(and(
            eq(knowledgeTopics.propertyId, input.propertyId),
            eq(knowledgeTopics.topicKey, input.topicKey),
          )).limit(1);
        if (!topic) throw new Error("Knowledge topic could not be locked.");
        const [revisionCount] = await tx.select({
          nextRevision: sql<number>`coalesce(max(${contentRevisions.revision}), 0) + 1`,
        }).from(contentRevisions).where(and(
          eq(contentRevisions.propertyId, input.propertyId),
          eq(contentRevisions.topicKey, input.topicKey),
          eq(contentRevisions.locale, input.locale),
        ));
        const revision = Number(revisionCount?.nextRevision ?? 1);
        const [draft] = await tx.insert(contentRevisions).values({
          propertyId: input.propertyId,
          topicKey: input.topicKey,
          locale: input.locale,
          label: input.label,
          contentType: input.contentType,
          body: input.body,
          conditions: sql`${input.conditions}::jsonb`,
          effectiveFrom: input.effectiveFrom,
          effectiveTo: input.effectiveTo ?? null,
          status: "DRAFT",
          revision,
        }).returning();
        if (!draft) throw new Error("Draft revision was not returned.");
        if (input.aliasesByLocale) await replaceRevisionAliases(tx, draft.id, input.aliasesByLocale);
        await recordAudit(tx, {
          actorId,
          action: "KB_REVISION_CREATED",
          entityType: "CONTENT_REVISION",
          entityId: draft.id,
          revision,
          changedFields: ["topic_key", "locale", "label", "content_type", "body", "conditions", "effective_from", "effective_to"],
        });
        return {
          id: draft.id,
          propertyId: draft.propertyId,
          topicKey: draft.topicKey,
          locale: draft.locale,
          label: draft.label,
          contentType: draft.contentType,
          body: draft.body,
          conditions: draft.conditions,
          effectiveFrom: draft.effectiveFrom,
          effectiveTo: draft.effectiveTo,
          status: draft.status,
          revision: draft.revision,
        };
      }));
    },

    async updateDraft(id, input, actorId) {
      return mapDatabaseConflict(() => db.transaction(async (tx) => {
        const [draft] = await tx.select().from(contentRevisions)
          .where(eq(contentRevisions.id, id)).limit(1).for("update");
        if (!draft) throw new KnowledgeBaseError("NOT_FOUND");
        if (draft.status !== "DRAFT") throw new KnowledgeBaseError("CONFLICT");
        const changes: Record<string, unknown> = {};
        const changedFields: string[] = [];
        if (input.label !== undefined) { changes.label = input.label; changedFields.push("label"); }
        if (input.contentType !== undefined) { changes.contentType = input.contentType; changedFields.push("content_type"); }
        if (input.body !== undefined) { changes.body = input.body; changedFields.push("body"); }
        if (input.conditions !== undefined) {
          changes.conditions = sql`${input.conditions}::jsonb`;
          changedFields.push("conditions");
        }
        if (input.effectiveFrom !== undefined) { changes.effectiveFrom = input.effectiveFrom; changedFields.push("effective_from"); }
        if (input.effectiveTo !== undefined) { changes.effectiveTo = input.effectiveTo; changedFields.push("effective_to"); }
        const [updated] = Object.keys(changes).length > 0
          ? await tx.update(contentRevisions).set(changes)
            .where(and(eq(contentRevisions.id, id), eq(contentRevisions.status, "DRAFT")))
            .returning()
          : [draft];
        if (!updated) throw new KnowledgeBaseError("CONFLICT");
        if (input.aliasesByLocale) {
          await replaceRevisionAliases(tx, draft.id, input.aliasesByLocale);
          changedFields.push("aliases");
        }
        await recordAudit(tx, {
          actorId,
          action: "KB_REVISION_UPDATED",
          entityType: "CONTENT_REVISION",
          entityId: id,
          revision: draft.revision,
          changedFields,
        });
        return {
          id: updated.id,
          propertyId: updated.propertyId,
          topicKey: updated.topicKey,
          locale: updated.locale,
          label: updated.label,
          contentType: updated.contentType,
          body: updated.body,
          conditions: updated.conditions,
          effectiveFrom: updated.effectiveFrom,
          effectiveTo: updated.effectiveTo,
          status: updated.status,
          revision: updated.revision,
        };
      }));
    },

    async approveDraft(id, reason, actorId) {
      return mapDatabaseConflict(() => db.transaction(async (tx) => {
        const [draft] = await tx.select().from(contentRevisions)
          .where(eq(contentRevisions.id, id)).limit(1).for("update");
        if (!draft) throw new KnowledgeBaseError("NOT_FOUND");
        if (draft.status !== "DRAFT") throw new KnowledgeBaseError("CONFLICT");
        if (!kbPolicyConditionsSchema.safeParse(draft.conditions).success) {
          throw new KnowledgeBaseError("INVALID_CONDITIONS");
        }
        const [approved] = await tx.update(contentRevisions).set({
          status: "APPROVED",
          approvedBy: actorId,
          approvedAt: new Date(),
        }).where(and(eq(contentRevisions.id, id), eq(contentRevisions.status, "DRAFT"))).returning();
        if (!approved) throw new KnowledgeBaseError("CONFLICT");
        await recordAudit(tx, {
          actorId,
          action: "KB_REVISION_APPROVED",
          entityType: "CONTENT_REVISION",
          entityId: id,
          revision: draft.revision,
          changedFields: ["status"],
          reason,
        });
        return {
          id: approved.id,
          topicKey: approved.topicKey,
          locale: approved.locale,
          status: approved.status,
          revision: approved.revision,
        };
      }));
    },

    async retireRevision(id, reason, actorId) {
      await mapDatabaseConflict(() => db.transaction(async (tx) => {
        const [approved] = await tx.select().from(contentRevisions)
          .where(eq(contentRevisions.id, id)).limit(1).for("update");
        if (!approved) throw new KnowledgeBaseError("NOT_FOUND");
        if (approved.status !== "APPROVED") throw new KnowledgeBaseError("CONFLICT");
        await tx.update(contentRevisions).set({ status: "RETIRED" })
          .where(and(eq(contentRevisions.id, id), eq(contentRevisions.status, "APPROVED")));
        await recordAudit(tx, {
          actorId,
          action: "KB_REVISION_RETIRED",
          entityType: "CONTENT_REVISION",
          entityId: id,
          revision: approved.revision,
          changedFields: ["status"],
          reason,
        });
      }));
    },
  };
}
