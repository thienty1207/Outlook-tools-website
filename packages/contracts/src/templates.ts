import { z } from "zod";
import { kbDateSchema, kbLocaleSchema, kbRevisionStatusSchema } from "./knowledge-base";

export const templateKindSchema = z.enum(["EMAIL", "CFM"]);
export const templateVariantSchema = z.enum(["RESORT", "VILLA"]);
export const templateFieldSchema = z.enum([
  "guestName",
  "confirmationNo",
  "pax",
  "adultCount",
  "childCountUnder12",
  "checkIn",
  "checkOut",
  "nights",
  "roomLabel",
  "roomCount",
  "roomRateVnd",
  "services",
  "bookingPolicy",
  "paymentProfile",
  "paymentBeneficiaryName",
  "paymentAccountNo",
  "paymentBankName",
  "specialRequest",
  "invoiceInfo",
  "totalAmountManual",
  "signature",
]);

const templateFields = new Set(templateFieldSchema.options);
const tokenExpression = /\{\{\s*([A-Za-z][A-Za-z0-9]*)\s*\}\}/g;

export function templatePlaceholders(source: string): string[] | null {
  const tokens = [...source.matchAll(tokenExpression)];
  const remainder = source.replace(tokenExpression, "");
  if (/\{\{|\}\}|\{%|%\}|\{#|#\}/.test(remainder)) return null;
  const fields = tokens.map((match) => match[1] ?? "");
  if (fields.some((field) => !templateFields.has(field as z.infer<typeof templateFieldSchema>))) return null;
  return [...new Set(fields)];
}

function templateTextSchema(maximum: number) {
  return z.string().trim().min(1).max(maximum).superRefine((source, context) => {
    if (templatePlaceholders(source) === null) {
      context.addIssue({ code: "custom", message: "Use plain template text and allowlisted placeholders only" });
    }
  });
}

export const templateSubjectSchema = templateTextSchema(500);
export const templateBodySchema = templateTextSchema(20_000);

export const templateScopeSchema = z.object({
  propertyId: z.uuid(),
  kind: templateKindSchema,
  locale: kbLocaleSchema,
  variant: templateVariantSchema.optional(),
}).strict().superRefine((scope, context) => {
  if (scope.kind === "CFM" && scope.variant === undefined) {
    context.addIssue({ code: "custom", path: ["variant"], message: "A CFM variant is required" });
  }
  if (scope.kind === "EMAIL" && scope.variant !== undefined) {
    context.addIssue({ code: "custom", path: ["variant"], message: "Email templates do not use a CFM variant" });
  }
});

const templateKeyShape = {
  propertyId: z.uuid(),
  kind: templateKindSchema,
  locale: kbLocaleSchema,
  variant: templateVariantSchema.optional(),
};

function validateTemplateVariant(
  input: { kind: "EMAIL" | "CFM"; variant?: "RESORT" | "VILLA" },
  context: z.RefinementCtx,
) {
  if (input.kind === "CFM" && input.variant === undefined) {
    context.addIssue({ code: "custom", path: ["variant"], message: "A CFM variant is required" });
  }
  if (input.kind === "EMAIL" && input.variant !== undefined) {
    context.addIssue({ code: "custom", path: ["variant"], message: "Email templates do not use a CFM variant" });
  }
}

export const templateTemplateCreateSchema = z.object({
  ...templateKeyShape,
  subjectTemplate: templateSubjectSchema,
  bodyTemplate: templateBodySchema,
  requiredFields: z.array(templateFieldSchema).max(25).default([]).refine(
    (fields) => new Set(fields).size === fields.length,
    "Required fields must be unique",
  ),
}).strict().superRefine(validateTemplateVariant);

export const templateTemplatePatchSchema = z.object({
  subjectTemplate: templateSubjectSchema.optional(),
  bodyTemplate: templateBodySchema.optional(),
  requiredFields: z.array(templateFieldSchema).max(25).refine(
    (fields) => new Set(fields).size === fields.length,
    "Required fields must be unique",
  ).optional(),
}).strict().refine((input) => Object.keys(input).length > 0, "At least one template field is required");

export const templateAdminListQuerySchema = z.object({
  propertyId: z.uuid(),
  kind: templateKindSchema,
  locale: kbLocaleSchema,
  variant: templateVariantSchema.optional(),
  status: kbRevisionStatusSchema.optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
}).strict().superRefine(validateTemplateVariant);

export const templateApprovalReasonSchema = z.object({
  reason: z.string().trim().min(3).max(500),
}).strict();

const amountVndSchema = z.string()
  .regex(/^(0|[1-9][0-9]{0,12})$/)
  .refine(
    (value) => /^(0|[1-9][0-9]{0,12})$/.test(value) && BigInt(value) <= 1_000_000_000_000n,
    "Amount exceeds the VND limit",
  );

const serviceSelectionSchema = z.object({
  serviceCodeId: z.uuid(),
  quantity: z.number().int().min(1).max(1_000).optional(),
}).strict();

export const templateRenderRequestSchema = z.object({
  ...templateKeyShape,
  asOf: kbDateSchema,
  guestName: z.string().trim().min(1).max(200).optional(),
  confirmationNo: z.string().trim().min(1).max(120).optional(),
  pax: z.number().int().min(1).max(1_000).optional(),
  adultCount: z.number().int().min(0).max(1_000).optional(),
  childCountUnder12: z.number().int().min(0).max(1_000).optional(),
  specialRequest: z.string().trim().min(1).max(1_000).optional(),
  checkIn: kbDateSchema.optional(),
  checkOut: kbDateSchema.optional(),
  roomTypeId: z.uuid().optional(),
  roomCount: z.number().int().min(1).max(1_000).optional(),
  roomRateVnd: amountVndSchema.optional(),
  serviceItems: z.array(serviceSelectionSchema).max(20).default([]),
  policyTopicKeys: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
  invoiceInfo: z.string().trim().min(1).max(1_000).optional(),
  totalAmountManual: amountVndSchema.optional(),
}).strict().superRefine((input, context) => {
  validateTemplateVariant(input, context);
  if ((input.checkIn === undefined) !== (input.checkOut === undefined)) {
    context.addIssue({ code: "custom", path: ["checkOut"], message: "Both stay dates are required" });
  }
  if (input.checkIn && input.checkOut && input.checkOut <= input.checkIn) {
    context.addIssue({ code: "custom", path: ["checkOut"], message: "Check-out must follow check-in" });
  }
});

export const paymentProfileDetailsSchema = z.record(
  z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,39}$/),
  z.string().trim().min(1).max(240),
).refine((details) => Object.keys(details).length > 0 && Object.keys(details).length <= 20, "Enter 1 to 20 approved payment fields");

