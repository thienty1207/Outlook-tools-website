import { describe, expect, test } from "bun:test";
import {
  bookingParseResponseSchema,
  bookingParserRequestSchema,
} from "../../packages/contracts/src/booking-parser";
import {
  parseBookingDate,
  parseBookingLine,
  parseBookingDateRange,
  parseBookingManualTotal,
  parseBookingRoomRate,
  resolveBookingRoomToken,
  resolveBookingServiceToken,
  resolveBookingServiceTokens,
} from "../../packages/domain/src/booking-parser";
import {
  syntheticBookingRooms,
  syntheticBookingSamples,
  syntheticBookingServices,
} from "../fixtures/spec08-booking-samples";

describe("SPEC-08 booking parser contracts", () => {
  test("T08-07: request accepts one bounded line and rejects empty, oversized, or unknown fields", () => {
    const propertyId = "a485b89a-63c7-41ea-a112-eab398e5eeb5";
    expect(bookingParserRequestSchema.safeParse({ propertyId, locale: "vi", input: "Synthetic Guest | dates | room" }).success).toBe(true);
    expect(bookingParserRequestSchema.safeParse({ propertyId, locale: "vi", input: "  " }).success).toBe(false);
    expect(bookingParserRequestSchema.safeParse({ propertyId, locale: "vi", input: "x".repeat(501) }).success).toBe(false);
    expect(bookingParserRequestSchema.safeParse({ propertyId, locale: "vi", input: "line one\nline two" }).success).toBe(false);
    expect(bookingParserRequestSchema.safeParse({ propertyId, locale: "vi", input: "Synthetic", fallback: true }).success).toBe(false);
    expect(bookingParserRequestSchema.safeParse({ propertyId: "not-a-uuid", locale: "vi", input: "Synthetic" }).success).toBe(false);
    expect(bookingParserRequestSchema.safeParse({ propertyId, locale: "fr", input: "Synthetic" }).success).toBe(false);
  });

  test("response carries partial parsed fields and explicit field/token issues", () => {
    const result = {
      parsed: {
        guestName: "Synthetic Guest",
        bookingCode: "SYN-BOOKING-08",
        adultCount: 2,
        childCountUnder12: 1,
        checkIn: "2026-12-01",
        checkOut: null,
        nights: null,
        roomCode: null,
        roomCount: null,
        roomRateVnd: null,
        totalAmountManual: null,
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
    expect(resolveBookingRoomToken("1001×DLX", rooms)).toMatchObject({
      state: "issue", issue: { code: "INVALID_QUANTITY", field: "roomCount", blocking: true },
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
    expect(resolveBookingServiceToken("AIRPORT_PICKUP x1001", services)).toMatchObject({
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

  test("T08-03: parses Văn's English ordinal and Vietnamese full-date examples", () => {
    expect(parseBookingDate("02nd Feb 2027", "en")).toBe("2027-02-02");
    expect(parseBookingDate("01st Mar 2026", "en")).toBe("2026-03-01");
    expect(parseBookingDate("08th Dec 2026", "en")).toBe("2026-12-08");
    expect(parseBookingDate("20/03/2026", "vi")).toBe("2026-03-20");
    for (const value of ["02st Feb 2027", "11st Feb 2027", "31st Feb 2027", "02 Feb 27"]) {
      expect(parseBookingDate(value, "en")).toBeNull();
    }
    expect(parseBookingDate("31/02/2026", "vi")).toBeNull();
  });

  test("T08-05/T08-11: accepts only explicit VND room/night and manual-total notation without arithmetic", () => {
    expect(parseBookingRoomRate("8,765,432 VND/room/night")).toBe("8765432");
    expect(parseBookingRoomRate("500 VND/room/night")).toBe("500");
    for (const value of ["1.5m VND/room/night", "1500k", "8,765,432", "8,765,432 VND/night", "87,65,432 VND/room/night"]) {
      expect(parseBookingRoomRate(value)).toBeNull();
    }
    expect(parseBookingManualTotal("9,876,543 VND")).toBe("9876543");
    expect(parseBookingManualTotal("9,876,543 VND/room/night")).toBeNull();
  });

  test("T08-01/T08-02/T08-06/T08-09: parses a synthetic labelled line and preserves booking fields separately", () => {
    const line = [
      "Mã booking: SYN-BOOKING-08",
      "Tên khách: Synthetic Guest",
      "Người lớn: 2",
      "Trẻ dưới 12 tuổi: 1",
      "Check-in: 02nd Feb 2027",
      "Check-out: 05th Feb 2027",
      "Số đêm: 3",
      "Loại phòng: 2×DLX",
      "Giá phòng: 8,765,432 VND/room/night",
      "Dịch vụ: BREAKFAST x2, AIRPORT_PICKUP x1",
      "Tổng: 9,876,543 VND",
    ].join(" | ");
    const parsed = parseBookingLine(line, [{ code: "DLX", aliases: [] }], [
      { code: "BREAKFAST", aliases: [] },
      { code: "AIRPORT_PICKUP", aliases: [] },
    ], "en");
    expect(parsed).toMatchObject({
      readyForReview: true,
      parsed: {
        bookingCode: "SYN-BOOKING-08",
        guestName: "Synthetic Guest",
        adultCount: 2,
        childCountUnder12: 1,
        checkIn: "2027-02-02",
        checkOut: "2027-02-05",
        nights: 3,
        roomCode: "DLX",
        roomCount: 2,
        roomRateVnd: "8765432",
        totalAmountManual: "9876543",
        services: [
          { code: "BREAKFAST", quantity: 2 },
          { code: "AIRPORT_PICKUP", quantity: 1 },
        ],
      },
      issues: [],
    });
    expect("confirmationNo" in parsed.parsed).toBe(false);
  });

  test("parses ten isolated synthetic booking samples and keeps rates, totals, and codes separate", () => {
    expect(syntheticBookingSamples).toHaveLength(10);
    const results = syntheticBookingSamples.map((sample) =>
      parseBookingLine(sample.line, syntheticBookingRooms, syntheticBookingServices, sample.locale),
    );

    expect(new Set(results.map((result) => result.parsed.bookingCode)).size).toBe(10);
    for (const [index, sample] of syntheticBookingSamples.entries()) {
      expect(results[index]).toMatchObject({
        readyForReview: true,
        parsed: {
          bookingCode: sample.bookingCode,
          guestName: sample.guestName,
          nights: sample.nights,
          roomCode: sample.roomCode,
          roomCount: sample.roomCount,
          roomRateVnd: sample.roomRateVnd,
          totalAmountManual: sample.totalAmountManual,
        },
        issues: [],
      });
      expect(results[index]!.parsed.services.map(({ code }) => code)).toEqual(sample.serviceCodes);
      expect("confirmationNo" in results[index]!.parsed).toBe(false);
    }
  });

  test("T08-01/T08-07: returns partial results, flags missing or unknown fields, and never echoes guest content in issues", () => {
    const parsed = parseBookingLine(
      "Mã booking: | Tên khách: Synthetic Private Guest | Người lớn: 2 | Trẻ dưới 12 tuổi: 0 | Check-in: invalid | Check-out: 05/02/2027 | Số đêm: 3 | Loại phòng: UNKNOWN-ROOM | Giá phòng: 1,5tr | Dịch vụ: | Tổng:",
      [],
      [],
    );
    expect(parsed.readyForReview).toBe(false);
    expect(parsed.parsed.bookingCode).toBeNull();
    expect(parsed.parsed.childCountUnder12).toBe(0);
    expect(parsed.parsed.roomCode).toBeNull();
    expect(parsed.issues.map(({ code }) => code)).toContain("MISSING_FIELD");
    expect(parsed.issues.map(({ code }) => code)).toContain("AMBIGUOUS_DATE");
    expect(parsed.issues.map(({ code }) => code)).toContain("UNKNOWN_ROOM");
    expect(parsed.issues.map(({ code }) => code)).toContain("INVALID_RATE");
    expect(JSON.stringify(parsed.issues)).not.toContain("Synthetic Private Guest");
  });

  test("T08-06: duplicate service entries remain distinct and produce a review issue", () => {
    const parsed = parseBookingLine(
      "Mã booking: SYN-BOOKING-08 | Tên khách: Synthetic Guest | Người lớn: 1 | Trẻ dưới 12 tuổi: 0 | Check-in: 20/03/2026 | Check-out: 21/03/2026 | Số đêm: 1 | Loại phòng: DLX | Giá phòng: 500 VND/room/night | Dịch vụ: SPA x1, SPA x1 | Tổng:",
      [{ code: "DLX", aliases: [] }],
      [{ code: "SPA", aliases: [] }],
    );
    expect(parsed.readyForReview).toBe(true);
    expect(parsed.parsed.services).toEqual([
      { code: "SPA", quantity: 1 },
      { code: "SPA", quantity: 1 },
    ]);
    expect(parsed.issues).toContainEqual(expect.objectContaining({ code: "DUPLICATE_SERVICE", blocking: false }));
    expect(parsed.parsed.roomCount).toBeNull();
  });

  test("T08-10: line parser derives calendar nights across the year boundary and checks entered nights", () => {
    const base = "Mã booking: SYN-1 | Tên khách: Synthetic Guest | Người lớn: 1 | Trẻ dưới 12 tuổi: 0 | Check-in: 30/12/2026 | Check-out: 02/01/2027 | Số đêm: 3 | Loại phòng: DLX | Giá phòng: 500 VND/room/night | Dịch vụ: | Tổng:";
    expect(parseBookingLine(base, [{ code: "DLX", aliases: [] }], []).parsed.nights).toBe(3);
    expect(parseBookingLine(base.replace("Số đêm: 3", "Số đêm: 4"), [{ code: "DLX", aliases: [] }], []).issues)
      .toContainEqual(expect.objectContaining({ code: "NIGHTS_MISMATCH", field: "nights", blocking: true }));
  });

  test("T08-06: multiple room types are reported for separate staff review", () => {
    const line = "Mã booking: SYN-3 | Tên khách: Synthetic Guest | Người lớn: 1 | Trẻ dưới 12 tuổi: 0 | Check-in: 20/03/2026 | Check-out: 21/03/2026 | Số đêm: 1 | Loại phòng: DLX, STD | Giá phòng: 500 VND/room/night | Dịch vụ: | Tổng:";
    const parsed = parseBookingLine(line, [
      { code: "DLX", aliases: [] },
      { code: "STD", aliases: [] },
    ], []);
    expect(parsed.readyForReview).toBe(false);
    expect(parsed.issues).toContainEqual(expect.objectContaining({ code: "UNSUPPORTED_MULTIPLE_ROOM_TYPES", field: "roomCode", blocking: true }));
  });

  test("T08-07: does not truncate overlong booking codes or silently apply more than 20 services", () => {
    const line = "Mã booking: SYN | Tên khách: Synthetic Guest | Người lớn: 1 | Trẻ dưới 12 tuổi: 0 | Check-in: 20/03/2026 | Check-out: 21/03/2026 | Số đêm: 1 | Loại phòng: DLX | Giá phòng: 500 VND/room/night | Dịch vụ: | Tổng:";
    const longCode = parseBookingLine(line.replace("Mã booking: SYN", `Mã booking: ${"X".repeat(121)}`), [{ code: "DLX", aliases: [] }], []);
    expect(longCode.parsed.bookingCode).toBeNull();
    expect(longCode.issues).toContainEqual(expect.objectContaining({ code: "INVALID_FORMAT", field: "bookingCode", blocking: true }));

    const services = Array.from({ length: 21 }, () => "SPA x1").join(", ");
    const tooManyServices = parseBookingLine(line.replace("Dịch vụ: |", `Dịch vụ: ${services} |`), [{ code: "DLX", aliases: [] }], [{ code: "SPA", aliases: [] }]);
    expect(tooManyServices.parsed.services).toHaveLength(20);
    expect(tooManyServices.readyForReview).toBe(false);
    expect(tooManyServices.issues).toContainEqual(expect.objectContaining({ code: "INVALID_FORMAT", field: "services", blocking: true }));
  });

  test("T08-02: Vietnamese aliases and Unicode names are preserved", () => {
    const line = "Mã bk: SYN-2 | Tên khách: Nguyễn Ánh | Số người lớn: 2 | Số trẻ em dưới 12 tuổi: 0 | Ngày check-in: 20/03/2026 | Ngày check-out: 21/03/2026 | Số đêm: 1 | Loại phòng: Phòng Deluxe | Giá phòng: 500 VND/room/night | Dịch vụ: | Tổng:";
    const parsed = parseBookingLine(line, [{ code: "DLX", aliases: ["Phòng Deluxe"] }], []);
    expect(parsed.parsed.guestName).toBe("Nguyễn Ánh");
    expect(parsed.parsed.roomCode).toBe("DLX");
    expect(parsed.parsed.adultCount).toBe(2);
    expect(parsed.issues).toHaveLength(0);
  });
});
