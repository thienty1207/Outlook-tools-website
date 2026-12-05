import { expect, test } from "bun:test";
import {
  settingsImportPreviewSchema,
  settingsImportRequestSchema,
  settingsTransferPayloadSchema,
} from "../../packages/contracts/src";

const transferPayload = {
  schemaVersion: 1,
  exportedAt: "2026-12-04T09:00:00.000Z",
  properties: [
    {
      sourceId: "6a9f6b48-802e-4d74-8c2f-9e872e293a30",
      code: "SYNTHETIC-TEST",
      name: "Synthetic test property",
      active: true,
      rooms: [
        {
          sourceId: "6a9f6b48-802e-4d74-8c2f-9e872e293a31",
          code: "DLX",
          displayNameVi: "Synthetic deluxe",
          displayNameEn: "Synthetic deluxe",
          active: true,
          aliases: [{ locale: "vi", alias: "synthetic room" }],
        },
      ],
      services: [
        {
          sourceId: "6a9f6b48-802e-4d74-8c2f-9e872e293a32",
          code: "SYNTHETIC-SVC",
          labelVi: "Synthetic service",
          labelEn: "Synthetic service",
          active: true,
          aliases: [{ locale: "en", alias: "synthetic service" }],
        },
      ],
      topics: [
        {
          sourceId: "6a9f6b48-802e-4d74-8c2f-9e872e293a33",
          topicKey: "SYNTHETIC_POLICY",
          aliases: [{ locale: "en", alias: "synthetic policy" }],
        },
      ],
      contentRevisions: [
        {
          sourceId: "6a9f6b48-802e-4d74-8c2f-9e872e293a34",
          topicKey: "SYNTHETIC_POLICY",
          locale: "en",
          label: "Synthetic policy",
          contentType: "POLICY",
          body: "Synthetic policy text.",
          conditions: {},
          effectiveFrom: "2030-01-01",
          effectiveTo: null,
          sourceRevision: 1,
          aliasesByLocale: [{ locale: "en", aliases: ["synthetic policy"] }],
        },
      ],
      serviceRates: [
        {
          sourceId: "6a9f6b48-802e-4d74-8c2f-9e872e293a35",
          serviceCode: "SYNTHETIC-SVC",
          amountVnd: "80000",
          unit: "PER_STAY",
          includedText: null,
          policyReference: null,
          effectiveFrom: "2030-01-01",
          effectiveTo: null,
          sourceRevision: 1,
        },
      ],
      templates: [
        {
          sourceId: "6a9f6b48-802e-4d74-8c2f-9e872e293a36",
          kind: "EMAIL",
          locale: "en",
          variant: null,
          sourceRevision: 1,
          subjectTemplate: "Synthetic subject",
          bodyTemplate: "Synthetic body for {{ guestName }}",
          requiredFields: ["guestName"],
        },
      ],
    },
  ],
  globalTemplates: [],
};

test("accepts the versioned settings transfer contract and confirmed import request", () => {
  expect(settingsTransferPayloadSchema.safeParse(transferPayload).success).toBe(true);
  expect(settingsImportRequestSchema.safeParse({ payload: transferPayload, confirm: true }).success).toBe(true);
});

test("rejects approval state and unknown payment, identity, or audit payload fields", () => {
  const revisionWithApproval = structuredClone(transferPayload);
  revisionWithApproval.properties[0]!.contentRevisions[0] = {
    ...revisionWithApproval.properties[0]!.contentRevisions[0]!,
    status: "APPROVED",
    approvedBy: "synthetic-admin",
  } as typeof revisionWithApproval.properties[0]["contentRevisions"][number];
  expect(settingsTransferPayloadSchema.safeParse(revisionWithApproval).success).toBe(false);

  for (const forbiddenKey of ["paymentProfiles", "signatures", "users", "sessions", "auditEvents", "guestHistory"]) {
    expect(settingsTransferPayloadSchema.safeParse({ ...transferPayload, [forbiddenKey]: [] }).success).toBe(false);
  }
});

test("rejects malformed dates, out-of-range VND and oversized nested collections", () => {
  const invalidDate = structuredClone(transferPayload);
  invalidDate.properties[0]!.serviceRates[0]!.effectiveFrom = "2030-02-31";
  expect(settingsTransferPayloadSchema.safeParse(invalidDate).success).toBe(false);

  const invalidAmount = structuredClone(transferPayload);
  invalidAmount.properties[0]!.serviceRates[0]!.amountVnd = "80000.5";
  expect(settingsTransferPayloadSchema.safeParse(invalidAmount).success).toBe(false);

  const tooManyProperties = {
    ...transferPayload,
    properties: Array.from({ length: 101 }, (_, index) => ({
      ...transferPayload.properties[0]!,
      sourceId: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
      code: `SYNTHETIC-${index}`,
    })),
  };
  expect(settingsTransferPayloadSchema.safeParse(tooManyProperties).success).toBe(false);
});

test("rejects duplicate locales in policy revision aliases before database import", () => {
  const duplicateLocale = structuredClone(transferPayload);
  duplicateLocale.properties[0]!.contentRevisions[0]!.aliasesByLocale = [
    { locale: "en", aliases: ["synthetic policy"] },
    { locale: "en", aliases: ["another synthetic alias"] },
  ];
  expect(settingsTransferPayloadSchema.safeParse(duplicateLocale).success).toBe(false);
});

test("validates bounded preview output without exposing source payload values", () => {
  const preview = {
    valid: false,
    counts: { properties: 1, rooms: 1, services: 1, topics: 1, contentRevisions: 1, serviceRates: 1, templates: 1 },
    issues: [{ path: "properties[0].serviceRates[0]", code: "INVALID_WINDOW", message: "Check the configuration dates" }],
  };
  expect(settingsImportPreviewSchema.safeParse(preview).success).toBe(true);
  expect(settingsImportPreviewSchema.safeParse({ ...preview, sourceText: JSON.stringify(transferPayload) }).success).toBe(false);
});
