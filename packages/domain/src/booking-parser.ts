import type { BookingParseField, BookingParseIssue, BookingParseIssueCode, BookingParseResponse } from "@brt/contracts";
import { foldSearchText, normalizeAlias } from "./knowledge-base.ts";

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
  if (quantity <= 0n || quantity > 1_000n) {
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

const englishMonths = new Map([
  ["jan", 1], ["feb", 2], ["mar", 3], ["apr", 4], ["may", 5], ["jun", 6],
  ["jul", 7], ["aug", 8], ["sep", 9], ["oct", 10], ["nov", 11], ["dec", 12],
]);

function isDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day);
  return year > 0
    && date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

function ordinalSuffix(day: number): string {
  if (day % 100 >= 11 && day % 100 <= 13) return "th";
  if (day % 10 === 1) return "st";
  if (day % 10 === 2) return "nd";
  if (day % 10 === 3) return "rd";
  return "th";
}

export function parseBookingDate(input: string, locale: "vi" | "en"): string | null {
  const value = input.normalize("NFC").trim().replace(/\s+/gu, " ");
  let date: string | null = null;

  if (locale === "vi") {
    const match = /^(\d{2})\/(\d{2})\/(\d{4})$/u.exec(value);
    if (match) date = isoDate(Number(match[3]), Number(match[2]), Number(match[1]));
  } else {
    const match = /^(\d{2})(st|nd|rd|th) ([A-Za-z]{3}) (\d{4})$/iu.exec(value);
    if (match) {
      const day = Number(match[1]);
      const suffix = match[2]!.toLocaleLowerCase("en");
      const month = englishMonths.get(match[3]!.toLocaleLowerCase("en"));
      const year = Number(match[4]);
      if (month && suffix === ordinalSuffix(day)) date = isoDate(year, month, day);
    }
  }

  return date && isDate(date) ? date : null;
}

function groupedVndAmount(input: string): string | null {
  const value = input.trim();
  if (!/^(?:[1-9]\d{0,2}(?:,\d{3})+|[1-9]\d*)$/u.test(value)) return null;
  const digits = value.replaceAll(",", "");
  const amount = BigInt(digits);
  return amount > 0n && amount <= 1_000_000_000_000n ? digits : null;
}

export function parseBookingRoomRate(input: string): string | null {
  const match = /^([0-9,]+)\s+VND\s*\/\s*room\s*\/\s*night$/iu.exec(input.trim());
  return match ? groupedVndAmount(match[1]!) : null;
}

export function parseBookingManualTotal(input: string): string | null {
  const match = /^([0-9,]+)\s+VND$/iu.exec(input.trim());
  return match ? groupedVndAmount(match[1]!) : null;
}

type BookingLineKey =
  | "bookingCode"
  | "guestName"
  | "adultCount"
  | "childCountUnder12"
  | "checkIn"
  | "checkOut"
  | "nights"
  | "room"
  | "roomRateVnd"
  | "services"
  | "totalAmountManual";

const lineFieldAliases: Record<BookingLineKey, string[]> = {
  bookingCode: ["mã booking", "mã bk", "booking code"],
  guestName: ["tên khách", "guest name"],
  adultCount: ["người lớn", "số người lớn", "adults"],
  childCountUnder12: ["trẻ dưới 12 tuổi", "số trẻ em dưới 12 tuổi", "children under 12"],
  checkIn: ["check-in", "ngày check-in", "arrival date"],
  checkOut: ["check-out", "ngày check-out", "departure date"],
  nights: ["số đêm", "room nights", "nights"],
  room: ["loại phòng", "room type"],
  roomRateVnd: ["giá phòng", "room rate"],
  services: ["dịch vụ", "phụ thu", "services", "extras"],
  totalAmountManual: ["tổng", "total"],
};

function normalizeLineField(value: string): string {
  return foldSearchText(value).replace(/[^a-z0-9]+/gu, " ").trim();
}

const lineFieldByAlias = new Map<string, BookingLineKey>(
  Object.entries(lineFieldAliases).flatMap(([field, aliases]) =>
    aliases.map((alias) => [normalizeLineField(alias), field as BookingLineKey] as const),
  ),
);

