import type { BookingParseIssue, BookingParseIssueCode, BookingParseField } from "@brt/contracts";
import { normalizeAlias } from "./knowledge-base.ts";

export type BookingDateRangeResult =
  | { state: "parsed"; checkIn: string; checkOut: string; nights: number }
  | { state: "issue"; issue: BookingParseIssue };

export interface BookingDictionaryCandidate {
  code: string;
  aliases: string[];
}

export type BookingCodeTokenResult =
  | { state: "resolved"; code: string; quantity: number | null }
  | { state: "issue"; issue: BookingParseIssue };

export interface BookingServiceTokensResult {
  services: Array<{ code: string; quantity: number | null }>;
  issues: BookingParseIssue[];
}

const dayMilliseconds = 86_400_000;
const sameMonthRange = /^(\d{2})\s*-\s*(\d{2})\s*\/\s*(\d{2})\s*\/\s*(\d{4})$/u;
const fullDateRange = /^(\d{2})\s*\/\s*(\d{2})\s*\/\s*(\d{4})\s*-\s*(\d{2})\s*\/\s*(\d{2})\s*\/\s*(\d{4})$/u;
const isoDateRange = /^(\d{4})-(\d{2})-(\d{2})\s*\.\.\s*(\d{4})-(\d{2})-(\d{2})$/u;

function issue(code: BookingParseIssueCode, field: BookingParseField, message: string): BookingDateRangeResult {
  return {
    state: "issue",
    issue: { code, field, message, blocking: true },
  };
}

function isoDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function validDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return false;

  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

function calendarDay(value: string): number {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year!, month! - 1, day);
  return Math.floor(date.getTime() / dayMilliseconds);
}

function makeRange(
  checkIn: string,
  checkOut: string,
): BookingDateRangeResult {
  if (!validDate(checkIn)) return issue("INVALID_DATE", "checkIn", "Enter a valid Gregorian check-in date.");
  if (!validDate(checkOut)) return issue("INVALID_DATE", "checkOut", "Enter a valid Gregorian check-out date.");
  if (checkOut <= checkIn) return issue("INVALID_DATE", "checkOut", "Check-out must be later than check-in.");
  return {
    state: "parsed",
    checkIn,
    checkOut,
    nights: calendarDay(checkOut) - calendarDay(checkIn),
  };
}

export function parseBookingDateRange(input: string): BookingDateRangeResult {
  const value = input.normalize("NFC").trim().replace(/\s+/gu, " ");

  const iso = isoDateRange.exec(value);
  if (iso) {
    return makeRange(
      isoDate(Number(iso[1]), Number(iso[2]), Number(iso[3])),
      isoDate(Number(iso[4]), Number(iso[5]), Number(iso[6])),
    );
  }

  const full = fullDateRange.exec(value);
  if (full) {
    return makeRange(
      isoDate(Number(full[3]), Number(full[2]), Number(full[1])),
      isoDate(Number(full[6]), Number(full[5]), Number(full[4])),
    );
  }

  const sameMonth = sameMonthRange.exec(value);
  if (sameMonth) {
    const month = Number(sameMonth[3]);
    const year = Number(sameMonth[4]);
    return makeRange(
      isoDate(year, month, Number(sameMonth[1])),
      isoDate(year, month, Number(sameMonth[2])),
    );
  }

  return issue("AMBIGUOUS_DATE", "input", "Use a supported full-year date range.");
}

type QuantityTokenResult =
  | { state: "parsed"; codeToken: string; quantity: number | null }
  | { state: "issue"; issue: BookingParseIssue };

function quantityValue(value: string, field: "roomCount" | "services"): number | BookingParseIssue {
  const quantity = BigInt(value);
  if (quantity <= 0n || quantity > BigInt(Number.MAX_SAFE_INTEGER)) {
    return {
      code: "INVALID_QUANTITY",
      field,
      message: "Enter a positive whole quantity within the supported range.",
      blocking: true,
    };
  }
  return Number(quantity);
}

function parseRoomQuantityToken(value: string): QuantityTokenResult {
  const prefixX = /^(\d+)\s+x\s+(.+)$/iu.exec(value);
  const prefixMultiply = /^(\d+)\s*×\s*(.+)$/u.exec(value);
  const match = prefixX ?? prefixMultiply;
  if (!match) return { state: "parsed", codeToken: value, quantity: null };
  const quantity = quantityValue(match[1]!, "roomCount");
  if (typeof quantity !== "number") return { state: "issue", issue: quantity };
  return { state: "parsed", codeToken: match[2]!.trim(), quantity };
}

