import { expect, test } from "bun:test";
import {
  quickCfmGenerateRequestSchema,
  quickCfmResponseSchema,
} from "../../packages/contracts/src/quick-cfm";
import { buildQuickCfmValues, resolveQuickCfmCode } from "../../packages/domain/src/quick-cfm";

const request = {
  propertyId: "00000000-0000-4000-8000-000000000001",
  locale: "en",
  variant: "RESORT",
  asOf: "2030-01-15",
  booking: {
    guestName: "Synthetic Guest",
    checkIn: "2030-02-01",
    checkOut: "2030-02-03",
    roomCode: "ROOM-A",
    roomCount: null,
    roomRateVnd: "2500000",
    services: [{ code: "SERVICE-A", quantity: null }],
    pax: 2,
  },
  context: { policyTopicKeys: [] },
} as const;

test("strict request validates manual room rate and preserves missing quantities as null", () => {
  const result = quickCfmGenerateRequestSchema.safeParse(request);
  expect(result.success).toBe(true);
  if (!result.success) return;
  expect(result.data.booking.roomCount).toBeNull();
  expect(result.data.booking.services[0]?.quantity).toBeNull();
  expect(result.data.booking.roomRateVnd).toBe("2500000");
});

test("request rejects client-supplied labels, catalog prices, revisions, and bank data", () => {
  for (const field of ["roomLabel", "serviceRateVnd", "rateRevision", "bankProfile"]) {
    const result = quickCfmGenerateRequestSchema.safeParse({
      ...request,
      booking: { ...request.booking, [field]: "tampered" },
    });
    expect(result.success).toBe(false);
  }
  expect(quickCfmGenerateRequestSchema.safeParse({
    ...request,
    context: { ...request.context, guessedPropertyCode: "SYNTHETIC" },
  }).success).toBe(false);
});

test("T06/SPEC-09: request keeps adults, children under 12 and special request separate", () => {
  const result = quickCfmGenerateRequestSchema.safeParse({
    ...request,
    booking: {
      ...request.booking,
      pax: undefined,
      adultCount: 2,
      childCountUnder12: 1,
      specialRequest: "Synthetic TEST-08 extra bed note",
    },
  });
  expect(result.success).toBe(true);
  if (!result.success) return;
  expect(result.data.booking.adultCount).toBe(2);
  expect(result.data.booking.childCountUnder12).toBe(1);
  expect(result.data.booking.specialRequest).toBe("Synthetic TEST-08 extra bed note");
  expect(quickCfmGenerateRequestSchema.safeParse({
    ...request,
    booking: { ...request.booking, adultCount: 1.5, childCountUnder12: -1 },
  }).success).toBe(false);
});

test("manual VND amounts must be positive integer strings within the configured limit", () => {
  for (const roomRateVnd of ["0", "-1", "1.5", "1,000", "1000000000001", "999999999999999999"]) {
    expect(quickCfmGenerateRequestSchema.safeParse({
      ...request,
      booking: { ...request.booking, roomRateVnd },
    }).success).toBe(false);
  }
  expect(quickCfmGenerateRequestSchema.safeParse({
    ...request,
    booking: { ...request.booking, roomRateVnd: "1000000000000" },
  }).success).toBe(true);
});

test("request rejects invalid and reversed Gregorian stays", () => {
  for (const [checkIn, checkOut] of [
    ["2030-02-30", "2030-03-02"],
    ["2030-02-03", "2030-02-03"],
    ["2030-02-04", "2030-02-03"],
  ]) {
    expect(quickCfmGenerateRequestSchema.safeParse({
      ...request,
      booking: { ...request.booking, checkIn, checkOut },
    }).success).toBe(false);
  }
});

test("room and service codes resolve only by exact normalized canonical code or approved alias", () => {
  const candidates = [
    { code: "ROOM-A", aliases: ["Deluxe room"] },
    { code: "ROOM-B", aliases: ["Garden room"] },
  ];
  expect(resolveQuickCfmCode(" deluxe   room ", candidates, "roomCode")).toEqual({
    state: "resolved",
    code: "ROOM-A",
  });
  expect(resolveQuickCfmCode("UNKNOWN", candidates, "serviceCode")).toMatchObject({
    state: "issue",
    issue: { code: "UNKNOWN_SERVICE", field: "serviceCode", blocking: true },
  });
});

test("ambiguous aliases are blocked instead of choosing a room or service", () => {
  const result = resolveQuickCfmCode("Shared", [
    { code: "ROOM-A", aliases: ["Shared"] },
    { code: "ROOM-B", aliases: ["shared"] },
  ], "roomCode");
  expect(result).toMatchObject({
    state: "issue",
    issue: { code: "AMBIGUOUS_ROOM", field: "roomCode", blocking: true },
  });
});

