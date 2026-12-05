import { z } from "zod";
import { catalogRateUnitSchema } from "./catalog";
import { kbContentTypeSchema, kbDateSchema, kbLocaleSchema, kbPolicyConditionsSchema } from "./knowledge-base";
import { templateFieldSchema, templateKindSchema, templatePlaceholders, templateVariantSchema } from "./templates";

const sourceIdSchema = z.uuid();
const propertyCodeSchema = z.string().trim().min(1).max(64);
const canonicalCodeSchema = z.string().trim().min(2).max(40).regex(/^[A-Z0-9][A-Z0-9_-]{1,39}$/);
const topicKeySchema = z.string().trim().min(1).max(120);
const sourceRevisionSchema = z.number().int().min(1).max(1_000_000);
const aliasSchema = z.object({
  locale: kbLocaleSchema,
  alias: z.string().trim().min(1).max(160),
}).strict();

const roomRecordSchema = z.object({
  sourceId: sourceIdSchema,
  code: canonicalCodeSchema,
  displayNameVi: z.string().trim().min(1).max(120),
  displayNameEn: z.string().trim().min(1).max(120),
  active: z.boolean(),
  aliases: z.array(aliasSchema).max(80),
}).strict();

const serviceRecordSchema = z.object({
  sourceId: sourceIdSchema,
  code: canonicalCodeSchema,
  labelVi: z.string().trim().min(1).max(120),
  labelEn: z.string().trim().min(1).max(120),
  active: z.boolean(),
  aliases: z.array(aliasSchema).max(80),
}).strict();

const topicRecordSchema = z.object({
  sourceId: sourceIdSchema,
  topicKey: topicKeySchema,
  aliases: z.array(aliasSchema).max(80),
}).strict();

const contentRevisionRecordSchema = z.object({
  sourceId: sourceIdSchema,
  topicKey: topicKeySchema,
  locale: kbLocaleSchema,
  label: z.string().trim().min(1).max(160),
  contentType: kbContentTypeSchema,
  body: z.string().trim().min(1).max(20_000),
  conditions: kbPolicyConditionsSchema,
  effectiveFrom: kbDateSchema,
  effectiveTo: kbDateSchema.nullable(),
  sourceRevision: sourceRevisionSchema,
  aliasesByLocale: z.array(z.object({
    locale: kbLocaleSchema,
    aliases: z.array(z.string().trim().min(1).max(160)).max(20),
  }).strict()).max(2),
}).strict().superRefine((record, context) => {
  if (record.effectiveTo !== null && record.effectiveTo <= record.effectiveFrom) {
    context.addIssue({ code: "custom", path: ["effectiveTo"], message: "Effective end date must follow its start date" });
  }
  const aliasLocales = record.aliasesByLocale.map(({ locale }) => locale);
  if (new Set(aliasLocales).size !== aliasLocales.length) {
    context.addIssue({ code: "custom", path: ["aliasesByLocale"], message: "Alias locales must be unique" });
  }
});

const amountVndSchema = z.string()
  .regex(/^(0|[1-9][0-9]{0,12})$/)
  .refine(
    (value) => /^(0|[1-9][0-9]{0,12})$/.test(value) && BigInt(value) <= 1_000_000_000_000n,
    "Amount exceeds the VND limit",
  );

const serviceRateRecordSchema = z.object({
  sourceId: sourceIdSchema,
  serviceCode: canonicalCodeSchema,
  amountVnd: amountVndSchema,
  unit: catalogRateUnitSchema,
  includedText: z.string().trim().min(1).max(500).nullable(),
  policyReference: z.string().trim().min(1).max(160).nullable(),
  effectiveFrom: kbDateSchema,
  effectiveTo: kbDateSchema.nullable(),
  sourceRevision: sourceRevisionSchema,
}).strict().superRefine((record, context) => {
  if (record.effectiveTo !== null && record.effectiveTo <= record.effectiveFrom) {
    context.addIssue({ code: "custom", path: ["effectiveTo"], message: "Effective end date must follow its start date" });
  }
});