function parseServiceQuantityToken(value: string): QuantityTokenResult {
  const prefix = /^(\d+)\s+x\s+(.+)$/iu.exec(value);
  const suffix = /^(.+?)\s+x(\d+)$/iu.exec(value);
  if (prefix && suffix) {
    return {
      state: "issue",
      issue: {
        code: "AMBIGUOUS_QUANTITY",
        field: "services",
        message: "The service quantity marker is ambiguous.",
        blocking: true,
        token: value.slice(0, 120),
      },
    };
  }
  const match = prefix ?? suffix;
  if (!match) return { state: "parsed", codeToken: value, quantity: null };
  const quantity = quantityValue(prefix ? match[1]! : match[2]!, "services");
  if (typeof quantity !== "number") return { state: "issue", issue: quantity };
  return {
    state: "parsed",
    codeToken: (prefix ? match[2]! : match[1]!).trim(),
    quantity,
  };
}

function resolveExactCode(
  rawValue: string,
  dictionary: BookingDictionaryCandidate[],
  kind: "room" | "service",
): BookingCodeTokenResult {
  const value = rawValue.normalize("NFC").trim().replace(/\s+/gu, " ");
  const parts = kind === "room" ? parseRoomQuantityToken(value) : parseServiceQuantityToken(value);
  if (parts.state === "issue") return parts;

  const normalizedToken = normalizeAlias(parts.codeToken);
  const matchingCodes = new Map<string, string>();
  for (const candidate of dictionary) {
    const normalizedCode = normalizeAlias(candidate.code);
    if (normalizedCode === normalizedToken || candidate.aliases.some((alias) => normalizeAlias(alias) === normalizedToken)) {
      if (!matchingCodes.has(normalizedCode)) matchingCodes.set(normalizedCode, candidate.code);
    }
  }

  const matches = [...matchingCodes.values()];
  const field: BookingParseField = kind === "room" ? "roomCode" : "services";
  if (matches.length === 0) {
    return {
      state: "issue",
      issue: {
        code: kind === "room" ? "UNKNOWN_ROOM" : "UNKNOWN_SERVICE",
        field,
        message: kind === "room" ? "Choose an active room code for this property." : "Choose an active service code for this property.",
        blocking: true,
        token: parts.codeToken.slice(0, 120),
      },
    };
  }
  if (matches.length > 1) {
    return {
      state: "issue",
      issue: {
        code: kind === "room" ? "AMBIGUOUS_ROOM" : "AMBIGUOUS_SERVICE",
        field,
        message: kind === "room" ? "This room token matches more than one active code." : "This service token matches more than one active code.",
        blocking: true,
        token: parts.codeToken.slice(0, 120),
      },
    };
  }
  return { state: "resolved", code: matches[0]!, quantity: parts.quantity };
}

export function resolveBookingRoomToken(
  token: string,
  dictionary: BookingDictionaryCandidate[],
): BookingCodeTokenResult {
  return resolveExactCode(token, dictionary, "room");
}

export function resolveBookingServiceToken(
  token: string,
  dictionary: BookingDictionaryCandidate[],
): BookingCodeTokenResult {
  return resolveExactCode(token, dictionary, "service");
}

export function resolveBookingServiceTokens(
  tokens: string[],
  dictionary: BookingDictionaryCandidate[],
): BookingServiceTokensResult {
  const services: BookingServiceTokensResult["services"] = [];
  const issues: BookingParseIssue[] = [];
  const seen = new Set<string>();
  for (const token of tokens) {
    const result = resolveBookingServiceToken(token, dictionary);
    if (result.state === "issue") {
      issues.push(result.issue);
      continue;
    }
    services.push({ code: result.code, quantity: result.quantity });
    const normalizedCode = normalizeAlias(result.code);
    if (seen.has(normalizedCode)) {
      issues.push({
        code: "DUPLICATE_SERVICE",
        field: "services",
        message: "A service code appears more than once; review the entries without combining them.",
        blocking: false,
        token: result.code.slice(0, 120),
      });
    } else {
      seen.add(normalizedCode);
    }
  }
  return { services, issues };
}
