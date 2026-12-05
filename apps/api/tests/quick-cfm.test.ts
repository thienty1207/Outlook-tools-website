import { describe, expect, test } from "bun:test";
import type { QuickCfmGenerateRequest } from "../../../packages/contracts/src/quick-cfm";
import { createQuickCfmRouter } from "../src/quick-cfm";

const propertyId = "10000000-0000-4000-8000-000000000001";
const templateId = "10000000-0000-4000-8000-000000000002";
const roomId = "10000000-0000-4000-8000-000000000003";
const serviceId = "10000000-0000-4000-8000-000000000004";
const rateId = "10000000-0000-4000-8000-000000000005";
const signatureId = "10000000-0000-4000-8000-000000000006";
const base = {
  propertyId,
  locale: "en",
  variant: "RESORT",
  asOf: "2031-04-01",
  booking: {
    guestName: "Synthetic Guest",
    checkIn: "2031-04-10",
    checkOut: "2031-04-12",
    roomCode: "DLX",
    roomRateVnd: "7654321",
    services: [{ code: "BREAKFAST", quantity: 2 }],
  },
  context: { policyTopicKeys: ["GENERAL_POLICY"] },
};

function dependencies(overrides: Record<string, unknown> = {}) {
  const audit: unknown[][] = [];
  const knowledgeBase = {
    listProperties: async () => [{ id: propertyId, code: "SYNTHETIC", name: "Synthetic test property" }],
    listApprovedTopics: async () => ({ items: [{
      topicId: "10000000-0000-4000-8000-000000000007", topicKey: "GENERAL_POLICY", revisionId: "10000000-0000-4000-8000-000000000008",
      revision: 1, label: "Synthetic general policy", contentType: "POLICY", body: "Synthetic approved policy.", conditions: {},
      effectiveFrom: "2031-01-01", effectiveTo: null, aliases: [],
    }], page: 1, limit: 100, total: 1 }),
    ...((overrides.knowledgeBase ?? {}) as object),
  };
  const catalog = {
    listRooms: async () => ({ items: [{ id: roomId, propertyId, code: "DLX", label: "Synthetic Deluxe", active: true, aliases: ["DELUXE"] }] }),
    listServices: async () => ({ items: [{
      id: serviceId, propertyId, code: "BREAKFAST", label: "Synthetic breakfast", aliases: [], rateState: "effective",
      rate: { id: rateId, revision: 3, amountVnd: "120000", unit: "PER_PERSON", includedText: null, policyReference: null, effectiveFrom: "2031-01-01", effectiveTo: null, approvedAt: "2031-01-01T00:00:00.000Z" },
    }] }),
    ...((overrides.catalog ?? {}) as object),
  };
  const templates = {
    getApprovedTemplate: async () => ({
      id: templateId, propertyId, kind: "CFM", locale: "en", variant: "RESORT", revision: 4, status: "APPROVED",
      subjectTemplate: "CFM for {{guestName}}",
      bodyTemplate: "<p>{{roomLabel}} {{roomRateVnd}} {{nights}}</p><p>{{services}}</p><p>{{signature}}</p>",
      requiredFields: ["guestName", "roomLabel", "roomRateVnd", "services", "signature"], approvedBy: "synthetic-admin", approvedAt: "2031-01-01T00:00:00.000Z",
    }),
    getApprovedPaymentProfile: async () => null,
    getSignature: async () => ({ id: signatureId, userId: "synthetic-user", displayName: "Synthetic Staff", title: "Reservations", phone: null, email: null, body: "Synthetic signature" }),
    recordCfmGeneration: async (...args: unknown[]) => { audit.push(args); },
    ...((overrides.templates ?? {}) as object),
  };
  return { router: createQuickCfmRouter({
    knowledgeBase: knowledgeBase as never,
    catalog: catalog as never,
    templates: templates as never,
    getActorId: () => "synthetic-user",
  }), audit };
}

