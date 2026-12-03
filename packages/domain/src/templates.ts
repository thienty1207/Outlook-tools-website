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
  allowedAttributes: { a: ["href"] },
  allowedSchemes: ["http", "https", "mailto"],
  allowedSchemesAppliedToAttributes: ["href"],
  allowProtocolRelative: false,
  disallowedTagsMode: "discard",
  nonTextTags: ["script", "style", "textarea", "option", "xmp", "noembed", "noframes", "noscript"],
  nestingLimit: 20,
  parseStyleAttributes: false,
};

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
