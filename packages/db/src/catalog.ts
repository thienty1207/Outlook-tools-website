import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  lt,
  lte,
  or,
  sql,
} from "drizzle-orm";
import {
  catalogAliasesSchema,
  catalogRateCreateSchema,
  catalogRatePatchSchema,
  catalogRoomCreateSchema,
  catalogRoomPatchSchema,
  catalogServiceCreateSchema,
  catalogServicePatchSchema,
  type CatalogAdminRoomListQuery,
  type CatalogAdminServiceListQuery,
  type CatalogAliases,
  type CatalogRateCreate,
  type CatalogRateListQuery,
  type CatalogRatePatch,
  type CatalogRoomCreate,
  type CatalogRoomListQuery,
  type CatalogRoomPatch,
  type CatalogServiceCreate,
  type CatalogServiceListQuery,
  type CatalogServicePatch,
} from "@brt/contracts";
import { normalizeAlias, resolveRateWindow, type CatalogRateCandidate } from "@brt/domain";
import type { AppDatabase } from "./client";
import {
  aliases,
  auditEvents,
  properties,
  roomTypes,
  serviceCodes,
  serviceRateRevisions,
} from "./schema/business";
import { user } from "./schema/auth";

export type CatalogErrorCode = "NOT_FOUND" | "CONFLICT" | "INVALID_INPUT";

export class CatalogError extends Error {
  constructor(readonly code: CatalogErrorCode) {
    super(code);
    this.name = "CatalogError";
  }
}

type DatabaseExecutor = Pick<AppDatabase, "select" | "insert" | "update" | "delete">;

interface AuditInput {
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  revision?: number;
  changedFields: string[];
  reason?: string;
}

export interface CatalogRoom {
  id: string;
  propertyId: string;
  code: string;
  label: string;
  active: boolean;
  aliases: string[];
}

export interface CatalogRate extends CatalogRateCandidate {
  status: "DRAFT" | "APPROVED" | "RETIRED";
  approvedBy: string | null;
}

export interface CatalogAuditMetadata {
  actorId: string | null;
  actorName: string | null;
  occurredAt: string | null;
  reason: string | null;
}

export interface CatalogRateRevision extends CatalogRate {
  propertyId: string;
  serviceCode: string;
  serviceLabel: string;
  approval: CatalogAuditMetadata | null;
  retirement: CatalogAuditMetadata | null;
}

export interface CatalogService {
  id: string;
  propertyId: string;
  code: string;
  label: string;
  aliases: string[];
  rateState: "effective" | "missing" | "conflict";
  rate: CatalogRateCandidate | null;
}

function databaseCode(error: unknown): string | undefined {
  const seen = new Set<object>();
  let current = error;
  let fallback: string | undefined;
  while (typeof current === "object" && current !== null && !seen.has(current)) {
    seen.add(current);
    if ("errno" in current && typeof current.errno === "string") return current.errno;
    if ("code" in current && typeof current.code === "string") {
      if (/^[0-9A-Z]{5}$/.test(current.code)) return current.code;
      fallback ??= current.code;
    }
    current = "cause" in current ? current.cause : undefined;
  }
  return fallback;
}

async function mapDatabaseConflict<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof CatalogError) throw error;
    if (["23P01", "23505"].includes(databaseCode(error) ?? "")) {
      throw new CatalogError("CONFLICT");
    }
    if (databaseCode(error) === "23514") throw new CatalogError("INVALID_INPUT");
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
    changedFields: input.changedFields,
    reason: input.reason ?? null,
  });
}

async function loadAliases(
  executor: DatabaseExecutor,
  propertyId: string,
  locale: "vi" | "en",
  targetType: "ROOM_TYPE" | "SERVICE_CODE",
  targetIds: string[],
): Promise<Map<string, string[]>> {
  if (targetIds.length === 0) return new Map();
  const targetId = targetType === "ROOM_TYPE" ? aliases.roomTypeId : aliases.serviceCodeId;
  const rows = await executor.select({ targetId, normalizedAlias: aliases.normalizedAlias })
    .from(aliases)
    .where(and(
      eq(aliases.propertyId, propertyId),
      eq(aliases.locale, locale),
      eq(aliases.targetType, targetType),
      inArray(targetId, targetIds),
    ))
    .orderBy(asc(aliases.normalizedAlias));
  const grouped = new Map<string, string[]>();
  for (const row of rows) {
    if (!row.targetId) continue;
    const current = grouped.get(row.targetId) ?? [];
    current.push(row.normalizedAlias);
    grouped.set(row.targetId, current);
  }
  return grouped;
}