const templateRecordSchema = z.object({
  sourceId: sourceIdSchema,
  kind: templateKindSchema,
  locale: kbLocaleSchema,
  variant: templateVariantSchema.nullable(),
  sourceRevision: sourceRevisionSchema,
  subjectTemplate: z.string().trim().min(1).max(500),
  bodyTemplate: z.string().trim().min(1).max(20_000),
  requiredFields: z.array(templateFieldSchema).max(25),
}).strict().superRefine((record, context) => {
  if ((record.kind === "CFM") !== (record.variant !== null)) {
    context.addIssue({ code: "custom", path: ["variant"], message: "CFM templates require a variant and email templates forbid one" });
  }
  if (new Set(record.requiredFields).size !== record.requiredFields.length) {
    context.addIssue({ code: "custom", path: ["requiredFields"], message: "Required template fields must be unique" });
  }
  if (templatePlaceholders(record.subjectTemplate) === null || templatePlaceholders(record.bodyTemplate) === null) {
    context.addIssue({ code: "custom", path: ["bodyTemplate"], message: "Templates must use plain text and approved placeholders" });
  }
});

const propertyRecordSchema = z.object({
  sourceId: sourceIdSchema,
  code: propertyCodeSchema,
  name: z.string().trim().min(1).max(160),
  active: z.boolean(),
  rooms: z.array(roomRecordSchema).max(500),
  services: z.array(serviceRecordSchema).max(500),
  topics: z.array(topicRecordSchema).max(500),
  contentRevisions: z.array(contentRevisionRecordSchema).max(2_000),
  serviceRates: z.array(serviceRateRecordSchema).max(2_000),
  templates: z.array(templateRecordSchema).max(2_000),
}).strict().superRefine((property, context) => {
  const checkUnique = (values: string[], path: string) => {
    if (new Set(values).size !== values.length) {
      context.addIssue({ code: "custom", path: [path], message: "Records must be unique within their property" });
    }
  };
  checkUnique(property.rooms.map((room) => room.code), "rooms");
  checkUnique(property.services.map((service) => service.code), "services");
  checkUnique(property.topics.map((topic) => topic.topicKey), "topics");
});

export const settingsTransferPayloadSchema = z.object({
  schemaVersion: z.literal(1),
  exportedAt: z.iso.datetime(),
  properties: z.array(propertyRecordSchema).max(100),
  globalTemplates: z.array(templateRecordSchema).max(2_000),
}).strict().superRefine((payload, context) => {
  const propertyCodes = payload.properties.map((property) => property.code);
  if (new Set(propertyCodes).size !== propertyCodes.length) {
    context.addIssue({ code: "custom", path: ["properties"], message: "Property codes must be unique" });
  }
});

export const settingsImportRequestSchema = z.object({
  payload: settingsTransferPayloadSchema,
  confirm: z.boolean().optional(),
}).strict();

export const settingsTransferCountsSchema = z.object({
  properties: z.number().int().min(0),
  rooms: z.number().int().min(0),
  services: z.number().int().min(0),
  topics: z.number().int().min(0),
  contentRevisions: z.number().int().min(0),
  serviceRates: z.number().int().min(0),
  templates: z.number().int().min(0),
}).strict();

export const settingsImportPreviewSchema = z.object({
  valid: z.boolean(),
  counts: settingsTransferCountsSchema,
  issues: z.array(z.object({
    path: z.string().trim().min(1).max(240),
    code: z.enum(["INVALID_REFERENCE", "INVALID_WINDOW", "CONFLICT", "DUPLICATE", "UNSUPPORTED_SCHEMA", "INVALID_FIELD"]),
    message: z.string().trim().min(1).max(240),
  }).strict()).max(500),
  duplicate: z.boolean().optional(),
  batchId: z.uuid().optional(),
}).strict();

export type SettingsTransferPayload = z.infer<typeof settingsTransferPayloadSchema>;
export type SettingsImportRequest = z.infer<typeof settingsImportRequestSchema>;
export type SettingsTransferCounts = z.infer<typeof settingsTransferCountsSchema>;
export type SettingsImportPreview = z.infer<typeof settingsImportPreviewSchema>;