function lineIssue(
  code: BookingParseIssueCode,
  field: BookingParseField,
  message: string,
  blocking = true,
  token?: string,
): BookingParseIssue {
  return {
    code,
    field,
    message,
    blocking,
    ...(token ? { token: token.slice(0, 120) } : {}),
  };
}

function valueFor(values: Map<BookingLineKey, string>, field: BookingLineKey): string {
  return values.get(field)?.trim() ?? "";
}

function parsedCount(
  value: string,
  field: "adultCount" | "childCountUnder12",
  issues: BookingParseIssue[],
): number | null {
  if (!value) {
    issues.push(lineIssue("MISSING_FIELD", field, "Enter this guest count explicitly."));
    return null;
  }
  if (!/^\d+$/u.test(value)) {
    issues.push(lineIssue("INVALID_COUNT", field, "Enter a whole non-negative guest count."));
    return null;
  }
  const count = Number(value);
  if (!Number.isSafeInteger(count) || count > 1_000) {
    issues.push(lineIssue("INVALID_COUNT", field, "Guest count exceeds the supported range."));
    return null;
  }
  return count;
}

function dateIssueCode(value: string, locale: "vi" | "en"): BookingParseIssueCode {
  if (locale === "vi" && /^\d{2}\/\d{2}\/\d{4}$/u.test(value)) return "INVALID_DATE";
  if (locale === "en" && /^\d{2}(?:st|nd|rd|th) [A-Za-z]{3} \d{4}$/iu.test(value)) return "INVALID_DATE";
  return "AMBIGUOUS_DATE";
}

