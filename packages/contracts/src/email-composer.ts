import { z } from "zod";
import { kbDateSchema, kbLocaleSchema } from "./knowledge-base";

const employeeAmountSchema = z.string()
  .regex(/^(0|[1-9][0-9]{0,12})$/, "Enter an integer VND amount")
  .refine(
    (value) => /^(0|[1-9][0-9]{0,12})$/.test(value) && BigInt(value) <= 1_000_000_000_000n,
    "Amount exceeds the employee-entered price limit",
  );

const serviceSelectionSchema = z.object({
  serviceCodeId: z.uuid(),
  quantity: z.number().int().min(1).max(1_000).optional(),
}).strict();

export const emailGenerationVariablesSchema = z.object({
  childAge: z.number().int().min(0).max(120).optional(),
  guestCount: z.number().int().min(1).max(100).optional(),
  propertyCode: z.string().trim().min(1).max(40).optional(),
  roomCode: z.string().trim().min(1).max(40).optional(),
  serviceCode: z.string().trim().min(1).max(40).optional(),
  bookingChannel: z.string().trim().min(1).max(120).optional(),
  paymentMethod: z.string().trim().min(1).max(120).optional(),
  checkIn: kbDateSchema.optional(),
  checkOut: kbDateSchema.optional(),
  serviceItems: z.array(serviceSelectionSchema).max(20).default([]),
  employeeEnteredPriceVnd: employeeAmountSchema.optional(),
}).strict().superRefine((variables, context) => {
  if ((variables.checkIn === undefined) !== (variables.checkOut === undefined)) {
    context.addIssue({ code: "custom", path: ["checkOut"], message: "Both stay dates are required" });
  }
  if (variables.checkIn && variables.checkOut && variables.checkOut <= variables.checkIn) {
    context.addIssue({ code: "custom", path: ["checkOut"], message: "Check-out must follow check-in" });
  }
  const serviceIds = variables.serviceItems.map(({ serviceCodeId }) => serviceCodeId);
  if (new Set(serviceIds).size !== serviceIds.length) {
    context.addIssue({ code: "custom", path: ["serviceItems"], message: "Select each service only once" });
  }
});

export const emailGenerateRequestSchema = z.object({
  propertyId: z.uuid(),
  locale: kbLocaleSchema,
  asOf: kbDateSchema,
  topicKeys: z.array(z.string().trim().min(1).max(120)).min(1).max(20),
  variables: emailGenerationVariablesSchema,
  guestName: z.string().trim().min(1).max(200).optional(),
}).strict();

export const emailFavoriteCreateSchema = z.object({
  label: z.string().trim().min(1).max(120),
  propertyId: z.uuid(),
  locale: kbLocaleSchema,
  topicIds: z.array(z.uuid()).min(1).max(20).refine(
    (topicIds) => new Set(topicIds).size === topicIds.length,
    "A topic may appear only once in a favorite",
  ),
}).strict();

export const emailFavoriteListQuerySchema = z.object({
  propertyId: z.uuid().optional(),
  locale: kbLocaleSchema.optional(),
}).strict().refine(
  (query) => query.propertyId === undefined || query.locale !== undefined,
  "Property filtering requires a locale",
);

export type EmailGenerationVariables = z.input<typeof emailGenerationVariablesSchema>;
export type ParsedEmailGenerationVariables = z.output<typeof emailGenerationVariablesSchema>;
export type EmailGenerateRequest = z.infer<typeof emailGenerateRequestSchema>;
export type EmailFavoriteCreate = z.infer<typeof emailFavoriteCreateSchema>;
export type EmailFavoriteListQuery = z.infer<typeof emailFavoriteListQuerySchema>;
