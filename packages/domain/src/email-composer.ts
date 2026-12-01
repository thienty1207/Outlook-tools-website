import type { EmailGenerationVariables } from "@brt/contracts";
import { kbPolicyConditionsSchema } from "@brt/contracts";
import type { KbPolicyConditions } from "@brt/contracts";
import { deriveNights } from "./templates";
import { evaluatePolicyConditions, type PolicyContext } from "./knowledge-base";

export type EmailComposerTopic = {
  topicKey: string;
  contentType: "INFO" | "POLICY";
  body: string;
  conditions: unknown;
};

export type EmailComposerIssueCode =
  | "MISSING_CONTEXT"
  | "POLICY_NOT_APPLICABLE"
  | "INVALID_POLICY"
  | "INVALID_TOPIC_PLACEHOLDER"
  | "POLICY_CONFLICT"
  | "EMPLOYEE_PRICE_NOT_ALLOWED"
  | "UNUSED_VARIABLE";

export type EmailComposerIssue = {
  code: EmailComposerIssueCode;
  topicKeys: string[];
  fields: string[];
};

const placeholderPattern = /\{\{\s*([A-Za-z][A-Za-z0-9]*)\s*\}\}/g;
const topicPlaceholders = new Set([
  "guestName",
  "childAge",
  "guestCount",
  "propertyCode",
  "roomCode",
  "serviceCode",
  "bookingChannel",
  "paymentMethod",
  "checkIn",
  "checkOut",
  "nights",
  "employeeEnteredPriceVnd",
]);

export class EmailTopicRenderError extends Error {
  constructor(readonly code: "INVALID_TOPIC_PLACEHOLDER" | "MISSING_CONTEXT", readonly field?: string) {
    super(code === "MISSING_CONTEXT" ? "A required topic value is missing" : "The topic contains an unsupported placeholder");
    this.name = "EmailTopicRenderError";
  }
}

