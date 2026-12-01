import { describe, expect, test } from "bun:test";
import {
  kbPolicyConditionsSchema,
  kbSearchQuerySchema,
} from "../../packages/contracts/src/knowledge-base";
import {
  evaluatePolicyConditions,
  foldSearchText,
  normalizeAlias,
  searchKnowledgeBase,
} from "../../packages/domain/src/knowledge-base";

describe("TEST-04 Knowledge Base domain contracts", () => {
  test("T04-01: normalizes Unicode NFC, case and repeated whitespace", () => {
    expect(normalizeAlias("  Ca\u0300   phe\u0302  sữa  ")).toBe("cà phê sữa");
  });

  test("T04-01: ranks canonical code and every exact alias before fuzzy suggestions", () => {
    const candidates = [
      {
        targetType: "TOPIC" as const,
        key: "airport_transfer",
        topicKey: "airport_transfer",
        label: "Airport transfer",
        revisionId: "rev-code",
        aliases: ["đưa đón sân bay"],
      },
      {
        targetType: "TOPIC" as const,
        key: "parking_policy",
        topicKey: "parking_policy",
        label: "Airport transfer parking policy",
        revisionId: "rev-parking",
        aliases: ["airport transfer"],
      },
      {
        targetType: "SERVICE_CODE" as const,
        key: "AIRPORT_CAR",
        serviceCodeId: "service-1",
        label: "Airport car service",
        revisionId: null,
        aliases: ["airport transfer"],
      },
      {
        targetType: "TOPIC" as const,
        key: "airport_arrival",
        topicKey: "airport_arrival",
        label: "Airport arrival information",
        revisionId: "rev-fuzzy",
        aliases: ["arrival instructions"],
      },
    ];

    const exactCode = searchKnowledgeBase("AIRPORT_TRANSFER", candidates);
    expect(exactCode[0]).toMatchObject({ key: "airport_transfer", matchType: "CODE" });

    const exactAliases = searchKnowledgeBase("airport transfer", candidates);
    expect(exactAliases.slice(0, 2)).toEqual([
      expect.objectContaining({ key: "parking_policy", matchType: "ALIAS", matchingAlias: "airport transfer" }),
      expect.objectContaining({ key: "AIRPORT_CAR", matchType: "ALIAS", matchingAlias: "airport transfer" }),
    ]);
    expect(exactAliases.every((result) => result.matchType !== "FUZZY" || exactAliases.indexOf(result) >= 2)).toBe(true);
  });

  test("T04-01: folds Vietnamese diacritics and maps đ to d without changing the stored alias", () => {
    expect(foldSearchText("Đưa đón   sân bay")).toBe("dua don san bay");
    const result = searchKnowledgeBase("dua don san bay", [
      {
        targetType: "TOPIC",
        key: "airport_transfer",
        topicKey: "airport_transfer",
        label: "Airport transfer",
        revisionId: "rev-vi",
        aliases: ["Đưa đón sân bay"],
      },
    ]);
    expect(result[0]).toMatchObject({
      key: "airport_transfer",
      matchingAlias: "Đưa đón sân bay",
      matchType: "ALIAS",
    });
  });

  test("T04-05: asks for missing child age and guest count instead of guessing", () => {
    const result = evaluatePolicyConditions(
      { childAge: { min: 0, max: 11 }, guestCount: { max: 3 } },
      {},
    );
    expect(result).toEqual({ status: "MISSING_CONTEXT", missing: ["childAge", "guestCount"] });
  });

  test("T04-05: evaluates declared ranges and exact context without executing expressions", () => {
    const conditions = {
      childAge: { min: 0, max: 11 },
      guestCount: { min: 1, max: 3 },
      applicableWhen: [{ field: "serviceCode", equals: "BABY_BED" }],
    };
    expect(evaluatePolicyConditions(conditions, {
      childAge: 8,
      guestCount: 2,
      serviceCode: "BABY_BED",
    })).toEqual({ status: "MATCH" });
    expect(evaluatePolicyConditions(conditions, {
      childAge: 12,
      guestCount: 2,
      serviceCode: "BABY_BED",
    })).toEqual({ status: "NO_MATCH" });
  });

  test("rejects invalid condition ranges and search queries over 200 characters", () => {
    expect(kbPolicyConditionsSchema.safeParse({ childAge: { min: 12, max: 2 } }).success).toBe(false);
    expect(kbPolicyConditionsSchema.safeParse({ expression: "return true" }).success).toBe(false);
    expect(kbSearchQuerySchema.safeParse({
      q: "x".repeat(201),
      propertyId: "b4a513b0-ea77-4d53-bf48-78b894f2a452",
      locale: "vi",
      asOf: "2026-12-01",
    }).success).toBe(false);
  });
});