export const paymentProfileListQuerySchema = z.object({
  propertyId: z.uuid(),
  locale: kbLocaleSchema,
  status: kbRevisionStatusSchema.optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
}).strict();

const paymentProfileReasonSchema = z.string().trim().min(3).max(500);

export const paymentProfileCreateSchema = z.object({
  propertyId: z.uuid(),
  locale: kbLocaleSchema,
  details: paymentProfileDetailsSchema,
  effectiveFrom: kbDateSchema,
  effectiveTo: kbDateSchema.nullable().optional(),
  reason: paymentProfileReasonSchema,
}).strict().superRefine((input, context) => {
  if (input.effectiveTo && input.effectiveTo <= input.effectiveFrom) {
    context.addIssue({ code: "custom", path: ["effectiveTo"], message: "Effective end date must follow its start date" });
  }
});

export const paymentProfilePatchSchema = z.object({
  details: paymentProfileDetailsSchema.optional(),
  effectiveFrom: kbDateSchema.optional(),
  effectiveTo: kbDateSchema.nullable().optional(),
  reason: paymentProfileReasonSchema,
}).strict().superRefine((input, context) => {
  if (input.details === undefined && input.effectiveFrom === undefined && input.effectiveTo === undefined) {
    context.addIssue({ code: "custom", message: "At least one payment-profile field is required" });
  }
  if (input.effectiveTo && input.effectiveFrom && input.effectiveTo <= input.effectiveFrom) {
    context.addIssue({ code: "custom", path: ["effectiveTo"], message: "Effective end date must follow its start date" });
  }
});

export const signatureWriteSchema = z.object({
  displayName: z.string().trim().min(1).max(120),
  title: z.string().trim().min(1).max(120),
  phone: z.string().trim().max(80).nullable().optional(),
  email: z.email().max(254).nullable().optional(),
  body: z.string().trim().min(1).max(2_000),
}).strict();

export type TemplateKind = z.infer<typeof templateKindSchema>;
export type TemplateVariant = z.infer<typeof templateVariantSchema>;
export type TemplateField = z.infer<typeof templateFieldSchema>;
export type TemplateScope = z.infer<typeof templateScopeSchema>;
export type TemplateTemplateCreate = z.infer<typeof templateTemplateCreateSchema>;
export type TemplateTemplatePatch = z.infer<typeof templateTemplatePatchSchema>;
export type TemplateAdminListQuery = z.infer<typeof templateAdminListQuerySchema>;
export type TemplateRenderRequest = z.infer<typeof templateRenderRequestSchema>;
export type PaymentProfileListQuery = z.infer<typeof paymentProfileListQuerySchema>;
export type PaymentProfileCreate = z.infer<typeof paymentProfileCreateSchema>;
export type PaymentProfilePatch = z.infer<typeof paymentProfilePatchSchema>;
export type SignatureWrite = z.infer<typeof signatureWriteSchema>;