export function canonicalizeTopicKeys(topicKeys: string[]): string[] {
  const seen = new Set<string>();
  return topicKeys.map((key) => key.trim()).filter((key) => {
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function parseTopicPlaceholders(source: string): string[] | null {
  const matches = [...source.matchAll(placeholderPattern)];
  const remainder = source.replace(placeholderPattern, "");
  if (/\{\{|\}\}|\{%|%\}|\{#|#\}/.test(remainder)) return null;
  const fields = matches.map((match) => match[1] ?? "");
  if (fields.some((field) => !topicPlaceholders.has(field))) return null;
  return [...new Set(fields)];
}

function policyContext(variables: EmailGenerationVariables): PolicyContext {
  return {
    childAge: variables.childAge,
    guestCount: variables.guestCount,
    propertyCode: variables.propertyCode,
    roomCode: variables.roomCode,
    serviceCode: variables.serviceCode,
    bookingChannel: variables.bookingChannel,
    paymentMethod: variables.paymentMethod,
  };
}

function conditionsMatchFields(conditions: KbPolicyConditions, context: PolicyContext): string[] {
  const mismatched: string[] = [];
  for (const field of ["childAge", "guestCount"] as const) {
    const range = conditions[field];
    const value = context[field];
    if (!range || typeof value !== "number") continue;
    if ((range.min !== undefined && value < range.min) || (range.max !== undefined && value > range.max)) {
      mismatched.push(field);
    }
  }
  for (const condition of conditions.applicableWhen ?? []) {
    if (context[condition.field] !== undefined && context[condition.field] !== condition.equals) {
      mismatched.push(condition.field);
    }
  }
  return [...new Set(mismatched)];
}

function availablePlaceholderValue(
  field: string,
  variables: EmailGenerationVariables,
  guestName: string | undefined,
): string | undefined {
  if (field === "guestName") return guestName;
  if (field === "nights") {
    if (!variables.checkIn || !variables.checkOut) return undefined;
    try {
      return String(deriveNights(variables.checkIn, variables.checkOut));
    } catch {
      return undefined;
    }
  }
  const value = variables[field as keyof EmailGenerationVariables];
  if (typeof value === "string" || typeof value === "number") return String(value);
  return undefined;
}

export function validateSelectedPolicies(
  topics: EmailComposerTopic[],
  variables: EmailGenerationVariables,
  guestName?: string,
): EmailComposerIssue[] {
  const issues: EmailComposerIssue[] = [];
  const addIssue = (issue: EmailComposerIssue) => {
    const normalizedKeys = [...new Set(issue.topicKeys)];
    const normalizedFields = [...new Set(issue.fields)];
    if (!issues.some((current) => current.code === issue.code
      && current.topicKeys.join("\u0000") === normalizedKeys.join("\u0000")
      && current.fields.join("\u0000") === normalizedFields.join("\u0000"))) {
      issues.push({ ...issue, topicKeys: normalizedKeys, fields: normalizedFields });
    }
  };
  const context = policyContext(variables);
  const parsedTopics = new Map<string, KbPolicyConditions>();
  const bodiesByTopic = new Map<string, string[] | null>();

  for (const topic of topics) {
    const parsed = kbPolicyConditionsSchema.safeParse(topic.conditions);
    const fields = parseTopicPlaceholders(topic.body);
    bodiesByTopic.set(topic.topicKey, fields);
    if (!parsed.success) {
      addIssue({ code: "INVALID_POLICY", topicKeys: [topic.topicKey], fields: [] });
      continue;
    }
    parsedTopics.set(topic.topicKey, parsed.data);
    const evaluated = evaluatePolicyConditions(parsed.data, context);
    if (evaluated.status === "INVALID_CONDITIONS") {
      addIssue({ code: "INVALID_POLICY", topicKeys: [topic.topicKey], fields: [] });
    } else if (evaluated.status === "MISSING_CONTEXT") {
      addIssue({ code: "MISSING_CONTEXT", topicKeys: [topic.topicKey], fields: evaluated.missing });
    } else if (evaluated.status === "NO_MATCH") {
      addIssue({
        code: "POLICY_NOT_APPLICABLE",
        topicKeys: [topic.topicKey],
        fields: conditionsMatchFields(parsed.data, context),
      });
    }
    if (fields === null) {
      addIssue({ code: "INVALID_TOPIC_PLACEHOLDER", topicKeys: [topic.topicKey], fields: [] });
      continue;
    }
    const missing = fields.filter((field) => availablePlaceholderValue(field, variables, guestName) === undefined);
    if (missing.length > 0) {
      addIssue({ code: "MISSING_CONTEXT", topicKeys: [topic.topicKey], fields: missing });
    }
    if (fields.includes("employeeEnteredPriceVnd")
      && (topic.contentType !== "POLICY" || parsed.data.allowEmployeeEnteredPrice !== true)) {
      addIssue({ code: "EMPLOYEE_PRICE_NOT_ALLOWED", topicKeys: [topic.topicKey], fields: ["employeeEnteredPriceVnd"] });
    }
  }

  if (variables.employeeEnteredPriceVnd !== undefined) {
    const allowingTopics = topics.filter((topic) => topic.contentType === "POLICY"
      && parsedTopics.get(topic.topicKey)?.allowEmployeeEnteredPrice === true);
    const referenced = topics.some((topic) => bodiesByTopic.get(topic.topicKey)?.includes("employeeEnteredPriceVnd"));
    if (allowingTopics.length === 0) {
      addIssue({
        code: "EMPLOYEE_PRICE_NOT_ALLOWED",
        topicKeys: topics.filter((topic) => topic.contentType === "POLICY").map(({ topicKey }) => topicKey),
        fields: ["employeeEnteredPriceVnd"],
      });
    } else if (!referenced) {
      addIssue({
        code: "UNUSED_VARIABLE",
        topicKeys: allowingTopics.map(({ topicKey }) => topicKey),
        fields: ["employeeEnteredPriceVnd"],
      });
    }
  }

  const policies = topics.filter((topic) => topic.contentType === "POLICY" && parsedTopics.has(topic.topicKey));
  for (let firstIndex = 0; firstIndex < policies.length; firstIndex += 1) {
    const first = policies[firstIndex]!;
    const firstConditions = parsedTopics.get(first.topicKey)!;
    for (let secondIndex = firstIndex + 1; secondIndex < policies.length; secondIndex += 1) {
      const second = policies[secondIndex]!;
      const secondConditions = parsedTopics.get(second.topicKey)!;
      const conflictingFields = new Set<string>();
      for (const firstCondition of firstConditions.applicableWhen ?? []) {
        const conflictingCondition = (secondConditions.applicableWhen ?? []).find((candidate) =>
          candidate.field === firstCondition.field && candidate.equals !== firstCondition.equals);
        if (conflictingCondition) conflictingFields.add(firstCondition.field);
      }
      if (firstConditions.allowEmployeeEnteredPrice !== undefined
        && secondConditions.allowEmployeeEnteredPrice !== undefined
        && firstConditions.allowEmployeeEnteredPrice !== secondConditions.allowEmployeeEnteredPrice) {
        conflictingFields.add("allowEmployeeEnteredPrice");
      }
      if (conflictingFields.size > 0) {
        addIssue({
          code: "POLICY_CONFLICT",
          topicKeys: [first.topicKey, second.topicKey],
          fields: [...conflictingFields],
        });
      }
    }
  }
  return issues;
}

export function renderTopicBody(
  source: string,
  variables: EmailGenerationVariables,
  guestName?: string,
): string {
  const fields = parseTopicPlaceholders(source);
  if (fields === null) throw new EmailTopicRenderError("INVALID_TOPIC_PLACEHOLDER");
  for (const field of fields) {
    if (field === "employeeEnteredPriceVnd" && variables.employeeEnteredPriceVnd === undefined) {
      throw new EmailTopicRenderError("MISSING_CONTEXT", field);
    }
    if (availablePlaceholderValue(field, variables, guestName) === undefined) {
      throw new EmailTopicRenderError("MISSING_CONTEXT", field);
    }
  }
  return source.replace(placeholderPattern, (_match, field: string) =>
    availablePlaceholderValue(field, variables, guestName) ?? "");
}
