import { z } from "zod";
import {
  kbDateSchema,
  kbLocaleSchema,
  kbRevisionStatusSchema,
  kbServiceCodeAliasesSchema,
} from "./knowledge-base";

export const catalogRateUnitSchema = z.enum(["PER_NIGHT", "PER_PERSON", "PER_STAY"]);
export const catalogRevisionStatusSchema = kbRevisionStatusSchema;
export const catalogLocaleSchema = kbLocaleSchema;

const pageFields = {
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
};

const canonicalCodeSchema = z.string().trim().min(1).max(40)
  .transform((value) => value.toUpperCase())
  .pipe(z.string().regex(/^[A-Z0-9][A-Z0-9_-]{1,39}$/));

const catalogLabelViSchema = z.string().trim().min(1).max(120);
const catalogLabelEnSchema = z.string().trim().min(1).max(120);

export const catalogRoomListQuerySchema = z.object({
  propertyId: z.uuid(),
  locale: kbLocaleSchema,
}).strict();

export const catalogAdminRoomListQuerySchema = z.object({
  propertyId: z.uuid(),
  locale: kbLocaleSchema,
  includeInactive: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
}).strict();

export const catalogServiceListQuerySchema = z.object({
  propertyId: z.uuid(),
  locale: kbLocaleSchema,
  asOf: kbDateSchema.optional(),
  stayFrom: kbDateSchema.optional(),
  stayTo: kbDateSchema.optional(),
}).strict().superRefine((query, context) => {
  const hasStayFrom = query.stayFrom !== undefined;
  const hasStayTo = query.stayTo !== undefined;
  if (query.asOf !== undefined && (hasStayFrom || hasStayTo)) {
    context.addIssue({ code: "custom", message: "Provide either asOf or a complete stay window" });
    return;
  }
  if (hasStayFrom !== hasStayTo) {
    context.addIssue({ code: "custom", message: "Both stayFrom and stayTo are required" });
    return;
  }
  if (hasStayFrom && hasStayTo && query.stayTo! <= query.stayFrom!) {
    context.addIssue({ code: "custom", path: ["stayTo"], message: "stayTo must be later than stayFrom" });
    return;
  }
  if (query.asOf === undefined && !hasStayFrom) {
    context.addIssue({ code: "custom", message: "An explicit asOf date or stay window is required" });
  }
});

export const catalogAdminServiceListQuerySchema = z.object({
  propertyId: z.uuid(),
  locale: kbLocaleSchema,
  includeInactive: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
}).strict();

export const catalogRateListQuerySchema = z.object({
  propertyId: z.uuid(),
  serviceCodeId: z.uuid().optional(),
  status: kbRevisionStatusSchema.optional(),
  ...pageFields,
}).strict();

export const catalogRoomCreateSchema = z.object({
  propertyId: z.uuid(),
  code: canonicalCodeSchema,
  displayNameVi: catalogLabelViSchema,
  displayNameEn: catalogLabelEnSchema,
}).strict();

export const catalogRoomPatchSchema = z.object({
  displayNameVi: catalogLabelViSchema.optional(),
  displayNameEn: catalogLabelEnSchema.optional(),
}).strict().refine((input) => Object.keys(input).length > 0, "At least one room label is required");

export const catalogServiceCreateSchema = z.object({
  propertyId: z.uuid(),
  code: canonicalCodeSchema,
  labelVi: catalogLabelViSchema,
  labelEn: catalogLabelEnSchema,
}).strict();

export const catalogServicePatchSchema = z.object({
  labelVi: catalogLabelViSchema.optional(),
  labelEn: catalogLabelEnSchema.optional(),
}).strict().refine((input) => Object.keys(input).length > 0, "At least one service label is required");

const amountVndSchema = z.string()
  .regex(/^(0|[1-9][0-9]{0,12})$/, "Enter a base-10 integer VND amount")
  .refine((value) => /^(0|[1-9][0-9]{0,12})$/.test(value) && BigInt(value) <= 1_000_000_000_000n, "Amount exceeds the catalog limit");

const includedTextSchema = z.string().trim().min(1).max(500).nullable();
const policyReferenceSchema = z.string().trim().min(1).max(160).nullable();

const catalogRateFields = {
  amountVnd: amountVndSchema,
  unit: catalogRateUnitSchema,
  includedText: includedTextSchema.optional(),
  policyReference: policyReferenceSchema.optional(),
  effectiveFrom: kbDateSchema,
  effectiveTo: kbDateSchema.nullable().optional(),
};

export const catalogRateCreateSchema = z.object({
  serviceCodeId: z.uuid(),
  ...catalogRateFields,
}).strict().superRefine((input, context) => {
  if (input.effectiveTo && input.effectiveTo <= input.effectiveFrom) {
    context.addIssue({ code: "custom", path: ["effectiveTo"], message: "effectiveTo must be later than effectiveFrom" });
  }
});

export const catalogRatePatchSchema = z.object(catalogRateFields).partial().strict().superRefine((input, context) => {
  if (Object.keys(input).length === 0) {
    context.addIssue({ code: "custom", message: "At least one draft rate field is required" });
  }
  if (input.effectiveTo && input.effectiveFrom && input.effectiveTo <= input.effectiveFrom) {
    context.addIssue({ code: "custom", path: ["effectiveTo"], message: "effectiveTo must be later than effectiveFrom" });
  }
});

export const catalogAliasesSchema = kbServiceCodeAliasesSchema;
export const catalogReasonSchema = z.object({ reason: z.string().trim().min(3).max(500) }).strict();

export type CatalogRateUnit = z.infer<typeof catalogRateUnitSchema>;
export type CatalogRevisionStatus = z.infer<typeof catalogRevisionStatusSchema>;
export type CatalogLocale = z.infer<typeof catalogLocaleSchema>;
export type CatalogRoomListQuery = z.infer<typeof catalogRoomListQuerySchema>;
export type CatalogAdminRoomListQuery = z.infer<typeof catalogAdminRoomListQuerySchema>;
export type CatalogServiceListQuery = z.infer<typeof catalogServiceListQuerySchema>;
export type CatalogAdminServiceListQuery = z.infer<typeof catalogAdminServiceListQuerySchema>;
export type CatalogRateListQuery = z.infer<typeof catalogRateListQuerySchema>;
export type CatalogRoomCreate = z.infer<typeof catalogRoomCreateSchema>;
export type CatalogRoomPatch = z.infer<typeof catalogRoomPatchSchema>;
export type CatalogServiceCreate = z.infer<typeof catalogServiceCreateSchema>;
export type CatalogServicePatch = z.infer<typeof catalogServicePatchSchema>;
export type CatalogRateCreate = z.infer<typeof catalogRateCreateSchema>;
export type CatalogRatePatch = z.infer<typeof catalogRatePatchSchema>;
export type CatalogAliases = z.infer<typeof catalogAliasesSchema>;
export type CatalogReason = z.infer<typeof catalogReasonSchema>;