function roomLabel(query: Pick<CatalogRoomListQuery, "locale">, row: typeof roomTypes.$inferSelect) {
  return query.locale === "vi" ? row.displayNameVi : row.displayNameEn;
}

function serviceLabel(query: Pick<CatalogServiceListQuery, "locale">, row: typeof serviceCodes.$inferSelect) {
  return query.locale === "vi" ? row.labelVi : row.labelEn;
}

function serializeRate(row: typeof serviceRateRevisions.$inferSelect): CatalogRate {
  return {
    id: row.id,
    revision: row.revision,
    amountVnd: row.amountVnd.toString(),
    unit: row.unit,
    includedText: row.includedText,
    policyReference: row.policyReference,
    effectiveFrom: row.effectiveFrom,
    effectiveTo: row.effectiveTo,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    status: row.status,
    approvedBy: row.approvedBy,
  };
}

export interface CatalogServiceApi {
  listBookingDictionaries(query: CatalogRoomListQuery): Promise<{
    propertyActive: boolean;
    rooms: Array<{ code: string; aliases: string[] }>;
    services: Array<{ code: string; aliases: string[] }>;
  }>;
  listRooms(query: CatalogRoomListQuery): Promise<{ items: CatalogRoom[] }>;
  listAdminRooms(query: CatalogAdminRoomListQuery): Promise<{ items: CatalogRoom[] }>;
  createRoom(input: CatalogRoomCreate, actorId: string): Promise<CatalogRoom>;
  updateRoom(id: string, input: CatalogRoomPatch, actorId: string): Promise<CatalogRoom>;
  deactivateRoom(id: string, actorId: string): Promise<void>;
  replaceRoomAliases(id: string, input: CatalogAliases, actorId: string): Promise<void>;
  listServices(query: CatalogServiceListQuery): Promise<{ items: CatalogService[] }>;
  listAdminServices(query: CatalogAdminServiceListQuery): Promise<{ items: Array<Omit<CatalogService, "rate" | "rateState"> & { active: boolean }> }>;
  createService(input: CatalogServiceCreate, actorId: string): Promise<{ id: string; propertyId: string; code: string; labelVi: string; labelEn: string; active: boolean }>;
  updateService(id: string, input: CatalogServicePatch, actorId: string): Promise<{ id: string; propertyId: string; code: string; labelVi: string; labelEn: string; active: boolean }>;
  deactivateService(id: string, actorId: string): Promise<void>;
  listRateRevisions(query: CatalogRateListQuery): Promise<{ items: CatalogRateRevision[]; page: number; limit: number; total: number }>;
  createRateDraft(input: CatalogRateCreate, actorId: string): Promise<CatalogRate>;
  updateRateDraft(id: string, input: CatalogRatePatch, actorId: string): Promise<CatalogRate>;
  approveRateDraft(id: string, reason: string, actorId: string): Promise<Pick<CatalogRate, "id" | "revision" | "status">>;
  retireRateRevision(id: string, reason: string, actorId: string): Promise<void>;
}

