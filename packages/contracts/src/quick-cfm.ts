import { z } from "zod";
import { kbDateSchema, kbLocaleSchema } from "./knowledge-base";
import { templateFieldSchema, templateVariantSchema } from "./templates";

const positiveIntegerVndSchema = z.string()
  .regex(/^[1-9][0-9]{0,12}$/, "Enter a positive whole VND amount")
  .refine(
    (value) => /^[1-9][0-9]{0,12}$/.test(value) && BigInt(value) <= 1_000_000_000_000n,
    "Amount exceeds the VND limit",
  );

const quantitySchema = z.number().int().min(1).max(1_000).nullable().optional();

const serviceSelectionSchema = z.object({
  code: z.string().trim().min(1).max(40),
  quantity: quantitySchema,
}).strict();

const quickCfmBookingSchema = z.object({
  guestName: z.string().trim().min(1).max(200),
  checkIn: kbDateSchema,
  checkOut: kbDateSchema,
  roomCode: z.string().trim().min(1).max(40),
  roomCount: quantitySchema,
  roomRateVnd: positiveIntegerVndSchema,
  services: z.array(serviceSelectionSchema).max(20),
  confirmationNo: z.string().trim().min(1).max(120).optional(),
  pax: z.number().int().min(1).max(1_000).optional(),
  adultCount: z.number().int().min(0).max(1_000).optional(),
  childCountUnder12: z.number().int().min(0).max(1_000).optional(),
  specialRequest: z.string().trim().min(1).max(1_000).optional(),
  totalAmountManual: positiveIntegerVndSchema.optional(),
  invoiceInfo: z.string().trim().min(1).max(1_000).optional(),
}).strict();

const quickCfmContextSchema = z.object({
  policyTopicKeys: z.array(z.string().trim().min(1).max(120)).max(20).default([])
    .refine((keys) => new Set(keys).size === keys.length, "Policy topics must be unique"),
  childAge: z.number().int().min(0).max(120).optional(),
  bookingChannel: z.string().trim().min(1).max(120).optional(),
  paymentMethod: z.string().trim().min(1).max(120).optional(),
  serviceCode: z.string().trim().min(1).max(40).optional(),
}).strict();

export const quickCfmGenerateRequestSchema = z.object({
  propertyId: z.uuid(),
  locale: kbLocaleSchema,
  variant: templateVariantSchema,
  asOf: kbDateSchema,
  booking: quickCfmBookingSchema,
  context: quickCfmContextSchema,
}).strict().superRefine((request, context) => {
  if (request.booking.checkOut <= request.booking.checkIn) {
    context.addIssue({
      code: "custom",
      path: ["booking", "checkOut"],
      message: "Check-out must follow check-in",
    });
  }
});

export const quickCfmIssueCodeSchema = z.enum([
  "PROPERTY_UNAVAILABLE",
  "UNKNOWN_ROOM",
  "AMBIGUOUS_ROOM",
  "UNKNOWN_SERVICE",
  "AMBIGUOUS_SERVICE",
  "SERVICE_RATE_UNAVAILABLE",
  "SERVICE_RATE_CONFLICT",
  "SERVICE_RATE_DATE_MISMATCH",
  "SERVICE_CONTEXT_MISMATCH",
  "MISSING_REQUIRED_FIELD",
  "POLICY_UNAVAILABLE",
  "POLICY_INVALID",
  "POLICY_CONTEXT_MISSING",
  "POLICY_NOT_APPLICABLE",
  "POLICY_CONFLICT",
  "TEMPLATE_UNAVAILABLE",
  "REQUEST_INVALID",
]);

export const quickCfmWarningCodeSchema = z.enum([
  "RATE_ENDS_AT_CHECKOUT",
  "DUPLICATE_SERVICE_CODE",
  "SIGNATURE_NOT_CONFIGURED",
]);

const quickCfmIssueSchema = z.object({
  code: quickCfmIssueCodeSchema,
  field: z.string().trim().min(1).max(80),
  message: z.string().trim().min(1).max(240),
  blocking: z.literal(true),
}).strict();

const quickCfmWarningSchema = z.object({
  code: quickCfmWarningCodeSchema,
  field: z.string().trim().min(1).max(80).optional(),
  message: z.string().trim().min(1).max(240),
}).strict();

const revisionSchema = z.object({
  id: z.uuid(),
  revision: z.number().int().positive(),
}).strict();

export const quickCfmResponseSchema = z.object({
  subject: z.string(),
  html: z.string(),
  text: z.string(),
  missingFields: z.array(templateFieldSchema),
  warnings: z.array(quickCfmWarningSchema),
  revisions: z.object({
    template: revisionSchema.nullable(),
    paymentProfile: revisionSchema.nullable(),
    services: z.array(z.object({ code: z.string().min(1).max(40), ...revisionSchema.shape }).strict()),
    policies: z.array(z.object({ topicKey: z.string().min(1).max(120), ...revisionSchema.shape }).strict()),
  }).strict(),
  ready: z.boolean(),
  issues: z.array(quickCfmIssueSchema),
}).strict();

export type QuickCfmGenerateRequest = z.infer<typeof quickCfmGenerateRequestSchema>;
export type QuickCfmContext = z.infer<typeof quickCfmContextSchema>;
export type QuickCfmIssueCode = z.infer<typeof quickCfmIssueCodeSchema>;
export type QuickCfmWarningCode = z.infer<typeof quickCfmWarningCodeSchema>;
export type QuickCfmIssue = z.infer<typeof quickCfmIssueSchema>;
export type QuickCfmWarning = z.infer<typeof quickCfmWarningSchema>;
export type QuickCfmResponse = z.infer<typeof quickCfmResponseSchema>;
