import { expect, test } from "bun:test";
import {
  templateBodySchema,
  templateRenderRequestSchema,
  templateScopeSchema,
  templateTemplateCreateSchema,
  templateVariantSchema,
} from "../../packages/contracts/src/templates";
import { deriveNights, formatTemplateDate, formatVndAmount, renderTemplate } from "../../packages/domain/src/templates";
import { parsePaymentProfileDetailsInput } from "../../apps/web/src/lib/payment-details";

test("T06-01: accepts exactly the four CFM locale/variant combinations and an explicit email scope", () => {
  const base = { propertyId: crypto.randomUUID(), kind: "CFM" };
  for (const variant of ["RESORT", "VILLA"] as const) {
    for (const locale of ["vi", "en"] as const) {
      expect(templateScopeSchema.safeParse({ ...base, variant, locale }).success).toBe(true);
    }
  }
  expect(templateScopeSchema.safeParse({ ...base, kind: "EMAIL", locale: "en" }).success).toBe(true);
  expect(templateScopeSchema.safeParse({ ...base, locale: "vi" }).success).toBe(false);
  expect(templateScopeSchema.safeParse({ ...base, variant: "EMAIL", locale: "vi" }).success).toBe(false);
  expect(templateVariantSchema.safeParse("VILLA").success).toBe(true);
});

test("T06-02/T06-03: template body accepts only exact allowlisted placeholders, never Nunjucks code", () => {
  expect(templateBodySchema.safeParse("<p>Hello {{ guestName }}</p>").success).toBe(true);
  expect(templateBodySchema.safeParse("{{ 7 * 7 }}").success).toBe(false);
  expect(templateBodySchema.safeParse("{% include '/etc/passwd' %}").success).toBe(false);
  expect(templateBodySchema.safeParse("{{ guestName | safe }}").success).toBe(false);
  expect(templateBodySchema.safeParse("{{ unknownField }}").success).toBe(false);
  expect(templateTemplateCreateSchema.safeParse({
    propertyId: crypto.randomUUID(),
    kind: "CFM",
    variant: "RESORT",
    locale: "vi",
    subjectTemplate: "{{ guestName }}",
    bodyTemplate: "<p>{{ checkIn }}</p>",
    requiredFields: ["guestName", "checkIn"],
  }).success).toBe(true);
});

test("T06-07: CFM template contract exposes only fields present in the selected Word forms", () => {
  const body = [
    "{{ adultCount }}", "{{ childCountUnder12 }}", "{{ specialRequest }}",
    "{{ paymentBeneficiaryName }}", "{{ paymentAccountNo }}", "{{ paymentBankName }}",
  ].join(" · ");
  expect(templateBodySchema.safeParse(body).success).toBe(true);
});

test("T06-01: invalid manual amounts fail schema parsing without throwing", () => {
  const base = {
    propertyId: crypto.randomUUID(),
    kind: "EMAIL",
    locale: "en",
    asOf: "2030-02-01",
  } as const;

  expect(() => templateRenderRequestSchema.safeParse({ ...base, roomRateVnd: "not-an-amount" })).not.toThrow();
  expect(templateRenderRequestSchema.safeParse({ ...base, roomRateVnd: "not-an-amount" }).success).toBe(false);
  expect(templateRenderRequestSchema.safeParse({ ...base, roomRateVnd: "1000000000001" }).success).toBe(false);
});

test("T06-01/T06-02: renderer sanitizes markup and escapes untrusted values", () => {
  const rendered = renderTemplate({
    subjectTemplate: "Confirmation for {{ guestName }}",
    bodyTemplate: "<table><tbody><tr><td>{{ guestName }}</td></tr></tbody></table><img src=x onerror=alert(1)><script>alert(1)</script>",
    requiredFields: ["guestName"],
    values: { guestName: "<img src=x>Synthetic guest" },
  });

  expect(rendered.ready).toBe(true);
  expect(rendered.html).toContain("<table>");
  expect(rendered.html).toContain("Synthetic guest");
  expect(rendered.html).not.toContain("<img");
  expect(rendered.html).not.toContain("<script");
  expect(rendered.html).toContain("&lt;img src=x&gt;");
  expect(rendered.text).toContain("Synthetic guest");
  expect(rendered.subject).not.toContain("<img");
});

test("T06-02/T06-07: renderer preserves bounded Word table spans and layout attributes", () => {
  const rendered = renderTemplate({
    subjectTemplate: "CFM layout",
    bodyTemplate: `<table border="1" cellpadding="4" cellspacing="0" width="100%"><tbody><tr><th colspan="2" rowspan="4" width="35%" valign="top">Bank account</th><td colspan="4" align="left">Synthetic value</td></tr></tbody></table><table border="999" cellpadding="999" width="javascript:alert(1)"><tbody><tr><td colspan="999" rowspan="-1" width="data:text/html">Unsafe attributes are removed</td></tr></tbody></table>`,
    requiredFields: [],
    values: {},
  });

  expect(rendered.html).toContain(`border="1"`);
  expect(rendered.html).toContain(`cellpadding="4"`);
  expect(rendered.html).toContain(`cellspacing="0"`);
  expect(rendered.html).toContain(`width="100%"`);
  expect(rendered.html).toContain(`colspan="2" rowspan="4" width="35%" valign="top"`);
  expect(rendered.html).toContain(`colspan="4" align="left"`);
  expect(rendered.html).not.toContain(`colspan="999"`);
  expect(rendered.html).not.toContain(`rowspan="-1"`);
  expect(rendered.html).not.toContain(`javascript:`);
  expect(rendered.html).not.toContain(`data:text/html`);
  expect(rendered.html).not.toContain(`border="999"`);
});

