import { z } from "zod";
import { kbDateSchema } from "./knowledge-base";

const parserCodeSchema = z.string().trim().min(1).max(40);
const positiveQuantitySchema = z.number().int().positive().max(1_000).safe();

const parserInputSchema = z.string().refine(
  (value) => value.trim().length > 0 && [...value].length <= 500 && !/[\r\n]/u.test(value),
  "Enter a booking line of at most 500 characters",
);

export const bookingParserRequestSchema = z.object({
  input: parserInputSchema,
  propertyId: z.uuid(),
  locale: z.enum(["vi", "en"]),
}).strict();

export const bookingParseIssueCodeSchema = z.enum([
  "MISSING_FIELD",
  "DUPLICATE_FIELD",
  "INVALID_FORMAT",
  "INVALID_COUNT",
  "INVALID_AMOUNT",
  "NIGHTS_MISMATCH",
  "PROPERTY_UNAVAILABLE",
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
  "bookingCode",
  "guestName",
  "adultCount",
  "childCountUnder12",
  "checkIn",
  "checkOut",
  "nights",
  "roomCode",
  "roomCount",
  "roomRateVnd",
  "services",
  "totalAmountManual",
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
  quantity: positiveQuantitySchema.nullable(),
}).strict();

const nonNegativeSafeIntegerSchema = z.number().int().nonnegative().safe();

export const bookingParseResponseSchema = z.object({
  parsed: z.object({
    bookingCode: z.string().min(1).max(120).nullable(),
    guestName: z.string().min(1).max(500).nullable(),
    adultCount: nonNegativeSafeIntegerSchema.nullable(),
    childCountUnder12: nonNegativeSafeIntegerSchema.nullable(),
    checkIn: kbDateSchema.nullable(),
    checkOut: kbDateSchema.nullable(),
    nights: z.number().int().positive().safe().nullable(),
    roomCode: parserCodeSchema.nullable(),
    roomCount: positiveQuantitySchema.nullable(),
    roomRateVnd: z.string().regex(/^[1-9][0-9]{0,12}$/).nullable(),
    totalAmountManual: z.string().regex(/^[1-9][0-9]{0,12}$/).nullable(),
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
