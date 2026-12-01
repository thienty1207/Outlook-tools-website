import { z } from "zod";
import { kbDateSchema } from "./knowledge-base";

const parserCodeSchema = z.string().trim().min(1).max(40);
const positiveSafeIntegerSchema = z.number().int().positive().safe();

const parserInputSchema = z.string().refine(
  (value) => value.trim().length > 0 && [...value].length <= 500,
  "Enter a booking line of at most 500 characters",
);

export const bookingParserRequestSchema = z.object({
  input: parserInputSchema,
  propertyId: z.uuid(),
}).strict();

export const bookingParseIssueCodeSchema = z.enum([
  "MISSING_FIELD",
  "INVALID_DATE",
  "AMBIGUOUS_DATE",
  "UNKNOWN_ROOM",
  "AMBIGUOUS_ROOM",
  "UNKNOWN_SERVICE",
  "AMBIGUOUS_SERVICE",
  "DUPLICATE_SERVICE",
  "UNKNOWN_TOKEN",
  "INVALID_QUANTITY",
  "AMBIGUOUS_QUANTITY",
  "UNSUPPORTED_MULTIPLE_ROOM_TYPES",
  "INVALID_RATE",
  "AMBIGUOUS_RATE",
]);

export const bookingParseFieldSchema = z.enum([
  "input",
  "guestName",
  "checkIn",
  "checkOut",
  "nights",
  "roomCode",
  "roomCount",
  "roomRateVnd",
  "services",
]);

export const bookingParseIssueSchema = z.object({
  code: bookingParseIssueCodeSchema,
  field: bookingParseFieldSchema,
  message: z.string().trim().min(1).max(240),
  blocking: z.boolean(),
  token: z.string().max(120).optional(),
}).strict();

const parsedServiceSchema = z.object({
  code: parserCodeSchema,
  quantity: positiveSafeIntegerSchema.nullable(),
}).strict();

export const bookingParseResponseSchema = z.object({
  parsed: z.object({
    guestName: z.string().min(1).max(500).nullable(),
    checkIn: kbDateSchema.nullable(),
    checkOut: kbDateSchema.nullable(),
    nights: positiveSafeIntegerSchema.nullable(),
    roomCode: parserCodeSchema.nullable(),
    roomCount: positiveSafeIntegerSchema.nullable(),
    roomRateVnd: z.string().regex(/^[1-9][0-9]{0,12}$/).nullable(),
    services: z.array(parsedServiceSchema),
  }).strict(),
  issues: z.array(bookingParseIssueSchema),
  readyForReview: z.boolean(),
}).strict();

export type BookingParserRequest = z.infer<typeof bookingParserRequestSchema>;
export type BookingParseIssueCode = z.infer<typeof bookingParseIssueCodeSchema>;
export type BookingParseField = z.infer<typeof bookingParseFieldSchema>;
export type BookingParseIssue = z.infer<typeof bookingParseIssueSchema>;
export type BookingParseResponse = z.infer<typeof bookingParseResponseSchema>;