test("T06-04: missing required values block readiness without manufacturing values", () => {
  const rendered = renderTemplate({
    subjectTemplate: "{{ guestName }}",
    bodyTemplate: "{{ guestName }} · {{ totalAmountManual }}",
    requiredFields: ["guestName", "totalAmountManual"],
    values: { guestName: "Synthetic guest" },
  });

  expect(rendered).toMatchObject({ ready: false, missingFields: ["totalAmountManual"] });
  expect(rendered.subject).toBe("Synthetic guest");
  expect(rendered.html).not.toContain("undefined");
  expect(rendered.html).not.toContain("0");
});

test("T06-04: missing optional placeholders are reported without blocking readiness", () => {
  const rendered = renderTemplate({
    subjectTemplate: "Confirmation {{ confirmationNo }}",
    bodyTemplate: "Hello {{ guestName }} · {{ invoiceInfo }}",
    requiredFields: ["guestName"],
    values: { guestName: "Synthetic guest" },
  });

  expect(rendered.ready).toBe(true);
  expect(rendered.missingFields).toEqual(["confirmationNo", "invoiceInfo"]);
  expect(rendered.requiredMissingFields).toEqual([]);
});

test("T06-05: payment details JSON accepts only bounded, non-empty string fields", () => {
  expect(parsePaymentProfileDetailsInput('{"institution":" Synthetic bank "}')).toEqual({ institution: "Synthetic bank" });
  expect(parsePaymentProfileDetailsInput('{"accountNumber":null}')).toBeNull();
  expect(parsePaymentProfileDetailsInput('{"accountNumber":123}')).toBeNull();
  expect(parsePaymentProfileDetailsInput('{"nested":{"instruction":"test"}}')).toBeNull();
  expect(parsePaymentProfileDetailsInput("[]")).toBeNull();
  expect(parsePaymentProfileDetailsInput("not json")).toBeNull();
});

test("T06-01: date difference derives nights without calculating any amount", () => {
  expect(deriveNights("2030-02-27", "2030-03-01")).toBe(2);
  expect(() => deriveNights("2030-03-01", "2030-02-27")).toThrow();
  expect(() => deriveNights("2030-02-30", "2030-03-01")).toThrow();
});

test("T06-07: template date and VND display match the owner-provided forms", () => {
  expect(formatTemplateDate("2030-02-02", "en")).toBe("02nd Feb 2030");
  expect(formatTemplateDate("2030-03-01", "en")).toBe("01st Mar 2030");
  expect(formatTemplateDate("2030-03-20", "vi")).toBe("20/03/2030");
  expect(formatTemplateDate("2030-03-11", "en")).toBe("11th Mar 2030");
  expect(formatTemplateDate("2030-03-12", "en")).toBe("12th Mar 2030");
  expect(formatTemplateDate("2030-03-13", "en")).toBe("13th Mar 2030");
  expect(formatVndAmount("2345678")).toBe("2,345,678");
  expect(() => formatTemplateDate("2030-02-30", "en")).toThrow();
  expect(() => formatVndAmount("not-an-amount")).toThrow();
});

test("T06-01: unit rate and explicit quantity are rendered as supplied, never multiplied", () => {
  const rendered = renderTemplate({
    subjectTemplate: "Services",
    bodyTemplate: "{{ services }}",
    requiredFields: ["services"],
    values: { services: "Synthetic service — 80000 VND / PER_STAY · quantity 2" },
  });

  expect(rendered.ready).toBe(true);
  expect(rendered.text).toContain("80000 VND / PER_STAY · quantity 2");
  expect(rendered.text).not.toContain("160000");
});

test("CFM text preview separates table cells and preserves paragraph breaks", () => {
  const rendered = renderTemplate({
    subjectTemplate: "Confirmation",
    bodyTemplate: "<table><tbody><tr><td>Amount</td><td>100 VND</td></tr></tbody></table><p>Terms</p><p>Signature</p>",
    requiredFields: [],
    values: {},
  });

  expect(rendered.text).toContain("Amount | 100 VND");
  expect(rendered.text).toContain("Terms\nSignature");
});

test("template preview displays escaped values as text and preserves multiline value breaks", () => {
  const rendered = renderTemplate({
    subjectTemplate: "Hello {{ guestName }}",
    bodyTemplate: "<p>Dear {{ guestName }}</p><p>{{ signature }}</p>",
    requiredFields: ["guestName", "signature"],
    values: { guestName: "A & B", signature: "Line one\nLine two" },
  });

  expect(rendered.subject).toBe("Hello A & B");
  expect(rendered.text).toContain("Dear A & B");
  expect(rendered.text).toContain("Line one\nLine two");
  expect(rendered.html).toMatch(/Line one<br\s*\/?\s*>Line two/);

  const literalEntity = renderTemplate({
    subjectTemplate: "{{ guestName }}",
    bodyTemplate: "<p>{{ guestName }}</p>",
    requiredFields: [],
    values: { guestName: "A &amp; B" },
  });
  expect(literalEntity.subject).toBe("A &amp; B");
});
