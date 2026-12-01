import Fuse from "fuse.js";
import {
  kbPolicyConditionsSchema,
  type KbPolicyConditions,
} from "@brt/contracts";

export interface KnowledgeSearchCandidate {
  targetType: "TOPIC" | "SERVICE_CODE";
  key: string;
  topicKey?: string;
  topicId?: string;
  serviceCodeId?: string;
  label: string;
  revisionId: string | null;
  aliases: string[];
}

export interface KnowledgeSearchResult extends KnowledgeSearchCandidate {
  matchingAlias: string | null;
  matchType: "CODE" | "ALIAS" | "FUZZY";
}

export interface PolicyContext extends Record<string, string | number | undefined> {
  childAge?: number;
  guestCount?: number;
}

export type PolicyConditionResult =
  | { status: "MATCH" }
  | { status: "NO_MATCH" }
  | { status: "MISSING_CONTEXT"; missing: string[] }
  | { status: "INVALID_CONDITIONS" };

export function normalizeAlias(value: string): string {
  return value.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("vi");
}

export function foldSearchText(value: string): string {
  return normalizeAlias(value)
    .replace(/đ/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFC");
}

function candidateIdentity(candidate: KnowledgeSearchCandidate): string {
  return `${candidate.targetType}\u0000${candidate.key}\u0000${candidate.revisionId ?? ""}`;
}

export function searchKnowledgeBase(
  query: string,
  candidates: KnowledgeSearchCandidate[],
): KnowledgeSearchResult[] {
  const normalizedQuery = normalizeAlias(query);
  if (!normalizedQuery) return [];
  const foldedQuery = foldSearchText(normalizedQuery);
  const results: KnowledgeSearchResult[] = [];
  const seen = new Set<string>();

  for (const candidate of candidates) {
    if (normalizeAlias(candidate.key) !== normalizedQuery && foldSearchText(candidate.key) !== foldedQuery) continue;
    const identity = candidateIdentity(candidate);
    if (seen.has(identity)) continue;
    seen.add(identity);
    results.push({ ...candidate, matchingAlias: null, matchType: "CODE" });
  }

  for (const candidate of candidates) {
    const matchingAlias = candidate.aliases.find((alias) => normalizeAlias(alias) === normalizedQuery)
      ?? candidate.aliases.find((alias) => foldSearchText(alias) === foldedQuery);
    if (!matchingAlias) continue;
    const identity = candidateIdentity(candidate);
    if (seen.has(identity)) continue;
    seen.add(identity);
    results.push({ ...candidate, matchingAlias, matchType: "ALIAS" });
  }

  const searchable = candidates.filter((candidate) => !seen.has(candidateIdentity(candidate))).map((candidate) => ({
    ...candidate,
    foldedKey: foldSearchText(candidate.key),
    foldedLabel: foldSearchText(candidate.label),
    foldedAliases: candidate.aliases.map(foldSearchText),
  }));
  const fuzzy = new Fuse(searchable, {
    keys: [
      { name: "foldedKey", weight: 0.35 },
      { name: "foldedAliases", weight: 0.45 },
      { name: "foldedLabel", weight: 0.2 },
    ],
    threshold: 0.42,
    ignoreLocation: true,
    includeScore: true,
    minMatchCharLength: 2,
  });

  for (const { item } of fuzzy.search(foldedQuery)) {
    const identity = candidateIdentity(item);
    if (seen.has(identity)) continue;
    seen.add(identity);
    results.push({ ...item, matchingAlias: null, matchType: "FUZZY" });
  }
  return results;
}

export function evaluatePolicyConditions(
  conditions: KbPolicyConditions | unknown,
  context: PolicyContext,
): PolicyConditionResult {
  const parsed = kbPolicyConditionsSchema.safeParse(conditions);
  if (!parsed.success) return { status: "INVALID_CONDITIONS" };
  const policy = parsed.data;
  const missing: string[] = [];

  if (policy.childAge && typeof context.childAge !== "number") missing.push("childAge");
  if (policy.guestCount && typeof context.guestCount !== "number") missing.push("guestCount");
  for (const condition of policy.applicableWhen ?? []) {
    if (context[condition.field] === undefined) missing.push(condition.field);
  }
  if (missing.length > 0) return { status: "MISSING_CONTEXT", missing: [...new Set(missing)] };

  if (policy.childAge && context.childAge !== undefined) {
    if (policy.childAge.min !== undefined && context.childAge < policy.childAge.min) return { status: "NO_MATCH" };
    if (policy.childAge.max !== undefined && context.childAge > policy.childAge.max) return { status: "NO_MATCH" };
  }
  if (policy.guestCount && context.guestCount !== undefined) {
    if (policy.guestCount.min !== undefined && context.guestCount < policy.guestCount.min) return { status: "NO_MATCH" };
    if (policy.guestCount.max !== undefined && context.guestCount > policy.guestCount.max) return { status: "NO_MATCH" };
  }
  for (const condition of policy.applicableWhen ?? []) {
    if (context[condition.field] !== condition.equals) return { status: "NO_MATCH" };
  }
  return { status: "MATCH" };
}
