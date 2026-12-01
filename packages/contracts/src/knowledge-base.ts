import { z } from "zod";

export const kbLocaleSchema = z.enum(["vi", "en"]);
export const kbRevisionStatusSchema = z.enum(["DRAFT", "APPROVED", "RETIRED"]);
export const kbContentTypeSchema = z.enum(["INFO", "POLICY"]);
export const kbPolicyFieldSchema = z.enum([
  "propertyCode",
  "roomCode",
  "serviceCode",
  "bookingChannel",
  "paymentMethod",
]);

function isCalendarDate(value: string): boolean {
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export const kbDateSchema = z.string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use an ISO date in YYYY-MM-DD format")
  .refine(isCalendarDate, "Enter a valid calendar date");

function boundedRange(minimum: number, maximum: number, name: string) {
  return z.object({
    min: z.number().int().min(minimum).max(maximum).optional(),
    max: z.number().int().min(minimum).max(maximum).optional(),
  }).strict().refine(
    (range) => range.min !== undefined || range.max !== undefined,
    `${name} must include a minimum or maximum`,
  ).refine(
    (range) => range.min === undefined || range.max === undefined || range.min <= range.max,
    `${name} minimum must not exceed its maximum`,
  );
}

export const kbPolicyConditionsSchema = z.object({
  childAge: boundedRange(0, 120, "childAge").optional(),
  guestCount: boundedRange(1, 100, "guestCount").optional(),
  allowEmployeeEnteredPrice: z.boolean().optional(),
  applicableWhen: z.array(z.object({
    field: kbPolicyFieldSchema,
    equals: z.string().trim().min(1).max(120),
  }).strict()).max(10).optional().refine(
    (conditions) => !conditions || new Set(conditions.map(({ field }) => field)).size === conditions.length,
    "Each applicableWhen field may appear only once",
  ),
}).strict();

export const kbAliasSchema = z.string().trim().min(1).max(120);

function aliasSetSchema() {
  return z.array(kbAliasSchema).max(20).refine((aliases) => {
    const normalized = aliases.map((alias) => alias.normalize("NFC").replace(/\s+/g, " ").toLocaleLowerCase("vi"));
    return new Set(normalized).size === normalized.length;
  }, "Aliases in one locale must be unique");
}

export const kbAliasesByLocaleSchema = z.object({
  vi: aliasSetSchema().optional(),
  en: aliasSetSchema().optional(),
}).strict();

const paginationFields = {
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
};

export const kbTopicsQuerySchema = z.object({
  propertyId: z.uuid(),
  locale: kbLocaleSchema,
  asOf: kbDateSchema,
  ...paginationFields,
}).strict();

export const kbSearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(200),
  propertyId: z.uuid(),
  locale: kbLocaleSchema,
  asOf: kbDateSchema,
  ...paginationFields,
}).strict();

export const kbRevisionListQuerySchema = z.object({
  propertyId: z.uuid(),
  locale: kbLocaleSchema,
  status: kbRevisionStatusSchema.optional(),
  topicKey: z.string().trim().min(1).max(120).optional(),
  ...paginationFields,
}).strict();

export const kbServiceCodeListQuerySchema = z.object({
  propertyId: z.uuid(),
  locale: kbLocaleSchema,
}).strict();

export const kbPropertyCreateSchema = z.object({
  code: z.string().trim().regex(/^[A-Z0-9][A-Z0-9_-]{1,39}$/),
  name: z.string().trim().min(1).max(120),
}).strict();

const revisionFieldShape = {
  label: z.string().trim().min(1).max(160),
  contentType: kbContentTypeSchema,
  body: z.string().trim().min(1).max(20_000),
  conditions: kbPolicyConditionsSchema.default({}),
  effectiveFrom: kbDateSchema,
  effectiveTo: kbDateSchema.nullable().optional(),
  aliasesByLocale: kbAliasesByLocaleSchema.optional(),
};

export const kbRevisionCreateSchema = z.object({
  propertyId: z.uuid(),
  topicKey: z.string().trim().min(1).max(120),
  locale: kbLocaleSchema,
  ...revisionFieldShape,
}).strict().superRefine((input, context) => {
  if (input.effectiveTo && input.effectiveTo <= input.effectiveFrom) {
    context.addIssue({ code: "custom", path: ["effectiveTo"], message: "effectiveTo must be later than effectiveFrom" });
  }
});

export const kbRevisionPatchSchema = z.object(revisionFieldShape).partial().strict().superRefine((input, context) => {
  if (Object.keys(input).length === 0) {
    context.addIssue({ code: "custom", message: "At least one draft field is required" });
  }
  if (input.effectiveTo && input.effectiveFrom && input.effectiveTo <= input.effectiveFrom) {
    context.addIssue({ code: "custom", path: ["effectiveTo"], message: "effectiveTo must be later than effectiveFrom" });
  }
});

export const kbServiceCodeAliasesSchema = z.object({
  locale: kbLocaleSchema,
  aliases: aliasSetSchema(),
}).strict();

export const kbRevisionReasonSchema = z.object({
  reason: z.string().trim().min(3).max(500),
}).strict();

export type KbLocale = z.infer<typeof kbLocaleSchema>;
export type KbRevisionStatus = z.infer<typeof kbRevisionStatusSchema>;
export type KbContentType = z.infer<typeof kbContentTypeSchema>;
export type KbPolicyConditions = z.infer<typeof kbPolicyConditionsSchema>;
export type KbPolicyField = z.infer<typeof kbPolicyFieldSchema>;
export type KbAliasesByLocale = z.infer<typeof kbAliasesByLocaleSchema>;
export type KbTopicsQuery = z.infer<typeof kbTopicsQuerySchema>;
export type KbSearchQuery = z.infer<typeof kbSearchQuerySchema>;
export type KbRevisionListQuery = z.infer<typeof kbRevisionListQuerySchema>;
export type KbPropertyCreate = z.infer<typeof kbPropertyCreateSchema>;
export type KbRevisionCreate = z.infer<typeof kbRevisionCreateSchema>;
export type KbRevisionPatch = z.infer<typeof kbRevisionPatchSchema>;
export type KbRevisionReason = z.infer<typeof kbRevisionReasonSchema>;
export type KbServiceCodeAliases = z.infer<typeof kbServiceCodeAliasesSchema>;
