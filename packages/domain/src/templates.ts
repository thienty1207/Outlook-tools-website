import sanitizeHtml from "sanitize-html";
import {
  templateBodySchema,
  templateFieldSchema,
  templateSubjectSchema,
  templatePlaceholders,
  type TemplateField,
} from "@brt/contracts";

export interface TemplateRenderInput {
  subjectTemplate: string;
  bodyTemplate: string;
  requiredFields: TemplateField[];
  values: Partial<Record<TemplateField, string>>;
}

export interface TemplateRenderResult {
  subject: string;
  html: string;
  text: string;
  missingFields: TemplateField[];
  requiredMissingFields: TemplateField[];
  ready: boolean;
}

export class TemplateRenderError extends Error {
  constructor() {
    super("Template source or required-field configuration is invalid");
    this.name = "TemplateRenderError";
  }
}

const htmlPolicy: sanitizeHtml.IOptions = {
  allowedTags: ["a", "br", "em", "li", "ol", "p", "strong", "table", "tbody", "td", "th", "thead", "tr", "ul"],
  allowedAttributes: {
    a: ["href"],
    table: ["border", "cellpadding", "cellspacing", "width"],
    td: ["colspan", "rowspan", "width", "align", "valign"],
    th: ["colspan", "rowspan", "width", "align", "valign"],
  },
  transformTags: {
    table: (tagName, attribs) => ({ tagName, attribs: safeTableAttributes("table", attribs) }),
    td: (tagName, attribs) => ({ tagName, attribs: safeTableAttributes("cell", attribs) }),
    th: (tagName, attribs) => ({ tagName, attribs: safeTableAttributes("cell", attribs) }),
  },
  allowedSchemes: ["http", "https", "mailto"],
  allowedSchemesAppliedToAttributes: ["href"],
  allowProtocolRelative: false,
  disallowedTagsMode: "discard",
  nonTextTags: ["script", "style", "textarea", "option", "xmp", "noembed", "noframes", "noscript"],
  nestingLimit: 20,
  parseStyleAttributes: false,
};

function boundedIntegerAttribute(value: string | undefined, maximum: number, minimum = 0): string | undefined {
  if (!value || !/^(0|[1-9][0-9]{0,3})$/.test(value)) return undefined;
  const parsed = Number(value);
  return parsed >= minimum && parsed <= maximum ? String(parsed) : undefined;
}

function boundedWidthAttribute(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const match = /^(0|[1-9][0-9]{0,3})(%)?$/.exec(value);
  if (!match) return undefined;
  const width = Number(match[1]);
  const maximum = match[2] ? 100 : 1200;
  if (width < 1 || width > maximum) return undefined;
  return `${width}${match[2] ?? ""}`;
}

function safeTableAttributes(kind: "table" | "cell", attributes: Record<string, string>): Record<string, string> {
  const safe: Record<string, string> = {};
  if (kind === "table") {
    const border = boundedIntegerAttribute(attributes.border, 1);
    const cellPadding = boundedIntegerAttribute(attributes.cellpadding, 12);
    const cellSpacing = boundedIntegerAttribute(attributes.cellspacing, 12);
    const width = boundedWidthAttribute(attributes.width);
    if (border !== undefined) safe.border = border;
    if (cellPadding !== undefined) safe.cellpadding = cellPadding;
    if (cellSpacing !== undefined) safe.cellspacing = cellSpacing;
    if (width !== undefined) safe.width = width;
    return safe;
  }

  const columnSpan = boundedIntegerAttribute(attributes.colspan, 6, 1);
  const rowSpan = boundedIntegerAttribute(attributes.rowspan, 23, 1);
  const width = boundedWidthAttribute(attributes.width);
  const alignment = attributes.align;
  const verticalAlignment = attributes.valign;
  if (columnSpan !== undefined) safe.colspan = columnSpan;
  if (rowSpan !== undefined) safe.rowspan = rowSpan;
  if (width !== undefined) safe.width = width;
  if (alignment === "left" || alignment === "center" || alignment === "right") safe.align = alignment;
  if (verticalAlignment === "top" || verticalAlignment === "middle" || verticalAlignment === "bottom") safe.valign = verticalAlignment;
  return safe;
}

const textPolicy: sanitizeHtml.IOptions = {
  ...htmlPolicy,
  allowedTags: [],
  allowedAttributes: {},
};

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderSource(source: string, values: Partial<Record<TemplateField, string>>, preserveValueLineBreaks = false): string {
  const fields = templatePlaceholders(source);
  if (fields === null) throw new TemplateRenderError();
  return source.replace(/\{\{\s*([A-Za-z][A-Za-z0-9]*)\s*\}\}/g, (_token, key: string) => {
    if (!templateFieldSchema.safeParse(key).success) throw new TemplateRenderError();
    const escapedValue = escapeHtml(values[key as TemplateField] ?? "");
    return preserveValueLineBreaks ? escapedValue.replace(/\r\n?|\n/g, "<br>") : escapedValue;
  });
}

