import { describe, expect, test } from "bun:test";
import {
  catalogRateCreateSchema,
  catalogRoomCreateSchema,
  catalogRoomListQuerySchema,
  catalogServiceListQuerySchema,
} from "../../packages/contracts/src/catalog";
import { resolveRateWindow } from "../../packages/domain/src/catalog";

const propertyId = "11111111-1111-4111-8111-111111111111";
const serviceCodeId = "22222222-2222-4222-8222-222222222222";
const baseRate = {
  id: "33333333-3333-4333-8333-333333333333",
  revision: 2,
  amountVnd: "125000",
  unit: "PER_NIGHT" as const,
  includedText: "Owner-entered inclusion",
  policyReference: "Owner-approved policy reference",
  effectiveFrom: "2026-04-01",
  effectiveTo: "2026-04-10",
};

describe("SPEC-05 catalog contracts", () => {
  test("normalizes real room codes to the canonical uppercase form", () => {
    const result = catalogRoomCreateSchema.parse({
      propertyId,
      code: "  deluxe-twin ",
      displayNameVi: "Phòng hai giường",
      displayNameEn: "Twin room",
    });

    expect(result.code).toBe("DELUXE-TWIN");
  });

  test("requires an explicit property and supported locale for room lookup", () => {
    expect(catalogRoomListQuerySchema.safeParse({ propertyId, locale: "vi" }).success).toBe(true);
    expect(catalogRoomListQuerySchema.safeParse({ locale: "vi" }).success).toBe(false);
    expect(catalogRoomListQuerySchema.safeParse({ propertyId, locale: "fr" }).success).toBe(false);
    expect(catalogRoomListQuerySchema.safeParse({ propertyId, locale: "vi", roomPrice: "0" }).success).toBe(false);
  });

  test("requires exactly one explicit rate date or complete stay window", () => {
    const common = { propertyId, locale: "en" };
    expect(catalogServiceListQuerySchema.safeParse({ ...common, asOf: "2026-04-02" }).success).toBe(true);
    expect(catalogServiceListQuerySchema.safeParse({ ...common, stayFrom: "2026-04-02", stayTo: "2026-04-04" }).success).toBe(true);
    expect(catalogServiceListQuerySchema.safeParse({ ...common }).success).toBe(false);
    expect(catalogServiceListQuerySchema.safeParse({ ...common, stayFrom: "2026-04-02" }).success).toBe(false);
    expect(catalogServiceListQuerySchema.safeParse({ ...common, asOf: "2026-04-02", stayFrom: "2026-04-02", stayTo: "2026-04-04" }).success).toBe(false);
    expect(catalogServiceListQuerySchema.safeParse({ ...common, asOf: "2026-04-02", quantity: "2" }).success).toBe(false);
  });

  test("accepts only exact integer VND strings in the database range", () => {
    const common = {
      serviceCodeId,
      unit: "PER_STAY",
      effectiveFrom: "2026-01-01",
    };
    for (const amountVnd of ["0", "1000000000000"]) {
      expect(catalogRateCreateSchema.safeParse({ ...common, amountVnd }).success).toBe(true);
    }
    for (const amountVnd of ["", "-1", "1.5", "1e3", "01", "1000000000001"]) {
      expect(catalogRateCreateSchema.safeParse({ ...common, amountVnd }).success).toBe(false);
    }
    expect(catalogRateCreateSchema.safeParse({ ...common, amountVnd: 125000 }).success).toBe(false);
    expect(catalogRateCreateSchema.safeParse({ ...common, amountVnd: "100", quantity: "3" }).success).toBe(false);
  });
});

describe("SPEC-05 rate window resolution", () => {
  test("returns the sole approved rate effective at the explicitly selected date", () => {
    expect(resolveRateWindow([baseRate], { asOf: "2026-04-09" })).toEqual({
      state: "effective",
      rate: baseRate,
    });
  });

  test("treats the rate end date as exclusive", () => {
    expect(resolveRateWindow([baseRate], { asOf: "2026-04-10" })).toEqual({ state: "missing", rate: null });
  });

  test("returns missing without an amount when no rate intersects the stay", () => {
    const result = resolveRateWindow([baseRate], { stayFrom: "2026-04-11", stayTo: "2026-04-12" });
    expect(result).toEqual({ state: "missing", rate: null });
    expect("amountVnd" in result).toBe(false);
  });

  test("returns one rate when it covers the full half-open stay window", () => {
    expect(resolveRateWindow([baseRate], { stayFrom: "2026-04-08", stayTo: "2026-04-10" })).toEqual({
      state: "effective",
      rate: baseRate,
    });
  });

  test("blocks a stay crossing two approved rate revisions without an amount", () => {
    const nextRate = {
      ...baseRate,
      id: "44444444-4444-4444-8444-444444444444",
      revision: 3,
      amountVnd: "150000",
      effectiveFrom: "2026-04-10",
      effectiveTo: null,
    };
    const result = resolveRateWindow([baseRate, nextRate], { stayFrom: "2026-04-09", stayTo: "2026-04-11" });
    expect(result).toEqual({ state: "conflict", rate: null });
    expect("amountVnd" in result).toBe(false);
  });

  test("blocks a partially covered stay rather than silently extending an old rate", () => {
    const result = resolveRateWindow([baseRate], { stayFrom: "2026-04-09", stayTo: "2026-04-11" });
    expect(result).toEqual({ state: "conflict", rate: null });
  });

  test("reports a conflict rather than selecting between multiple effective revisions", () => {
    const overlapping = { ...baseRate, id: "55555555-5555-4555-8555-555555555555", revision: 3 };
    expect(resolveRateWindow([baseRate, overlapping], { asOf: "2026-04-03" })).toEqual({ state: "conflict", rate: null });
  });
});
