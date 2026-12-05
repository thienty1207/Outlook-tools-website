import { and, desc, eq, gt, isNull, lte, or, sql } from "drizzle-orm";
import type {
  PaymentProfileCreate,
  PaymentProfileListQuery,
  PaymentProfilePatch,
  SignatureWrite,
  TemplateAdminListQuery,
  TemplateRenderRequest,
  TemplateScope,
  TemplateTemplateCreate,
  TemplateTemplatePatch,
} from "@brt/contracts";
import type { AppDatabase } from "./client";
import { auditEvents, paymentProfiles, properties, signatures, templates } from "./schema/business";

export type TemplatesErrorCode = "NOT_FOUND" | "CONFLICT" | "INVALID_INPUT";

export class TemplatesError extends Error {
  constructor(readonly code: TemplatesErrorCode) {
    super(code);
    this.name = "TemplatesError";
  }
}

function jsonbStringArray(values: string[]) {
  return sql`jsonb_build_array(${sql.join(values.map((value) => sql`${value}::text`), sql`, `)})`;
}

function jsonbStringObject(values: Record<string, string>) {
  const entries = Object.entries(values).flatMap(([key, value]) => [sql`${key}::text`, sql`${value}::text`]);
  return sql`jsonb_build_object(${sql.join(entries, sql`, `)})`;
}

type TemplateRow = typeof templates.$inferSelect;
type PaymentRow = typeof paymentProfiles.$inferSelect;

export interface TemplateRevision {
  id: string;
  propertyId: string | null;
  kind: "EMAIL" | "CFM";
  locale: string;
  variant: string | null;
  revision: number;
  status: "DRAFT" | "APPROVED" | "RETIRED";
  subjectTemplate: string;
  bodyTemplate: string;
  requiredFields: string[];
  approvedBy: string | null;
  approvedAt: string | null;
}

export interface PaymentProfileRevision {
  id: string;
  propertyId: string;
  locale: string;
  revision: number;
  details: Record<string, unknown>;
  status: "DRAFT" | "APPROVED" | "RETIRED";
  effectiveFrom: string;
  effectiveTo: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
}

export interface StaffSignature {
  id: string;
  userId: string;
  displayName: string;
  title: string;
  phone: string | null;
  email: string | null;
  body: string;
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

async function mapConflict<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof TemplatesError) throw error;
    if (["23P01", "23505"].includes(databaseCode(error) ?? "")) throw new TemplatesError("CONFLICT");
    if (databaseCode(error) === "23514") throw new TemplatesError("INVALID_INPUT");
    throw error;
  }
}

function templateScopeWhere(input: Pick<TemplateRenderRequest, "propertyId" | "kind" | "locale" | "variant">) {
  return and(
    eq(templates.propertyId, input.propertyId),
    eq(templates.kind, input.kind),
    eq(templates.locale, input.locale),
    input.variant === undefined ? isNull(templates.variant) : eq(templates.variant, input.variant),
  );
}

function paymentScopeWhere(input: Pick<PaymentProfileCreate, "propertyId" | "locale">) {
  return and(eq(paymentProfiles.propertyId, input.propertyId), eq(paymentProfiles.locale, input.locale));
}

function serializeTemplate(row: TemplateRow): TemplateRevision {
  return {
    id: row.id,
    propertyId: row.propertyId,
    kind: row.kind,
    locale: row.locale,
    variant: row.variant,
    revision: row.revision,
    status: row.status,
    subjectTemplate: row.subjectTemplate,
    bodyTemplate: row.bodyTemplate,
    requiredFields: row.requiredFields,
    approvedBy: row.approvedBy,
    approvedAt: row.approvedAt?.toISOString() ?? null,
  };
}

function serializePayment(row: PaymentRow): PaymentProfileRevision {
  return {
    id: row.id,
    propertyId: row.propertyId,
    locale: row.locale,
    revision: row.revision,
    details: row.details,
    status: row.status,
    effectiveFrom: row.effectiveFrom,
    effectiveTo: row.effectiveTo,
    approvedBy: row.approvedBy,
    approvedAt: row.approvedAt?.toISOString() ?? null,
  };
}

async function audit(
  executor: Pick<AppDatabase, "insert">,
  actorId: string,
  action: string,
  entityType: string,
  entityId: string,
  revision: number,
  changedFields: string[],
  reason: string | null = null,
): Promise<void> {
  await executor.insert(auditEvents).values({
    actorId,
    action,
    entityType,
    entityId,
    revision,
    outcome: "SUCCESS",
    source: "ADMIN_UI",
    changedFields,
    reason,
  });
}