export function parseBookingLine(
  input: string,
  rooms: BookingDictionaryCandidate[],
  serviceDictionary: BookingDictionaryCandidate[],
  locale: "vi" | "en" = "vi",
): BookingParseResponse {
  const issues: BookingParseIssue[] = [];
  const values = new Map<BookingLineKey, string>();
  const segments = input.normalize("NFC").split("|");

  if (segments.length < 2) {
    issues.push(lineIssue("INVALID_FORMAT", "input", "Separate labelled booking fields with the | character."));
  }

  for (const segment of segments) {
    const separator = segment.indexOf(":");
    if (separator < 1) {
      if (segment.trim()) issues.push(lineIssue("INVALID_FORMAT", "input", "Each booking field must use a label followed by a colon."));
      continue;
    }
    const label = segment.slice(0, separator).trim();
    const field = lineFieldByAlias.get(normalizeLineField(label));
    if (!field) {
      issues.push(lineIssue("UNKNOWN_TOKEN", "input", "This field label is not supported.", true, label));
      continue;
    }
    if (values.has(field)) {
      issues.push(lineIssue("DUPLICATE_FIELD", field === "room" ? "roomCode" : field, "Enter each labelled field at most once.", true, label));
      continue;
    }
    values.set(field, segment.slice(separator + 1).trim());
  }

  const bookingCodeValue = valueFor(values, "bookingCode");
  const guestNameValue = valueFor(values, "guestName").normalize("NFC");
  if (!bookingCodeValue) issues.push(lineIssue("MISSING_FIELD", "bookingCode", "Enter the booking code; it is kept separate from the CFM confirmation number."));
  if (bookingCodeValue.length > 120) issues.push(lineIssue("INVALID_FORMAT", "bookingCode", "Booking code exceeds the supported length."));
  if (!guestNameValue) issues.push(lineIssue("MISSING_FIELD", "guestName", "Enter the guest name."));
  if (guestNameValue.length > 200) issues.push(lineIssue("INVALID_FORMAT", "guestName", "Guest name exceeds the supported length."));

  const adultCount = parsedCount(valueFor(values, "adultCount"), "adultCount", issues);
  const childCountUnder12 = parsedCount(valueFor(values, "childCountUnder12"), "childCountUnder12", issues);

  const checkInValue = valueFor(values, "checkIn");
  const checkOutValue = valueFor(values, "checkOut");
  if (!checkInValue) issues.push(lineIssue("MISSING_FIELD", "checkIn", "Enter the check-in date with a full year."));
  if (!checkOutValue) issues.push(lineIssue("MISSING_FIELD", "checkOut", "Enter the check-out date with a full year."));
  const checkIn = checkInValue ? parseBookingDate(checkInValue, locale) : null;
  const checkOut = checkOutValue ? parseBookingDate(checkOutValue, locale) : null;
  if (checkInValue && !checkIn) issues.push(lineIssue(dateIssueCode(checkInValue, locale), "checkIn", "Use a valid full-year date for the selected language."));
  if (checkOutValue && !checkOut) issues.push(lineIssue(dateIssueCode(checkOutValue, locale), "checkOut", "Use a valid full-year date for the selected language."));

  let nights: number | null = null;
  if (checkIn && checkOut) {
    const range = parseBookingDateRange(`${checkIn} .. ${checkOut}`);
    if (range.state === "parsed") nights = range.nights;
    else issues.push(lineIssue("INVALID_DATE", range.issue.field === "checkOut" ? "checkOut" : "checkIn", range.issue.message));
  }
  const nightsValue = valueFor(values, "nights");
  if (nightsValue) {
    if (!/^\d+$/u.test(nightsValue) || !Number.isSafeInteger(Number(nightsValue)) || Number(nightsValue) < 1) {
      issues.push(lineIssue("INVALID_COUNT", "nights", "Enter a positive whole number of nights."));
    } else if (nights !== null && Number(nightsValue) !== nights) {
      issues.push(lineIssue("NIGHTS_MISMATCH", "nights", "The entered night count does not match the check-in and check-out dates."));
    }
  }

  const roomValue = valueFor(values, "room");
  let roomCode: string | null = null;
  let roomCount: number | null = null;
  if (!roomValue) {
    issues.push(lineIssue("MISSING_FIELD", "roomCode", "Enter an active room code for the selected property."));
  } else if (/[,+]/u.test(roomValue)) {
    issues.push(lineIssue("UNSUPPORTED_MULTIPLE_ROOM_TYPES", "roomCode", "Enter one room type per booking line and review any additional room type separately."));
  } else {
    const room = resolveBookingRoomToken(roomValue, rooms);
    if (room.state === "issue") issues.push(room.issue);
    else {
      roomCode = room.code;
      roomCount = room.quantity;
    }
  }

  const rateValue = valueFor(values, "roomRateVnd");
  const roomRateVnd = rateValue ? parseBookingRoomRate(rateValue) : null;
  if (!rateValue) issues.push(lineIssue("MISSING_FIELD", "roomRateVnd", "Enter the staff-confirmed VND room rate."));
  else if (!roomRateVnd) issues.push(lineIssue("INVALID_RATE", "roomRateVnd", "Use the confirmed amount with the VND/room/night unit."));

  const totalValue = valueFor(values, "totalAmountManual");
  const totalAmountManual = totalValue ? parseBookingManualTotal(totalValue) : null;
  if (totalValue && !totalAmountManual) issues.push(lineIssue("INVALID_AMOUNT", "totalAmountManual", "Enter a staff-provided whole VND total; BRT does not calculate totals."));

  const servicesValue = valueFor(values, "services");
  const serviceTokens = servicesValue ? servicesValue.split(",").map((token) => token.trim()) : [];
  if (serviceTokens.length > 20) issues.push(lineIssue("INVALID_FORMAT", "services", "Enter no more than 20 service codes."));
  const resolvedServices = resolveBookingServiceTokens(serviceTokens.slice(0, 20), serviceDictionary);
  issues.push(...resolvedServices.issues);

  const parsed = {
    bookingCode: bookingCodeValue && bookingCodeValue.length <= 120 ? bookingCodeValue : null,
    guestName: guestNameValue && guestNameValue.length <= 200 ? guestNameValue : null,
    adultCount,
    childCountUnder12,
    checkIn,
    checkOut,
    nights,
    roomCode,
    roomCount,
    roomRateVnd,
    totalAmountManual,
    services: resolvedServices.services,
  };
  return {
    parsed,
    issues,
    readyForReview: !issues.some(({ blocking }) => blocking),
  };
}