export function createCatalogService(db: AppDatabase): CatalogServiceApi {
  return {
    async listBookingDictionaries(query) {
      const [property] = await db.select({ id: properties.id }).from(properties)
        .where(and(eq(properties.id, query.propertyId), eq(properties.active, true))).limit(1);
      if (!property) return { propertyActive: false, rooms: [], services: [] };

      const roomRows = await db.select({ id: roomTypes.id, code: roomTypes.code }).from(roomTypes)
        .where(and(eq(roomTypes.propertyId, query.propertyId), eq(roomTypes.active, true)))
        .orderBy(asc(roomTypes.code));
      const serviceRows = await db.select({ id: serviceCodes.id, code: serviceCodes.code }).from(serviceCodes)
        .where(and(eq(serviceCodes.propertyId, query.propertyId), eq(serviceCodes.active, true)))
        .orderBy(asc(serviceCodes.code));
      const roomAliases = await loadAliases(db, query.propertyId, query.locale, "ROOM_TYPE", roomRows.map(({ id }) => id));
      const serviceAliases = await loadAliases(db, query.propertyId, query.locale, "SERVICE_CODE", serviceRows.map(({ id }) => id));
      return {
        propertyActive: true,
        rooms: roomRows.map((room) => ({ code: room.code, aliases: roomAliases.get(room.id) ?? [] })),
        services: serviceRows.map((service) => ({ code: service.code, aliases: serviceAliases.get(service.id) ?? [] })),
      };
    },

    async listRooms(query) {
      const rows = await db.select().from(roomTypes)
        .innerJoin(properties, eq(properties.id, roomTypes.propertyId))
        .where(and(
          eq(roomTypes.propertyId, query.propertyId),
          eq(roomTypes.active, true),
          eq(properties.active, true),
        ))
        .orderBy(asc(roomTypes.code));
      const roomRows = rows.map(({ room_types: room }) => room);
      const aliasGroups = await loadAliases(db, query.propertyId, query.locale, "ROOM_TYPE", roomRows.map(({ id }) => id));
      return {
        items: roomRows.map((row) => ({
          id: row.id,
          propertyId: row.propertyId,
          code: row.code,
          label: roomLabel(query, row),
          active: row.active,
          aliases: aliasGroups.get(row.id) ?? [],
        })),
      };
    },

    async listAdminRooms(query) {
      const rows = await db.select().from(roomTypes)
        .innerJoin(properties, eq(properties.id, roomTypes.propertyId))
        .where(and(
          eq(roomTypes.propertyId, query.propertyId),
          eq(properties.active, true),
          ...(query.includeInactive ? [] : [eq(roomTypes.active, true)]),
        ))
        .orderBy(asc(roomTypes.code));
      const roomRows = rows.map(({ room_types: room }) => room);
      const aliasGroups = await loadAliases(db, query.propertyId, query.locale, "ROOM_TYPE", roomRows.map(({ id }) => id));
      return {
        items: roomRows.map((row) => ({
          id: row.id,
          propertyId: row.propertyId,
          code: row.code,
          label: roomLabel(query, row),
          active: row.active,
          aliases: aliasGroups.get(row.id) ?? [],
        })),
      };
    },

    async createRoom(rawInput, actorId) {
      const input = catalogRoomCreateSchema.parse(rawInput);
      return mapDatabaseConflict(() => db.transaction(async (tx) => {
        const [property] = await tx.select({ id: properties.id }).from(properties)
          .where(and(eq(properties.id, input.propertyId), eq(properties.active, true))).limit(1);
        if (!property) throw new CatalogError("NOT_FOUND");
        const [room] = await tx.insert(roomTypes).values(input).returning();
        if (!room) throw new Error("Room type insert did not return a record.");
        await recordAudit(tx, {
          actorId,
          action: "ROOM_TYPE_CREATED",
          entityType: "ROOM_TYPE",
          entityId: room.id,
          changedFields: ["code", "display_name_vi", "display_name_en"],
        });
        return {
          id: room.id,
          propertyId: room.propertyId,
          code: room.code,
          label: room.displayNameEn,
          active: room.active,
          aliases: [],
        };
      }));
    },

    async updateRoom(id, rawInput, actorId) {
      const input = catalogRoomPatchSchema.parse(rawInput);
      return mapDatabaseConflict(() => db.transaction(async (tx) => {
        const [existing] = await tx.select().from(roomTypes).where(eq(roomTypes.id, id)).limit(1).for("update");
        if (!existing) throw new CatalogError("NOT_FOUND");
        if (!existing.active) throw new CatalogError("CONFLICT");
        const changes: Partial<typeof roomTypes.$inferInsert> = {};
        const fields: string[] = [];
        if (input.displayNameVi !== undefined) { changes.displayNameVi = input.displayNameVi; fields.push("display_name_vi"); }
        if (input.displayNameEn !== undefined) { changes.displayNameEn = input.displayNameEn; fields.push("display_name_en"); }
        const [room] = await tx.update(roomTypes).set(changes).where(eq(roomTypes.id, id)).returning();
        if (!room) throw new CatalogError("CONFLICT");
        await recordAudit(tx, {
          actorId,
          action: "ROOM_TYPE_UPDATED",
          entityType: "ROOM_TYPE",
          entityId: id,
          changedFields: fields,
        });
        return { id: room.id, propertyId: room.propertyId, code: room.code, label: room.displayNameEn, active: room.active, aliases: [] };
      }));
    },

    async deactivateRoom(id, actorId) {
      await mapDatabaseConflict(() => db.transaction(async (tx) => {
        const [room] = await tx.select().from(roomTypes).where(eq(roomTypes.id, id)).limit(1).for("update");
        if (!room) throw new CatalogError("NOT_FOUND");
        if (!room.active) throw new CatalogError("CONFLICT");
        await tx.update(roomTypes).set({ active: false }).where(eq(roomTypes.id, id));
        await recordAudit(tx, {
          actorId,
          action: "ROOM_TYPE_DEACTIVATED",
          entityType: "ROOM_TYPE",
          entityId: id,
          changedFields: ["active"],
        });
      }));
    },

    async replaceRoomAliases(id, rawInput, actorId) {
      const input = catalogAliasesSchema.parse(rawInput);
      await mapDatabaseConflict(() => db.transaction(async (tx) => {
        const [room] = await tx.select().from(roomTypes).where(eq(roomTypes.id, id)).limit(1).for("update");
        if (!room) throw new CatalogError("NOT_FOUND");
        if (!room.active) throw new CatalogError("CONFLICT");
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('catalog-room-alias:' || ${room.propertyId} || ':' || ${input.locale}, 0))`);
        const normalizedAliases = input.aliases.map(normalizeAlias);
        if (normalizedAliases.length > 0) {
          const duplicate = await tx.select({ id: aliases.id }).from(aliases).where(and(
            eq(aliases.propertyId, room.propertyId),
            eq(aliases.locale, input.locale),
            eq(aliases.targetType, "ROOM_TYPE"),
            inArray(aliases.normalizedAlias, normalizedAliases),
            sql`${aliases.roomTypeId} <> ${id}::uuid`,
          )).limit(1);
          if (duplicate.length > 0) throw new CatalogError("CONFLICT");
        }
        await tx.delete(aliases).where(and(
          eq(aliases.propertyId, room.propertyId),
          eq(aliases.roomTypeId, id),
          eq(aliases.targetType, "ROOM_TYPE"),
          eq(aliases.locale, input.locale),
        ));
        if (normalizedAliases.length > 0) {
          await tx.insert(aliases).values(normalizedAliases.map((normalizedAlias) => ({
            propertyId: room.propertyId,
            roomTypeId: id,
            targetType: "ROOM_TYPE" as const,
            locale: input.locale,
            normalizedAlias,
          })));
        }
        await recordAudit(tx, {
          actorId,
          action: "ROOM_TYPE_ALIASES_REPLACED",
          entityType: "ROOM_TYPE",
          entityId: id,
          changedFields: ["normalized_alias"],
        });
      }));
    },

    async listServices(query) {
      const serviceRows = await db.select().from(serviceCodes)
        .innerJoin(properties, eq(properties.id, serviceCodes.propertyId))
        .where(and(
          eq(serviceCodes.propertyId, query.propertyId),
          eq(serviceCodes.active, true),
          eq(properties.active, true),
        ))
        .orderBy(asc(serviceCodes.code));
      const services = serviceRows.map(({ service_codes: service }) => service);
      if (services.length === 0) return { items: [] };
      const serviceIds = services.map(({ id }) => id);
      const rateFilters = [
        inArray(serviceRateRevisions.serviceCodeId, serviceIds),
        eq(serviceRateRevisions.status, "APPROVED" as const),
      ];
      if (query.asOf) {
        rateFilters.push(lte(serviceRateRevisions.effectiveFrom, query.asOf));
        rateFilters.push(or(isNull(serviceRateRevisions.effectiveTo), gt(serviceRateRevisions.effectiveTo, query.asOf))!);
      } else if (query.stayFrom && query.stayTo) {
        rateFilters.push(lt(serviceRateRevisions.effectiveFrom, query.stayTo));
        rateFilters.push(or(isNull(serviceRateRevisions.effectiveTo), gt(serviceRateRevisions.effectiveTo, query.stayFrom))!);
      }
      const rateRows = await db.select().from(serviceRateRevisions).where(and(...rateFilters));
      const ratesByService = new Map<string, CatalogRateCandidate[]>();
      for (const row of rateRows) {
        const list = ratesByService.get(row.serviceCodeId) ?? [];
        list.push({
          id: row.id,
          revision: row.revision,
          amountVnd: row.amountVnd.toString(),
          unit: row.unit,
          includedText: row.includedText,
          policyReference: row.policyReference,
          effectiveFrom: row.effectiveFrom,
          effectiveTo: row.effectiveTo,
          approvedAt: row.approvedAt?.toISOString() ?? null,
        });
        ratesByService.set(row.serviceCodeId, list);
      }
      const aliasGroups = await loadAliases(db, query.propertyId, query.locale, "SERVICE_CODE", serviceIds);
      return {
        items: services.map((service) => {
          const resolution = resolveRateWindow(ratesByService.get(service.id) ?? [], query);
          return {
            id: service.id,
            propertyId: service.propertyId,
            code: service.code,
            label: serviceLabel(query, service),
            aliases: aliasGroups.get(service.id) ?? [],
            rateState: resolution.state,
            rate: resolution.rate,
          };
        }),
      };
    },

    async listAdminServices(query) {
      const rows = await db.select().from(serviceCodes)
        .innerJoin(properties, eq(properties.id, serviceCodes.propertyId))
        .where(and(
          eq(serviceCodes.propertyId, query.propertyId),
          eq(properties.active, true),
          ...(query.includeInactive ? [] : [eq(serviceCodes.active, true)]),
        ))
        .orderBy(asc(serviceCodes.code));
      const services = rows.map(({ service_codes: service }) => service);
      const aliasGroups = await loadAliases(db, query.propertyId, query.locale, "SERVICE_CODE", services.map(({ id }) => id));
      return {
        items: services.map((service) => ({
          id: service.id,
          propertyId: service.propertyId,
          code: service.code,
          label: serviceLabel(query, service),
          active: service.active,
          aliases: aliasGroups.get(service.id) ?? [],
        })),
      };
    },

    async createService(rawInput, actorId) {
      const input = catalogServiceCreateSchema.parse(rawInput);
      return mapDatabaseConflict(() => db.transaction(async (tx) => {
        const [property] = await tx.select({ id: properties.id }).from(properties)
          .where(and(eq(properties.id, input.propertyId), eq(properties.active, true))).limit(1);
        if (!property) throw new CatalogError("NOT_FOUND");
        const [service] = await tx.insert(serviceCodes).values(input).returning();
        if (!service) throw new Error("Service code insert did not return a record.");
        await recordAudit(tx, {
          actorId,
          action: "SERVICE_CODE_CREATED",
          entityType: "SERVICE_CODE",
          entityId: service.id,
          changedFields: ["code", "label_vi", "label_en"],
        });
        return service;
      }));
    },

    async updateService(id, rawInput, actorId) {
      const input = catalogServicePatchSchema.parse(rawInput);
      return mapDatabaseConflict(() => db.transaction(async (tx) => {
        const [existing] = await tx.select().from(serviceCodes).where(eq(serviceCodes.id, id)).limit(1).for("update");
        if (!existing) throw new CatalogError("NOT_FOUND");
        if (!existing.active) throw new CatalogError("CONFLICT");
        const changes: Partial<typeof serviceCodes.$inferInsert> = {};
        const fields: string[] = [];
        if (input.labelVi !== undefined) { changes.labelVi = input.labelVi; fields.push("label_vi"); }
        if (input.labelEn !== undefined) { changes.labelEn = input.labelEn; fields.push("label_en"); }
        const [service] = await tx.update(serviceCodes).set(changes).where(eq(serviceCodes.id, id)).returning();
        if (!service) throw new CatalogError("CONFLICT");
        await recordAudit(tx, {
          actorId,
          action: "SERVICE_CODE_UPDATED",
          entityType: "SERVICE_CODE",
          entityId: id,
          changedFields: fields,
        });
        return service;
      }));
    },

    async deactivateService(id, actorId) {
      await mapDatabaseConflict(() => db.transaction(async (tx) => {
        const [service] = await tx.select().from(serviceCodes).where(eq(serviceCodes.id, id)).limit(1).for("update");
        if (!service) throw new CatalogError("NOT_FOUND");
        if (!service.active) throw new CatalogError("CONFLICT");
        await tx.update(serviceCodes).set({ active: false }).where(eq(serviceCodes.id, id));
        await recordAudit(tx, {
          actorId,
          action: "SERVICE_CODE_DEACTIVATED",
          entityType: "SERVICE_CODE",
          entityId: id,
          changedFields: ["active"],
        });
      }));
    },

    async listRateRevisions(query) {
      const conditions = [eq(serviceCodes.propertyId, query.propertyId)];
      if (query.serviceCodeId) conditions.push(eq(serviceRateRevisions.serviceCodeId, query.serviceCodeId));
      if (query.status) conditions.push(eq(serviceRateRevisions.status, query.status));
      const where = and(...conditions);
      const [count] = await db.select({ count: sql<number>`count(*)::int` })
        .from(serviceRateRevisions)
        .innerJoin(serviceCodes, eq(serviceCodes.id, serviceRateRevisions.serviceCodeId))
        .where(where);
      const rows = await db.select({
        rate: serviceRateRevisions,
        propertyId: serviceCodes.propertyId,
        serviceCode: serviceCodes.code,
        labelEn: serviceCodes.labelEn,
      }).from(serviceRateRevisions)
        .innerJoin(serviceCodes, eq(serviceCodes.id, serviceRateRevisions.serviceCodeId))
        .where(where)
        .orderBy(desc(serviceRateRevisions.revision), asc(serviceCodes.code))
        .limit(query.limit)
        .offset((query.page - 1) * query.limit);
      const ids = rows.map(({ rate }) => rate.id);
      const auditRows = ids.length === 0 ? [] : await db.select({
        entityId: auditEvents.entityId,
        action: auditEvents.action,
        actorId: auditEvents.actorId,
        actorName: user.name,
        occurredAt: auditEvents.occurredAt,
        reason: auditEvents.reason,
      }).from(auditEvents)
        .leftJoin(user, eq(user.id, auditEvents.actorId))
        .where(and(eq(auditEvents.entityType, "SERVICE_RATE_REVISION"), inArray(auditEvents.entityId, ids)));
      const auditsById = new Map<string, typeof auditRows>();
      for (const row of auditRows) {
        if (!row.entityId) continue;
        const current = auditsById.get(row.entityId) ?? [];
        current.push(row);
        auditsById.set(row.entityId, current);
      }
      return {
        items: rows.map(({ rate, propertyId, serviceCode, labelEn }) => {
          const events = auditsById.get(rate.id) ?? [];
          const metadata = (action: string): CatalogAuditMetadata | null => {
            const event = events.find((candidate) => candidate.action === action);
            return event ? {
              actorId: event.actorId,
              actorName: event.actorName,
              occurredAt: event.occurredAt?.toISOString() ?? null,
              reason: event.reason,
            } : null;
          };
          return {
            ...serializeRate(rate),
            propertyId,
            serviceCode,
            serviceLabel: labelEn,
            approval: metadata("SERVICE_RATE_APPROVED"),
            retirement: metadata("SERVICE_RATE_RETIRED"),
          };
        }),
        page: query.page,
        limit: query.limit,
        total: Number(count?.count ?? 0),
      };
    },

    async createRateDraft(rawInput, actorId) {
      const input = catalogRateCreateSchema.parse(rawInput);
      return mapDatabaseConflict(() => db.transaction(async (tx) => {
        const [service] = await tx.select().from(serviceCodes)
          .where(and(eq(serviceCodes.id, input.serviceCodeId), eq(serviceCodes.active, true)))
          .limit(1)
          .for("update");
        if (!service) throw new CatalogError("NOT_FOUND");
        const [nextRow] = await tx.select({ nextRevision: sql<number>`coalesce(max(${serviceRateRevisions.revision}), 0) + 1` })
          .from(serviceRateRevisions).where(eq(serviceRateRevisions.serviceCodeId, service.id));
        const revision = Number(nextRow?.nextRevision ?? 1);
        const [draft] = await tx.insert(serviceRateRevisions).values({
          serviceCodeId: service.id,
          amountVnd: BigInt(input.amountVnd),
          unit: input.unit,
          includedText: input.includedText ?? null,
          policyReference: input.policyReference ?? null,
          effectiveFrom: input.effectiveFrom,
          effectiveTo: input.effectiveTo ?? null,
          status: "DRAFT",
          revision,
        }).returning();
        if (!draft) throw new Error("Draft rate insert did not return a record.");
        await recordAudit(tx, {
          actorId,
          action: "SERVICE_RATE_CREATED",
          entityType: "SERVICE_RATE_REVISION",
          entityId: draft.id,
          revision,
          changedFields: ["amount_vnd", "unit", "included_text", "policy_reference", "effective_from", "effective_to"],
        });
        return serializeRate(draft);
      }));
    },

    async updateRateDraft(id, rawInput, actorId) {
      const input = catalogRatePatchSchema.parse(rawInput);
      return mapDatabaseConflict(() => db.transaction(async (tx) => {
        const [draft] = await tx.select().from(serviceRateRevisions)
          .where(eq(serviceRateRevisions.id, id)).limit(1).for("update");
        if (!draft) throw new CatalogError("NOT_FOUND");
        if (draft.status !== "DRAFT") throw new CatalogError("CONFLICT");
        const effectiveFrom = input.effectiveFrom ?? draft.effectiveFrom;
        const effectiveTo = input.effectiveTo !== undefined ? input.effectiveTo : draft.effectiveTo;
        if (effectiveTo && effectiveTo <= effectiveFrom) throw new CatalogError("INVALID_INPUT");
        const changes: Partial<typeof serviceRateRevisions.$inferInsert> = {};
        const fields: string[] = [];
        if (input.amountVnd !== undefined) { changes.amountVnd = BigInt(input.amountVnd); fields.push("amount_vnd"); }
        if (input.unit !== undefined) { changes.unit = input.unit; fields.push("unit"); }
        if (input.includedText !== undefined) { changes.includedText = input.includedText; fields.push("included_text"); }
        if (input.policyReference !== undefined) { changes.policyReference = input.policyReference; fields.push("policy_reference"); }
        if (input.effectiveFrom !== undefined) { changes.effectiveFrom = input.effectiveFrom; fields.push("effective_from"); }
        if (input.effectiveTo !== undefined) { changes.effectiveTo = input.effectiveTo; fields.push("effective_to"); }
        const [updated] = await tx.update(serviceRateRevisions).set(changes)
          .where(and(eq(serviceRateRevisions.id, id), eq(serviceRateRevisions.status, "DRAFT")))
          .returning();
        if (!updated) throw new CatalogError("CONFLICT");
        await recordAudit(tx, {
          actorId,
          action: "SERVICE_RATE_UPDATED",
          entityType: "SERVICE_RATE_REVISION",
          entityId: id,
          revision: draft.revision,
          changedFields: fields,
        });
        return serializeRate(updated);
      }));
    },

    async approveRateDraft(id, reason, actorId) {
      return mapDatabaseConflict(() => db.transaction(async (tx) => {
        const [draft] = await tx.select().from(serviceRateRevisions)
          .where(eq(serviceRateRevisions.id, id)).limit(1).for("update");
        if (!draft) throw new CatalogError("NOT_FOUND");
        if (draft.status !== "DRAFT") throw new CatalogError("CONFLICT");
        const [service] = await tx.select({ active: serviceCodes.active })
          .from(serviceCodes).where(eq(serviceCodes.id, draft.serviceCodeId)).limit(1);
        if (!service?.active) throw new CatalogError("CONFLICT");
        const [approved] = await tx.update(serviceRateRevisions).set({
          status: "APPROVED",
          approvedBy: actorId,
          approvedAt: new Date(),
        }).where(and(eq(serviceRateRevisions.id, id), eq(serviceRateRevisions.status, "DRAFT"))).returning();
        if (!approved) throw new CatalogError("CONFLICT");
        await recordAudit(tx, {
          actorId,
          action: "SERVICE_RATE_APPROVED",
          entityType: "SERVICE_RATE_REVISION",
          entityId: id,
          revision: draft.revision,
          changedFields: ["status"],
          reason,
        });
        return { id: approved.id, revision: approved.revision, status: approved.status };
      }));
    },

    async retireRateRevision(id, reason, actorId) {
      await mapDatabaseConflict(() => db.transaction(async (tx) => {
        const [approved] = await tx.select().from(serviceRateRevisions)
          .where(eq(serviceRateRevisions.id, id)).limit(1).for("update");
        if (!approved) throw new CatalogError("NOT_FOUND");
        if (approved.status !== "APPROVED") throw new CatalogError("CONFLICT");
        await tx.update(serviceRateRevisions).set({ status: "RETIRED" })
          .where(and(eq(serviceRateRevisions.id, id), eq(serviceRateRevisions.status, "APPROVED")));
        await recordAudit(tx, {
          actorId,
          action: "SERVICE_RATE_RETIRED",
          entityType: "SERVICE_RATE_REVISION",
          entityId: id,
          revision: approved.revision,
          changedFields: ["status"],
          reason,
        });
      }));
    },
  };
}
