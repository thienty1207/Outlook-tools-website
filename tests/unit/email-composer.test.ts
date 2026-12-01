import { describe, expect, test } from "bun:test";
import { kbPolicyConditionsSchema } from "../../packages/contracts/src/knowledge-base";
import {
  emailFavoriteCreateSchema,
  emailGenerateRequestSchema,
} from "../../packages/contracts/src/email-composer";
import { renderTemplate } from "../../packages/domain/src/templates";
import {
  canonicalizeTopicKeys,
  renderTopicBody,
  validateSelectedPolicies,
} from "../../packages/domain/src/email-composer";

const childPolicy = {
  topicKey: "CHILD_STAY",
  contentType: "POLICY" as const,
  body: "Children {{childAge}} may stay under this policy.",
  conditions: { childAge: { min: 0, max: 12 } },
};

describe("email composer contracts and domain rules", () => {
  test("canonical topic keys deduplicate without changing first-selection order", () => {
    expect(canonicalizeTopicKeys(["ARRIVAL", "CHILD_STAY", "ARRIVAL", "PARKING"])).toEqual([
      "ARRIVAL", "CHILD_STAY", "PARKING",
    ]);
  });

  test("generation contract rejects unsupported variables and client rate overrides", () => {
    const base = {
      propertyId: "a485b89a-63c7-41ea-a112-eab398e5eeb5",
      locale: "en",
      asOf: "2026-12-01",
      topicKeys: ["CHILD_STAY"],
      variables: {},
    };
    expect(emailGenerateRequestSchema.safeParse({ ...base, variables: { guessedRule: "x" } }).success).toBe(false);
    expect(emailGenerateRequestSchema.safeParse({ ...base, variables: { roomRateVnd: "400000" } }).success).toBe(false);
    expect(emailGenerateRequestSchema.safeParse({ ...base, variables: { serviceItems: [{
      serviceCodeId: "a485b89a-63c7-41ea-a112-eab398e5eeb5",
      amountVnd: "1000",
    }] } }).success).toBe(false);
  });

  test("generation contract enforces topic count, guest-name length and complete stay dates", () => {
    const base = {
      propertyId: "a485b89a-63c7-41ea-a112-eab398e5eeb5",
      locale: "vi",
      asOf: "2026-12-01",
      topicKeys: ["CHILD_STAY"],
      variables: {},
    };
    expect(emailGenerateRequestSchema.safeParse({ ...base, topicKeys: Array.from({ length: 21 }, (_, i) => `T${i}`) }).success).toBe(false);
    expect(emailGenerateRequestSchema.safeParse({
      propertyId: base.propertyId, locale: base.locale, asOf: base.asOf, topicKeys: base.topicKeys,
    }).success).toBe(false);
    expect(emailGenerateRequestSchema.safeParse({ ...base, guestName: "g".repeat(201) }).success).toBe(false);
    expect(emailGenerateRequestSchema.safeParse({ ...base, variables: { checkIn: "2026-12-01" } }).success).toBe(false);
    expect(emailGenerateRequestSchema.safeParse({ ...base, variables: { checkIn: "2026-12-02", checkOut: "2026-12-01" } }).success).toBe(false);
  });

  test("favorites require bounded labels and unique topic UUIDs", () => {
    const base = {
      propertyId: "a485b89a-63c7-41ea-a112-eab398e5eeb5",
      locale: "en",
      label: "Arrival details",
      topicIds: ["a485b89a-63c7-41ea-a112-eab398e5eeb5"],
    };
    expect(emailFavoriteCreateSchema.safeParse(base).success).toBe(true);
    expect(emailFavoriteCreateSchema.safeParse({ ...base, topicIds: [...base.topicIds, ...base.topicIds] }).success).toBe(false);
  });

  test("knowledge policy conditions accept explicit staff-entered-price permission", () => {
    expect(kbPolicyConditionsSchema.safeParse({ allowEmployeeEnteredPrice: true }).success).toBe(true);
    expect(kbPolicyConditionsSchema.safeParse({ allowEmployeeEnteredPrice: "yes" }).success).toBe(false);
    expect(kbPolicyConditionsSchema.safeParse({ oldPriceOverride: true }).success).toBe(false);
  });

  test("policy validation blocks missing child age with the exact field and topic", () => {
    expect(validateSelectedPolicies([childPolicy], {})).toEqual([{
      code: "MISSING_CONTEXT",
      topicKeys: ["CHILD_STAY"],
      fields: ["childAge"],
    }]);
  });

  test("policy validation blocks a value outside the declared range", () => {
    expect(validateSelectedPolicies([childPolicy], { childAge: 13 })).toEqual([{
      code: "POLICY_NOT_APPLICABLE",
      topicKeys: ["CHILD_STAY"],
      fields: ["childAge"],
    }]);
  });

  test("policy validation finds conflicting exact-match rules for selected topics", () => {
    const policies = [
      { topicKey: "DIRECT_ONLY", contentType: "POLICY" as const, body: "Direct", conditions: { applicableWhen: [{ field: "bookingChannel", equals: "direct" }] } },
      { topicKey: "AGENT_ONLY", contentType: "POLICY" as const, body: "Agent", conditions: { applicableWhen: [{ field: "bookingChannel", equals: "agent" }] } },
    ];
    expect(validateSelectedPolicies(policies, { bookingChannel: "direct" })).toContainEqual({
      code: "POLICY_CONFLICT",
      topicKeys: ["DIRECT_ONLY", "AGENT_ONLY"],
      fields: ["bookingChannel"],
    });
  });

  test("explicit employee-entered price permission is required and scoped to the topic token", () => {
    const allowed = { ...childPolicy, body: "Add-on {{employeeEnteredPriceVnd}}", conditions: { allowEmployeeEnteredPrice: true } };
    expect(validateSelectedPolicies([allowed], { employeeEnteredPriceVnd: "250000" })).toEqual([]);
    expect(validateSelectedPolicies([{ ...allowed, conditions: {} }], { employeeEnteredPriceVnd: "250000" })).toContainEqual({
      code: "EMPLOYEE_PRICE_NOT_ALLOWED",
      topicKeys: ["CHILD_STAY"],
      fields: ["employeeEnteredPriceVnd"],
    });
    expect(validateSelectedPolicies([allowed], { employeeEnteredPriceVnd: "250000" }).length).toBe(0);
  });

  test("topic body renders only supported values and the existing template renderer escapes inserted markup", () => {
    const topicBody = renderTopicBody("Hello {{guestName}}; age {{childAge}}", { childAge: 8 }, "<img src=x onerror=alert(1)>");
    const rendered = renderTemplate({
      subjectTemplate: "Hello {{guestName}}",
      bodyTemplate: "<p>{{bookingPolicy}}</p>",
      requiredFields: ["guestName", "bookingPolicy"],
      values: { guestName: "<img src=x>", bookingPolicy: topicBody },
    });
    expect(rendered.ready).toBe(true);
    expect(rendered.html).not.toContain("<img");
    expect(rendered.html).toContain("&lt;img");
    expect(rendered.text).toContain("age 8");
  });

  test("topic body rejects malformed and unknown placeholders", () => {
    expect(() => renderTopicBody("{{guestName", {}, "Rin")).toThrow();
    expect(() => renderTopicBody("{{unknownRule}}", {}, "Rin")).toThrow();
    expect(() => renderTopicBody("{% if true %}x{% endif %}", {}, "Rin")).toThrow();
  });
});