function decodeEscapedHtmlText(value: string, decodeAngleBrackets = true): string {
  const namedEntities: Record<string, string> = {
    amp: "&",
    apos: "'",
    gt: ">",
    lt: "<",
    quot: '"',
  };
  return value.replace(/&(?:amp|apos|gt|lt|quot);|&#(?:x([\da-f]{1,6})|(\d{1,7}));/gi, (entity, hex: string | undefined, decimal: string | undefined) => {
    if (hex || decimal) {
      const codePoint = Number.parseInt(hex ?? decimal!, hex ? 16 : 10);
      if (!decodeAngleBrackets && (codePoint === 0x3c || codePoint === 0x3e)) return entity;
      if (codePoint <= 0x10ffff && !(codePoint >= 0xd800 && codePoint <= 0xdfff)) return String.fromCodePoint(codePoint);
      return "\uFFFD";
    }
    const name = entity.slice(1, -1).toLowerCase();
    if (!decodeAngleBrackets && (name === "lt" || name === "gt")) return entity;
    return namedEntities[name] ?? entity;
  });
}

function plainTextFromHtml(html: string): string {
  const separated = html
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .replace(/<\/(?:td|th)\s*>/gi, " | ")
    .replace(/<\/(?:tr|p|li|table|ul|ol)\s*>/gi, "\n");
  return decodeEscapedHtmlText(sanitizeHtml(separated, textPolicy))
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]*\|[ \t]*$/, "").trim())
    .filter(Boolean)
    .join("\n");
}

export function renderTemplate(input: TemplateRenderInput): TemplateRenderResult {
  const subjectParsed = templateSubjectSchema.safeParse(input.subjectTemplate);
  const bodyParsed = templateBodySchema.safeParse(input.bodyTemplate);
  if (!subjectParsed.success || !bodyParsed.success) throw new TemplateRenderError();
  if (input.requiredFields.some((field) => !templateFieldSchema.safeParse(field).success)) {
    throw new TemplateRenderError();
  }

  const subjectSource = renderSource(subjectParsed.data, input.values);
  const bodySource = renderSource(bodyParsed.data, input.values, true);
  const referencedFields = [...new Set([
    ...templatePlaceholders(subjectParsed.data)!,
    ...templatePlaceholders(bodyParsed.data)!,
  ])] as TemplateField[];
  const missingFields = referencedFields.filter((field) => !input.values[field]?.trim());
  const requiredMissingFields = [...new Set(input.requiredFields)].filter((field) => !input.values[field]?.trim());
  const subject = decodeEscapedHtmlText(sanitizeHtml(subjectSource, textPolicy), false).trim();
  const html = sanitizeHtml(bodySource, htmlPolicy);
  const text = plainTextFromHtml(html);
  return {
    subject,
    html,
    text,
    missingFields,
    requiredMissingFields,
    ready: requiredMissingFields.length === 0,
  };
}

function parseCalendarDate(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("A valid ISO calendar date is required");
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new Error("A valid ISO calendar date is required");
  }
  return date.getTime();
}

export function deriveNights(checkIn: string, checkOut: string): number {
  const firstNight = parseCalendarDate(checkIn);
  const checkout = parseCalendarDate(checkOut);
  const difference = checkout - firstNight;
  if (difference <= 0 || difference % 86_400_000 !== 0) throw new Error("Checkout must be after check-in");
  return difference / 86_400_000;
}

export function formatTemplateDate(value: string, locale: "en" | "vi"): string {
  const date = new Date(parseCalendarDate(value));
  const day = date.getUTCDate();
  const month = date.getUTCMonth();
  const year = date.getUTCFullYear();

  if (locale === "vi") {
    return `${String(day).padStart(2, "0")}/${String(month + 1).padStart(2, "0")}/${year}`;
  }

  const teen = day % 100;
  const suffix = teen >= 11 && teen <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[day % 10] ?? "th");
  const monthName = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][month];
  if (!monthName) throw new Error("A valid ISO calendar date is required");
  return `${String(day).padStart(2, "0")}${suffix} ${monthName} ${year}`;
}

export function formatVndAmount(value: string): string {
  if (!/^(0|[1-9][0-9]{0,12})$/.test(value) || BigInt(value) > 1_000_000_000_000n) {
    throw new Error("A valid VND amount is required");
  }
  return value.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}