async function assertActiveProperty(db: AppDatabase, propertyId: string): Promise<void> {
  const [property] = await db.select({ id: properties.id }).from(properties)
    .where(and(eq(properties.id, propertyId), eq(properties.active, true))).limit(1);
  if (!property) throw new TemplatesError("NOT_FOUND");
}

export interface TemplateServiceApi {
  listAdminTemplates(query: TemplateAdminListQuery): Promise<{ items: TemplateRevision[]; page: number; limit: number; total: number }>;
  getApprovedTemplate(input: TemplateScope): Promise<TemplateRevision | null>;
  recordCfmGeneration(templateId: string, revision: number, actorId: string): Promise<void>;
  createTemplateDraft(input: TemplateTemplateCreate, actorId: string): Promise<TemplateRevision>;
  updateTemplateDraft(id: string, input: TemplateTemplatePatch, actorId: string): Promise<TemplateRevision>;
  approveTemplateDraft(id: string, actorId: string, reason: string): Promise<TemplateRevision>;
  retireTemplateRevision(id: string, actorId: string, reason: string): Promise<void>;
  listPaymentProfiles(query: PaymentProfileListQuery): Promise<{ items: PaymentProfileRevision[]; page: number; limit: number; total: number }>;
  createPaymentProfileDraft(input: PaymentProfileCreate, actorId: string): Promise<PaymentProfileRevision>;
  updatePaymentProfileDraft(id: string, input: PaymentProfilePatch, actorId: string): Promise<PaymentProfileRevision>;
  approvePaymentProfileDraft(id: string, actorId: string, reason: string): Promise<PaymentProfileRevision>;
  retirePaymentProfile(id: string, actorId: string, reason: string): Promise<void>;
  getApprovedPaymentProfile(propertyId: string, locale: "vi" | "en", asOf: string): Promise<PaymentProfileRevision | null>;
  getSignature(userId: string): Promise<StaffSignature | null>;
  saveSignature(userId: string, input: SignatureWrite): Promise<StaffSignature>;
}