test("CFM values preserve entered amounts and render each service with its unit and quantity", () => {
  const parsed = quickCfmGenerateRequestSchema.parse(request);
  const result = buildQuickCfmValues(parsed, {
    propertyCode: "SYNTHETIC-PROPERTY",
    roomLabel: "Synthetic room label",
    services: [{
      code: "SERVICE-A",
      label: "Synthetic service label",
      amountVnd: "25000",
      unit: "PER_PERSON",
      rateId: "00000000-0000-4000-8000-000000000010",
      revision: 2,
      quantity: 4,
    }],
    policyText: "Synthetic approved policy",
    paymentProfileText: "Synthetic approved payment field",
    signatureText: "Synthetic staff signature",
  });

  expect(result.guestName).toBe("Synthetic Guest");
  expect(result.roomRateVnd).toBe("2,500,000");
  expect(result.nights).toBe("2");
  expect(result.services).toContain("25,000 VND / PER_PERSON");
  expect(result.services).toContain("quantity 4");
  expect(result.services).not.toContain("100,000");
  expect(result).not.toHaveProperty("roomTotal");
  expect(result).not.toHaveProperty("bookingTotal");
});

test("T06/SPEC-09: CFM values use the selected form's date and VND display formats", () => {
  const parsed = quickCfmGenerateRequestSchema.parse({
    ...request,
    booking: {
      ...request.booking,
      checkIn: "2030-02-01",
      checkOut: "2030-02-04",
      roomRateVnd: "2345678",
      totalAmountManual: "7654321",
    },
  });
  const result = buildQuickCfmValues(parsed, {
    propertyCode: "SYNTHETIC-PROPERTY",
    roomLabel: "Synthetic room label",
    services: [{
      code: "SERVICE-A",
      label: "Synthetic service label",
      amountVnd: "80000",
      unit: "PER_STAY",
      rateId: "00000000-0000-4000-8000-000000000010",
      revision: 2,
      quantity: 2,
    }],
  });

  expect(result.checkIn).toBe("01st Feb 2030");
  expect(result.checkOut).toBe("04th Feb 2030");
  expect(result.roomRateVnd).toBe("2,345,678");
  expect(result.totalAmountManual).toBe("7,654,321");
  expect(result.services).toBe("Synthetic service label — 80,000 VND / PER_STAY · quantity 2");
  expect(result.services).not.toContain("160,000");
});

test("T06/SPEC-09: CFM values keep adult, child, request and bank fields separate", () => {
  const parsed = quickCfmGenerateRequestSchema.safeParse({
    ...request,
    booking: {
      ...request.booking,
      pax: undefined,
      adultCount: 2,
      childCountUnder12: 1,
      specialRequest: "Synthetic crib note",
    },
  });
  expect(parsed.success).toBe(true);
  if (!parsed.success) return;
  const result = buildQuickCfmValues(parsed.data, {
    propertyCode: "SYNTHETIC-PROPERTY",
    roomLabel: "Synthetic room label",
    services: [],
    paymentProfileDetails: {
      beneficiaryName: "Synthetic beneficiary",
      accountNo: "TEST-ACCOUNT",
      bankName: "Synthetic bank",
    },
  });
  expect(result.adultCount).toBe("2");
  expect(result.childCountUnder12).toBe("1");
  expect(result.specialRequest).toBe("Synthetic crib note");
  expect(result.paymentBeneficiaryName).toBe("Synthetic beneficiary");
  expect(result.paymentAccountNo).toBe("TEST-ACCOUNT");
  expect(result.paymentBankName).toBe("Synthetic bank");
  expect(result.pax).toBeUndefined();
});

test("missing quantities stay absent and duplicate service entries are not merged", () => {
  const parsed = quickCfmGenerateRequestSchema.parse({
    ...request,
    booking: {
      ...request.booking,
      services: [
        { code: "SERVICE-A", quantity: null },
        { code: "SERVICE-A", quantity: null },
      ],
    },
  });
  const result = buildQuickCfmValues(parsed, {
    propertyCode: "SYNTHETIC-PROPERTY",
    roomLabel: "Synthetic room label",
    services: [
      { code: "SERVICE-A", label: "Synthetic service label", amountVnd: "25000", unit: "PER_STAY", rateId: "rate-a", revision: 1, quantity: null },
      { code: "SERVICE-A", label: "Synthetic service label", amountVnd: "25000", unit: "PER_STAY", rateId: "rate-a", revision: 1, quantity: null },
    ],
  });
  expect(result.services?.match(/Synthetic service label/g)).toHaveLength(2);
  expect(result.services).not.toContain("quantity");
  expect(result.services).not.toContain("50000");
});

test("Unicode canonical code aliases use NFC and case-insensitive exact matching", () => {
  const result = resolveQuickCfmCode(" Cafe\u0301  room ", [
    { code: "ROOM-CAFÉ", aliases: ["Café room"] },
  ], "roomCode");
  expect(result).toEqual({ state: "resolved", code: "ROOM-CAFÉ" });
});

test("response contract carries empty state and blocking issues without exposing source details", () => {
  const result = quickCfmResponseSchema.safeParse({
    subject: "",
    html: "",
    text: "",
    missingFields: [],
    warnings: [],
    revisions: { template: null, paymentProfile: null, services: [], policies: [] },
    ready: false,
    issues: [{ code: "TEMPLATE_UNAVAILABLE", field: "template", message: "No approved CFM template is configured.", blocking: true }],
  });
  expect(result.success).toBe(true);
  expect(quickCfmResponseSchema.safeParse({
    subject: "",
    html: "",
    text: "",
    missingFields: [],
    warnings: [],
    revisions: { template: null, paymentProfile: null, services: [], policies: [] },
    ready: false,
    issues: [],
    guestName: "Synthetic Guest",
  }).success).toBe(false);
});