describe("SPEC-09 CFM generation route", () => {
  test("uses current approved data, keeps staff room price and service unit rate unmultiplied, and records metadata only", async () => {
    const { router, audit } = dependencies();
    const response = await router.request("/generate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(base) });
    expect(response.status).toBe(200);
    const result = await response.json() as Record<string, unknown>;
    expect(result.ready).toBe(true);
    expect(result.html).toContain("7,654,321");
    expect(result.html).toContain("120,000 VND / PER_PERSON · quantity 2");
    expect(result.html).not.toContain("240,000");
    expect(result.revisions).toMatchObject({ template: { id: templateId, revision: 4 }, services: [{ code: "BREAKFAST", id: rateId, revision: 3 }] });
    expect(audit).toEqual([[templateId, 4, "synthetic-user"]]);
  });

  test("blocks a missing property without returning a preview or recording generation", async () => {
    const { router, audit } = dependencies({ knowledgeBase: { listProperties: async () => [] } });
    const response = await router.request("/generate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(base) });
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ ready: false, subject: "", html: "", issues: [{ code: "PROPERTY_UNAVAILABLE" }] });
    expect(audit).toHaveLength(0);
  });

  test("requires at least one current approved policy selection", async () => {
    const { router, audit } = dependencies();
    const request = structuredClone(base) as QuickCfmGenerateRequest;
    request.context.policyTopicKeys = [];
    const response = await router.request("/generate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(request) });
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ ready: false, issues: [{ code: "POLICY_UNAVAILABLE" }] });
    expect(audit).toHaveLength(0);
  });

  test("blocks a policy service context that is not part of the booked services", async () => {
    const { router, audit } = dependencies();
    const requestValue = structuredClone(base) as QuickCfmGenerateRequest;
    requestValue.booking.services = [];
    requestValue.context.serviceCode = "BREAKFAST";
    const response = await router.request("/generate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(requestValue) });
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ ready: false, issues: [{ code: "SERVICE_CONTEXT_MISMATCH", field: "context.serviceCode" }] });
    expect(audit).toHaveLength(0);
  });

  test("blocks when the selected date and full-stay service rates resolve to different revisions", async () => {
    const { router, audit } = dependencies({
      catalog: {
        listServices: async (query: { asOf?: string }) => ({ items: [{
          id: serviceId, propertyId, code: "BREAKFAST", label: "Synthetic breakfast", aliases: [], rateState: "effective",
          rate: {
            id: query.asOf ? "10000000-0000-4000-8000-000000000012" : rateId,
            revision: query.asOf ? 2 : 3,
            amountVnd: query.asOf ? "100000" : "120000",
            unit: "PER_PERSON", includedText: null, policyReference: null,
            effectiveFrom: query.asOf ? "2031-01-01" : "2031-04-10", effectiveTo: null,
          },
        }] }),
      },
    });
    const response = await router.request("/generate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(base) });
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ ready: false, issues: [{ code: "SERVICE_RATE_DATE_MISMATCH", field: "services" }] });
    expect(audit).toHaveLength(0);
  });

  test("blocks overlapping service-rate revisions rather than selecting one", async () => {
    const { router, audit } = dependencies({ catalog: { listServices: async () => ({ items: [{
      id: serviceId, propertyId, code: "BREAKFAST", label: "Synthetic breakfast", aliases: [], rateState: "conflict", rate: null,
    }] }) } });
    const response = await router.request("/generate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(base) });
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ ready: false, issues: [{ code: "SERVICE_RATE_CONFLICT" }] });
    expect(audit).toHaveLength(0);
  });

  test("blocks ambiguous room or service aliases instead of selecting one", async () => {
    const roomCase = dependencies({ catalog: { listRooms: async () => ({ items: [
      { id: roomId, propertyId, code: "DLX", label: "Synthetic Deluxe", active: true, aliases: ["DELUXE"] },
      { id: "10000000-0000-4000-8000-000000000009", propertyId, code: "DLX2", label: "Synthetic Deluxe 2", active: true, aliases: ["DELUXE"] },
    ] }) } });
    const roomRequest = structuredClone(base) as QuickCfmGenerateRequest;
    roomRequest.booking.roomCode = "DELUXE";
    const ambiguousRoom = await roomCase.router.request("/generate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(roomRequest) });
    expect(ambiguousRoom.status).toBe(422);
    expect(await ambiguousRoom.json()).toMatchObject({ ready: false, issues: [{ code: "AMBIGUOUS_ROOM" }] });

    const serviceCase = dependencies({ catalog: { listServices: async () => ({ items: [
      { id: serviceId, propertyId, code: "BREAKFAST", label: "Synthetic breakfast", aliases: [], rateState: "effective", rate: { id: rateId, revision: 3, amountVnd: "120000", unit: "PER_PERSON", includedText: null, policyReference: null, effectiveFrom: "2031-01-01", effectiveTo: null } },
      { id: "10000000-0000-4000-8000-000000000010", propertyId, code: "BRUNCH", label: "Synthetic brunch", aliases: ["BREAKFAST"], rateState: "effective", rate: { id: "10000000-0000-4000-8000-000000000011", revision: 1, amountVnd: "80000", unit: "PER_STAY", includedText: null, policyReference: null, effectiveFrom: "2031-01-01", effectiveTo: null } },
    ] }) } });
    const ambiguousService = await serviceCase.router.request("/generate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(base) });
    expect(ambiguousService.status).toBe(422);
    expect(await ambiguousService.json()).toMatchObject({ ready: false, issues: [{ code: "AMBIGUOUS_SERVICE" }] });
  });

  test("fails closed without returning a ready preview if metadata audit storage fails", async () => {
    const { router } = dependencies({ templates: { recordCfmGeneration: async () => { throw new Error("synthetic audit storage failure"); } } });
    const response = await router.request("/generate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(base) });
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("Synthetic Guest");
  });

  test("rejects client-supplied prices, labels, revisions, and payment data", async () => {
    const { router } = dependencies();
    const tampered = JSON.parse(JSON.stringify(base)) as {
      booking: { [key: string]: unknown; services: Array<Record<string, unknown>> };
      [key: string]: unknown;
    };
    tampered.booking.roomLabel = "Fake room";
    tampered.booking.services[0].amountVnd = "1";
    tampered.booking.services[0].revision = 1;
    tampered.booking.bankAccount = "123";
    const response = await router.request("/generate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(tampered) });
    expect(response.status).toBe(422);
  });

  test("reports an approved template required field even when the template does not display it", async () => {
    const { router } = dependencies({ templates: { getApprovedTemplate: async () => ({
      id: templateId, propertyId, kind: "CFM", locale: "en", variant: "RESORT", revision: 4, status: "APPROVED",
      subjectTemplate: "CFM for {{guestName}}",
      bodyTemplate: "<p>{{roomLabel}} {{roomRateVnd}} {{services}} {{signature}}</p>",
      requiredFields: ["guestName", "roomLabel", "roomRateVnd", "services", "signature", "invoiceInfo"],
      approvedBy: "synthetic-admin", approvedAt: "2031-01-01T00:00:00.000Z",
    }) } });
    const response = await router.request("/generate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(base) });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ready: false, missingFields: ["invoiceInfo"] });
  });

  test("identifies a missing staff-entered room rate as a blocking field", async () => {
    const { router } = dependencies();
    const requestValue = JSON.parse(JSON.stringify(base)) as { booking: Record<string, unknown>; [key: string]: unknown };
    delete requestValue.booking.roomRateVnd;
    const response = await router.request("/generate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(requestValue) });
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ ready: false, issues: [{ code: "MISSING_REQUIRED_FIELD", field: "booking.roomRateVnd" }] });
  });

  test("rejects malformed and oversized bodies with bounded generic errors", async () => {
    const { router } = dependencies();
    const malformed = await router.request("/generate", { method: "POST", headers: { "content-type": "application/json" }, body: "{" });
    const oversized = await router.request("/generate", { method: "POST", headers: { "content-type": "application/json", "content-length": "40000" }, body: "{}" });
    expect(malformed.status).toBe(400);
    expect(oversized.status).toBe(413);
    expect(await malformed.text()).not.toContain("Synthetic Guest");
  });
});