export function createTemplateService(db: AppDatabase): TemplateServiceApi {
  return {
    async listAdminTemplates(query) {
      const where = and(
        or(eq(templates.propertyId, query.propertyId), isNull(templates.propertyId)),
        eq(templates.kind, query.kind),
        eq(templates.locale, query.locale),
        query.variant === undefined ? isNull(templates.variant) : eq(templates.variant, query.variant),
        query.status === undefined ? undefined : eq(templates.status, query.status),
      );
      const [count] = await db.select({ total: sql<number>`count(*)::int` }).from(templates).where(where);
      const rows = await db.select().from(templates).where(where)
        .orderBy(desc(templates.revision)).limit(query.limit).offset((query.page - 1) * query.limit);
      return { items: rows.map(serializeTemplate), page: query.page, limit: query.limit, total: count?.total ?? 0 };
    },

    async getApprovedTemplate(input) {
      const [row] = await db.select().from(templates).where(and(
        templateScopeWhere(input), eq(templates.status, "APPROVED"),
      )).limit(1);
      return row ? serializeTemplate(row) : null;
    },

    async recordCfmGeneration(templateId, revision, actorId) {
      await db.transaction(async (tx) => {
        const [template] = await tx.select({ id: templates.id }).from(templates).where(and(
          eq(templates.id, templateId),
          eq(templates.kind, "CFM"),
          eq(templates.revision, revision),
          eq(templates.status, "APPROVED"),
        )).limit(1);
        if (!template) throw new TemplatesError("CONFLICT");
        await tx.insert(auditEvents).values({
          actorId,
          action: "CFM_GENERATED",
          entityType: "CFM",
          entityId: templateId,
          revision,
          outcome: "SUCCESS",
          source: "SYSTEM",
          changedFields: [],
        });
      });
    },

    async createTemplateDraft(input, actorId) {
      return mapConflict(() => db.transaction(async (tx) => {
        await assertActiveProperty(tx as unknown as AppDatabase, input.propertyId);
        const scope = {
          propertyId: input.propertyId,
          kind: input.kind,
          locale: input.locale,
          variant: input.variant,
        } as const;
        const lockKey = `template:${scope.propertyId}:${scope.kind}:${scope.locale}:${scope.variant ?? "LEGACY"}`;
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`);
        const where = templateScopeWhere(scope);
        const [latest] = await tx.select({ revision: sql<number>`coalesce(max(${templates.revision}), 0)::int` })
          .from(templates).where(where);
        const [row] = await tx.insert(templates).values({
          propertyId: input.propertyId,
          kind: input.kind,
          locale: input.locale,
          variant: input.variant ?? null,
          revision: (latest?.revision ?? 0) + 1,
          subjectTemplate: input.subjectTemplate,
          bodyTemplate: input.bodyTemplate,
          requiredFields: jsonbStringArray(input.requiredFields),
        }).returning();
        if (!row) throw new TemplatesError("INVALID_INPUT");
        await audit(tx, actorId, "TEMPLATE_DRAFT_CREATED", "TEMPLATE", row.id, row.revision,
          ["subject_template", "body_template", "required_fields"]);
        return serializeTemplate(row);
      }));
    },

    async updateTemplateDraft(id, input, actorId) {
      return mapConflict(() => db.transaction(async (tx) => {
        const [current] = await tx.select().from(templates).where(eq(templates.id, id)).for("update").limit(1);
        if (!current) throw new TemplatesError("NOT_FOUND");
        if (current.status !== "DRAFT") throw new TemplatesError("CONFLICT");
        const [row] = await tx.update(templates).set({
          subjectTemplate: input.subjectTemplate,
          bodyTemplate: input.bodyTemplate,
          requiredFields: input.requiredFields === undefined ? undefined : jsonbStringArray(input.requiredFields),
        }).where(eq(templates.id, id)).returning();
        if (!row) throw new TemplatesError("NOT_FOUND");
        await audit(tx, actorId, "TEMPLATE_DRAFT_UPDATED", "TEMPLATE", row.id, row.revision,
          Object.keys(input).map((field) => ({ subjectTemplate: "subject_template", bodyTemplate: "body_template", requiredFields: "required_fields" }[field] ?? field)));
        return serializeTemplate(row);
      }));
    },

    async approveTemplateDraft(id, actorId, reason) {
      return mapConflict(() => db.transaction(async (tx) => {
        const [current] = await tx.select().from(templates).where(eq(templates.id, id)).for("update").limit(1);
        if (!current) throw new TemplatesError("NOT_FOUND");
        if (current.status !== "DRAFT") throw new TemplatesError("CONFLICT");
        const [row] = await tx.update(templates).set({ status: "APPROVED", approvedBy: actorId, approvedAt: new Date() })
          .where(eq(templates.id, id)).returning();
        if (!row) throw new TemplatesError("NOT_FOUND");
        await audit(tx, actorId, "TEMPLATE_APPROVED", "TEMPLATE", row.id, row.revision, ["status"], reason);
        return serializeTemplate(row);
      }));
    },

    async retireTemplateRevision(id, actorId, reason) {
      return mapConflict(() => db.transaction(async (tx) => {
        const [current] = await tx.select().from(templates).where(eq(templates.id, id)).for("update").limit(1);
        if (!current) throw new TemplatesError("NOT_FOUND");
        if (current.status !== "APPROVED") throw new TemplatesError("CONFLICT");
        await tx.update(templates).set({ status: "RETIRED" }).where(eq(templates.id, id));
        await audit(tx, actorId, "TEMPLATE_RETIRED", "TEMPLATE", current.id, current.revision, ["status"], reason);
      }));
    },

    async listPaymentProfiles(query) {
      const where = and(
        eq(paymentProfiles.propertyId, query.propertyId), eq(paymentProfiles.locale, query.locale),
        query.status === undefined ? undefined : eq(paymentProfiles.status, query.status),
      );
      const [count] = await db.select({ total: sql<number>`count(*)::int` }).from(paymentProfiles).where(where);
      const rows = await db.select().from(paymentProfiles).where(where)
        .orderBy(desc(paymentProfiles.revision)).limit(query.limit).offset((query.page - 1) * query.limit);
      return { items: rows.map(serializePayment), page: query.page, limit: query.limit, total: count?.total ?? 0 };
    },

    async createPaymentProfileDraft(input, actorId) {
      return mapConflict(() => db.transaction(async (tx) => {
        await assertActiveProperty(tx as unknown as AppDatabase, input.propertyId);
        const lockKey = `payment:${input.propertyId}:${input.locale}`;
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`);
        const [latest] = await tx.select({ revision: sql<number>`coalesce(max(${paymentProfiles.revision}), 0)::int` })
          .from(paymentProfiles).where(paymentScopeWhere(input));
        const [row] = await tx.insert(paymentProfiles).values({
          propertyId: input.propertyId,
          locale: input.locale,
          revision: (latest?.revision ?? 0) + 1,
          details: jsonbStringObject(input.details),
          effectiveFrom: input.effectiveFrom,
          effectiveTo: input.effectiveTo ?? null,
        }).returning();
        if (!row) throw new TemplatesError("INVALID_INPUT");
        await audit(tx, actorId, "PAYMENT_PROFILE_DRAFT_CREATED", "PAYMENT_PROFILE", row.id, row.revision,
          ["details", "effective_from", "effective_to"], input.reason);
        return serializePayment(row);
      }));
    },

    async updatePaymentProfileDraft(id, input, actorId) {
      return mapConflict(() => db.transaction(async (tx) => {
        const [current] = await tx.select().from(paymentProfiles).where(eq(paymentProfiles.id, id)).for("update").limit(1);
        if (!current) throw new TemplatesError("NOT_FOUND");
        if (current.status !== "DRAFT") throw new TemplatesError("CONFLICT");
        const [row] = await tx.update(paymentProfiles).set({
          details: input.details === undefined ? undefined : jsonbStringObject(input.details as Record<string, string>),
          effectiveFrom: input.effectiveFrom,
          effectiveTo: input.effectiveTo,
        }).where(eq(paymentProfiles.id, id)).returning();
        if (!row) throw new TemplatesError("NOT_FOUND");
        await audit(tx, actorId, "PAYMENT_PROFILE_DRAFT_UPDATED", "PAYMENT_PROFILE", row.id, row.revision,
          Object.keys(input)
            .filter((field) => field !== "reason")
            .map((field) => ({ effectiveFrom: "effective_from", effectiveTo: "effective_to" }[field] ?? field)),
          input.reason);
        return serializePayment(row);
      }));
    },

    async approvePaymentProfileDraft(id, actorId, reason) {
      return mapConflict(() => db.transaction(async (tx) => {
        const [current] = await tx.select().from(paymentProfiles).where(eq(paymentProfiles.id, id)).for("update").limit(1);
        if (!current) throw new TemplatesError("NOT_FOUND");
        if (current.status !== "DRAFT") throw new TemplatesError("CONFLICT");
        const [row] = await tx.update(paymentProfiles).set({ status: "APPROVED", approvedBy: actorId, approvedAt: new Date() })
          .where(eq(paymentProfiles.id, id)).returning();
        if (!row) throw new TemplatesError("NOT_FOUND");
        await audit(tx, actorId, "PAYMENT_PROFILE_APPROVED", "PAYMENT_PROFILE", row.id, row.revision, ["status"], reason);
        return serializePayment(row);
      }));
    },

    async retirePaymentProfile(id, actorId, reason) {
      return mapConflict(() => db.transaction(async (tx) => {
        const [current] = await tx.select().from(paymentProfiles).where(eq(paymentProfiles.id, id)).for("update").limit(1);
        if (!current) throw new TemplatesError("NOT_FOUND");
        if (current.status !== "APPROVED") throw new TemplatesError("CONFLICT");
        await tx.update(paymentProfiles).set({ status: "RETIRED" }).where(eq(paymentProfiles.id, id));
        await audit(tx, actorId, "PAYMENT_PROFILE_RETIRED", "PAYMENT_PROFILE", current.id, current.revision, ["status"], reason);
      }));
    },

    async getApprovedPaymentProfile(propertyId, locale, asOf) {
      const [row] = await db.select().from(paymentProfiles).where(and(
        eq(paymentProfiles.propertyId, propertyId), eq(paymentProfiles.locale, locale),
        eq(paymentProfiles.status, "APPROVED"), lte(paymentProfiles.effectiveFrom, asOf),
        or(isNull(paymentProfiles.effectiveTo), gt(paymentProfiles.effectiveTo, asOf)),
      )).limit(1);
      return row ? serializePayment(row) : null;
    },

    async getSignature(userId) {
      const [row] = await db.select().from(signatures).where(eq(signatures.userId, userId)).limit(1);
      return row ?? null;
    },

    async saveSignature(userId, input) {
      const [row] = await db.insert(signatures).values({
        userId,
        displayName: input.displayName,
        title: input.title,
        phone: input.phone ?? null,
        email: input.email ?? null,
        body: input.body,
      }).onConflictDoUpdate({
        target: signatures.userId,
        set: {
          displayName: input.displayName,
          title: input.title,
          phone: input.phone ?? null,
          email: input.email ?? null,
          body: input.body,
        },
      }).returning();
      if (!row) throw new TemplatesError("INVALID_INPUT");
      return row;
    },
  };
}
