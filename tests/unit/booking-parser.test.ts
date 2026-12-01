import { describe, expect, test } from "bun:test";
import {
  bookingParseResponseSchema,
  bookingParserRequestSchema,
} from "../../packages/contracts/src/booking-parser";
import {
  parseBookingDateRange,
  resolveBookingRoomToken,
  resolveBookingServiceToken,
  resolveBookingServiceTokens,
} from "../../packages/domain/src/booking-parser";

describe("SPEC-08 booking parser contracts", () => {
  test("T08-07: request accepts one bounded line and rejects empty, oversized, or unknown fields", () => {
    const propertyId = "a485b89a-63c7-41ea-a112-eab398e5eeb5";
    expect(bookingParserRequestSchema.safeParse({ propertyId, input: "Synthetic Guest | dates | room" }).success).toBe(true);
    expect(bookingParserRequestSchema.safeParse({ propertyId, input: "  " }).success).toBe(false);
    expect(bookingParserRequestSchema.safeParse({ propertyId, input: "x".repeat(501) }).success).toBe(false);
    expect(bookingParserRequestSchema.safeParse({ propertyId, input: "Synthetic", fallback: true }).success).toBe(false);
    expect(bookingParserRequestSchema.safeParse({ propertyId: "not-a-uuid", input: "Synthetic" }).success).toBe(false);
  });

  test("response carries partial parsed fields and explicit field/token issues", () => {
    const result = {
      parsed: {
        guestName: "Synthetic Guest",
        checkIn: "2026-12-01",
        checkOut: null,
        nights: null,
        roomCode: null,
        roomCount: null,
        roomRateVnd: null,
        services: [],
      },
      issues: [{
        code: "UNKNOWN_ROOM",
        field: "roomCode",
        message: "Choose an active room code for this property.",
        blocking: true,
        token: "SYNTHETIC-UNKNOWN-ROOM",
      }],
      readyForReview: false,
    };
    expect(bookingParseResponseSchema.safeParse(result).success).toBe(true);
    expect(bookingParseResponseSchema.safeParse({ ...result, debug: "internal" }).success).toBe(false);
    expect(bookingParseResponseSchema.safeParse({
      ...result,
      parsed: { ...result.parsed, nights: 1.5 },
    }).success).toBe(false);
  });

  test("T08-03/T08-04: parses only complete supported date ranges and rejects invalid or ambiguous dates", () => {
    expect(parseBookingDateRange("12-15/06/2026")).toEqual({
      state: "parsed",
      checkIn: "2026-06-12",
      checkOut: "2026-06-15",
      nights: 3,
    });
    expect(parseBookingDateRange("12 / 06 / 2026 - 15 / 06 / 2026")).toMatchObject({
      state: "parsed", checkIn: "2026-06-12", checkOut: "2026-06-15", nights: 3,
    });
    expect(parseBookingDateRange("01/02/26-02/02/26")).toMatchObject({
      state: "issue", issue: { code: "AMBIGUOUS_DATE", field: "input", blocking: true },
    });
    expect(parseBookingDateRange("30/04-02/05/2026")).toMatchObject({
      state: "issue", issue: { code: "AMBIGUOUS_DATE", field: "input", blocking: true },
    });
    expect(parseBookingDateRange("30-02/03/2026")).toMatchObject({
      state: "issue", issue: { code: "INVALID_DATE", field: "checkOut", blocking: true },
    });
  });

  test("T08-03: never rolls invalid, equal, or reversed dates forward", () => {
    for (const value of [
      "30/02/2026-02/03/2026",
      "10/06/2026-10/06/2026",
      "15/06/2026-12/06/2026",
      "00/06/2026-02/07/2026",
    ]) {
      expect(parseBookingDateRange(value)).toMatchObject({
        state: "issue", issue: { code: "INVALID_DATE", blocking: true },
      });
    }
  });

  test("T08-10: cross-year nights are calendar-day differences", () => {
    expect(parseBookingDateRange("2026-12-30 .. 2027-01-02")).toEqual({
      state: "parsed",
      checkIn: "2026-12-30",
      checkOut: "2027-01-02",
      nights: 3,
    });
  });

  test("T08-02/T08-06: room and service codes resolve only by exact canonical code or exact alias", () => {
    const rooms = [{ code: "DLX", aliases: ["Phòng Deluxe"] }];
    const services = [{ code: "AIRPORT_PICKUP", aliases: ["Đón sân bay"] }];
    expect(resolveBookingRoomToken("phòng deluxe", rooms)).toEqual({
      state: "resolved", code: "DLX", quantity: null,
    });
    expect(resolveBookingServiceToken("Đón sân bay", services)).toEqual({
      state: "resolved", code: "AIRPORT_PICKUP", quantity: null,
    });
    expect(resolveBookingRoomToken("DEL", rooms)).toMatchObject({
      state: "issue", issue: { code: "UNKNOWN_ROOM", field: "roomCode", blocking: true },
    });
    expect(resolveBookingRoomToken("DLX", [
      { code: "DLX", aliases: [] },
      { code: "DLX-PREMIUM", aliases: ["dlx"] },
    ])).toMatchObject({
      state: "issue", issue: { code: "AMBIGUOUS_ROOM", field: "roomCode", blocking: true },
    });
  });

  test("T08-09: quantity stays null unless the supported room/service marker is explicit", () => {
    const rooms = [{ code: "DLX", aliases: [] }];
    const services = [{ code: "AIRPORT_PICKUP", aliases: [] }];
    expect(resolveBookingRoomToken("2 x DLX", rooms)).toMatchObject({
      state: "resolved", code: "DLX", quantity: 2,
    });
    expect(resolveBookingRoomToken("2×DLX", rooms)).toMatchObject({
      state: "resolved", code: "DLX", quantity: 2,
    });
    expect(resolveBookingRoomToken("DLX", rooms)).toMatchObject({
      state: "resolved", code: "DLX", quantity: null,
    });
    expect(resolveBookingServiceToken("AIRPORT_PICKUP x3", services)).toMatchObject({
      state: "resolved", code: "AIRPORT_PICKUP", quantity: 3,
    });
    expect(resolveBookingServiceToken("2 x AIRPORT_PICKUP", services)).toMatchObject({
      state: "resolved", code: "AIRPORT_PICKUP", quantity: 2,
    });
    expect(resolveBookingServiceToken("AIRPORT_PICKUP", services)).toMatchObject({
      state: "resolved", code: "AIRPORT_PICKUP", quantity: null,
    });
    expect(resolveBookingServiceToken("0 x AIRPORT_PICKUP", services)).toMatchObject({
      state: "issue", issue: { code: "INVALID_QUANTITY", field: "services", blocking: true },
    });
  });

  test("T08-06: duplicate services are reported without merging or dropping either selection", () => {
    const parsed = resolveBookingServiceTokens(
      ["AIRPORT_PICKUP x2", "AIRPORT_PICKUP x2"],
      [{ code: "AIRPORT_PICKUP", aliases: [] }],
    );
    expect(parsed.services).toEqual([
      { code: "AIRPORT_PICKUP", quantity: 2 },
      { code: "AIRPORT_PICKUP", quantity: 2 },
    ]);
    expect(parsed.issues).toContainEqual(expect.objectContaining({
      code: "DUPLICATE_SERVICE", field: "services", blocking: false,
    }));
  });
});
