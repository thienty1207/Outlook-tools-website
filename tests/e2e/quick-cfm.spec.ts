import { expect, test } from "@playwright/test";
import { SQL } from "bun";
import { createBrowserIdentityFixtures, type BrowserIdentityFixtures } from "./identity-fixtures";

let identities: BrowserIdentityFixtures | undefined;
let fixtureWriter: SQL | undefined;
const propertyId = crypto.randomUUID();
const emptyPropertyId = crypto.randomUUID();
const roomId = crypto.randomUUID();
const serviceId = crypto.randomUUID();
const templateId = crypto.randomUUID();
const policyTopicId = crypto.randomUUID();
const propertyCode = `QCFM-E2E-${crypto.randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase()}`;
const emptyPropertyCode = `QCFM-EMPTY-${crypto.randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase()}`;

function normalizeLineEndings(value: string): string {
  return value.replace(/\r\n?/g, "\n");
}

test.beforeAll(async () => {
  identities = await createBrowserIdentityFixtures(["user"]);
  const databaseUrl = Bun.env.BRT_TEST_DATABASE_URL;
  if (!databaseUrl) throw new Error("The isolated SPEC-09 browser fixture database is not configured.");
  fixtureWriter = new SQL(databaseUrl);
  try {
    await fixtureWriter`
      INSERT INTO properties (id, code, name) VALUES
        (${propertyId}::uuid, ${propertyCode}, 'Synthetic SPEC-09 browser property'),
        (${emptyPropertyId}::uuid, ${emptyPropertyCode}, 'Synthetic SPEC-09 empty property')
    `;
    await fixtureWriter`INSERT INTO room_types (id, property_id, code, display_name_vi, display_name_en) VALUES (${roomId}::uuid, ${propertyId}::uuid, 'DLX', 'Phòng tổng hợp', 'Synthetic Deluxe')`;
    await fixtureWriter`INSERT INTO service_codes (id, property_id, code, label_vi, label_en) VALUES (${serviceId}::uuid, ${propertyId}::uuid, 'BREAKFAST', 'Bữa sáng tổng hợp', 'Synthetic breakfast')`;
    await fixtureWriter`
      INSERT INTO service_rate_revisions (service_code_id, amount_vnd, unit, effective_from, status, revision, approved_by, approved_at)
      VALUES (${serviceId}::uuid, 120000, 'PER_PERSON', '2020-01-01', 'APPROVED', 1, ${identities.users[0]!.id}, now())
    `;
    await fixtureWriter`INSERT INTO signatures (user_id, display_name, title, body) VALUES (${identities.users[0]!.id}, 'Synthetic Staff', 'Reservations', 'Synthetic signature')`;
    await fixtureWriter`INSERT INTO knowledge_topics (id, property_id, topic_key) VALUES (${policyTopicId}::uuid, ${propertyId}::uuid, 'GENERAL_POLICY')`;
    await fixtureWriter`
      INSERT INTO content_revisions (property_id, topic_key, locale, label, content_type, body, conditions, effective_from, status, revision, approved_by, approved_at)
      VALUES (${propertyId}::uuid, 'GENERAL_POLICY', 'en', 'Synthetic general policy', 'POLICY', 'Synthetic approved policy.', '{}'::jsonb, '2020-01-01', 'APPROVED', 1, ${identities.users[0]!.id}, now())
    `;
    await fixtureWriter`
      INSERT INTO templates (id, property_id, kind, locale, variant, revision, status, subject_template, body_template, required_fields, approved_by, approved_at) VALUES
        (${templateId}::uuid, ${propertyId}::uuid, 'CFM', 'en', 'RESORT', 1, 'APPROVED', 'Synthetic CFM · {{guestName}}',
          '<table><tbody><tr><th>Guest</th><td>{{guestName}}</td><td>{{roomLabel}}</td></tr><tr><th>Guests</th><td>{{adultCount}} adults · {{childCountUnder12}} children under 12</td></tr><tr><th>Special request</th><td>{{specialRequest}}</td></tr><tr><th>Rate</th><td>{{roomRateVnd}}</td><td>{{nights}}</td></tr></tbody></table><p>{{services}} · Phòng tổng hợp · Bữa sáng</p><p>{{signature}}</p><script>window.__templateScriptRan = true</script><img src="https://clipboard-test.invalid/pixel" onerror="window.__templateImageRan = true">',
          '["guestName", "roomLabel", "roomRateVnd", "adultCount", "childCountUnder12", "specialRequest", "services", "bookingPolicy", "signature"]'::jsonb, ${identities.users[0]!.id}, now()),
        (${crypto.randomUUID()}::uuid, ${propertyId}::uuid, 'CFM', 'en', 'VILLA', 1, 'APPROVED', 'Synthetic Villa CFM · {{guestName}}',
          '<p>{{guestName}} · {{roomLabel}} · {{roomRateVnd}} · {{nights}}</p><p>{{totalAmountManual}}</p><p>{{services}}</p><p>{{signature}}</p>',
          '["guestName", "roomLabel", "roomRateVnd", "services", "bookingPolicy", "signature", "totalAmountManual"]'::jsonb, ${identities.users[0]!.id}, now())
    `;
  } catch (error) {
    await cleanupBusinessFixtures();
    await fixtureWriter?.close();
    fixtureWriter = undefined;
    await identities.cleanup();
    identities = undefined;
    throw error;
  }
});

async function cleanupBusinessFixtures() {
  if (!fixtureWriter) return;
  try {
    await fixtureWriter`ALTER TABLE templates DISABLE TRIGGER USER`;
    await fixtureWriter`ALTER TABLE content_revisions DISABLE TRIGGER USER`;
    await fixtureWriter`ALTER TABLE service_rate_revisions DISABLE TRIGGER USER`;
    await fixtureWriter`DELETE FROM audit_events WHERE entity_id = ${templateId}`;
    await fixtureWriter`DELETE FROM templates WHERE property_id IN (${propertyId}::uuid, ${emptyPropertyId}::uuid)`;
    await fixtureWriter`DELETE FROM content_revisions WHERE property_id = ${propertyId}::uuid`;
    await fixtureWriter`DELETE FROM knowledge_topics WHERE property_id = ${propertyId}::uuid`;
    await fixtureWriter`DELETE FROM service_rate_revisions WHERE service_code_id = ${serviceId}::uuid`;
    await fixtureWriter`DELETE FROM service_codes WHERE id = ${serviceId}::uuid`;
    await fixtureWriter`DELETE FROM room_types WHERE id = ${roomId}::uuid`;
    await fixtureWriter`DELETE FROM properties WHERE id IN (${propertyId}::uuid, ${emptyPropertyId}::uuid)`;
    const remaining = await fixtureWriter`
      SELECT (SELECT count(*)::int FROM properties WHERE id IN (${propertyId}::uuid, ${emptyPropertyId}::uuid)) AS properties,
             (SELECT count(*)::int FROM room_types WHERE id = ${roomId}::uuid) AS rooms,
             (SELECT count(*)::int FROM service_codes WHERE id = ${serviceId}::uuid) AS services
    ` as Array<{ properties: number; rooms: number; services: number }>;
    if (Object.values(remaining[0] ?? {}).some((count) => Number(count) !== 0)) {
      throw new Error("Synthetic SPEC-09 browser business fixtures were not cleaned.");
    }
  } finally {
    await Promise.all([
      fixtureWriter`ALTER TABLE templates ENABLE TRIGGER USER`,
      fixtureWriter`ALTER TABLE content_revisions ENABLE TRIGGER USER`,
      fixtureWriter`ALTER TABLE service_rate_revisions ENABLE TRIGGER USER`,
    ]);
  }
}

test.afterAll(async () => {
  try {
    await cleanupBusinessFixtures();
  } finally {
    await fixtureWriter?.close();
    await identities?.cleanup();
    fixtureWriter = undefined;
    identities = undefined;
  }
});

async function logIn(page: import("@playwright/test").Page) {
  const user = identities?.users[0];
  if (!user || !identities) throw new Error("The synthetic SPEC-09 browser account was not provisioned.");
  await page.goto("/cfm");
  await expect(page).toHaveURL(/\/login\?next=/);
  await page.getByLabel("Email address").fill(user.email);
  await page.getByLabel("Password").fill(identities.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/cfm");
}

async function generateClipboardPreview(page: import("@playwright/test").Page, guestName = "Synthetic Clipboard Guest", variant: "RESORT" | "VILLA" = "RESORT") {
  await logIn(page);
  await page.getByLabel("Property").selectOption(propertyId);
  await page.getByLabel("Language").selectOption("en");
  await page.getByLabel("CFM variant").selectOption(variant);
  await page.getByLabel("Applicable date").fill("2031-04-01");
  await page.getByLabel("Guest name").fill(guestName);
  await page.getByLabel("Adults").fill("2");
  await page.getByLabel("Children under 12").fill("0");
  await page.getByLabel("Special request").fill("Synthetic test request");
  await page.getByLabel("Check-in").fill("2031-04-10");
  await page.getByLabel("Check-out").fill("2031-04-12");
  await page.getByLabel("Room", { exact: true }).selectOption("DLX");
  await page.getByLabel("Room rate (VND, entered by staff)").fill("7654321");
  await page.getByLabel("Service", { exact: true }).selectOption("BREAKFAST");
  await page.getByLabel("Service quantity").fill("2");
  await page.getByRole("button", { name: "Add service" }).click();
  await page.getByRole("checkbox", { name: /Synthetic general policy/ }).check();
  await page.getByRole("button", { name: "Generate preview" }).click();
  await expect(page.getByLabel("Preview subject")).toHaveValue(`${variant === "VILLA" ? "Synthetic Villa CFM" : "Synthetic CFM"} · ${guestName}`);
}

test("T08-01/T08-03/T08-09/T09-01P: staff can review parsed fields without mapping booking code to confirmation number", async ({ page }) => {
  await logIn(page);
  await page.getByLabel("Property").selectOption(propertyId);
  await page.getByLabel("Language").selectOption("en");
  await page.getByLabel("CFM variant").selectOption("RESORT");
  await page.getByLabel("Applicable date").fill("2031-04-01");
  const line = [
    "Booking code: SYN-BOOKING-E2E",
    "Guest name: Synthetic Parser Guest",
    "Adults: 2",
    "Children under 12: 1",
    "Arrival date: 02nd Feb 2031",
    "Departure date: 05th Feb 2031",
    "Nights: 3",
    "Room type: 2×DLX",
    "Room rate: 2,500,000 VND/room/night",
    "Services: BREAKFAST x2",
    "Total: 9,876,543 VND",
  ].join(" | ");
  await page.getByLabel("Booking line").fill(line);
  await page.getByRole("button", { name: "Parse booking line", exact: true }).click();
  await expect(page.getByTestId("booking-parse-status")).toContainText("ready for review");
  await expect(page.getByTestId("parsed-booking-code")).toContainText("SYN-BOOKING-E2E");
  await page.getByRole("button", { name: "Apply parsed fields for review" }).click();
  await expect(page.getByLabel("Guest name")).toHaveValue("Synthetic Parser Guest");
  await expect(page.getByLabel("Adults")).toHaveValue("2");
  await expect(page.getByLabel("Children under 12")).toHaveValue("1");
  await expect(page.getByLabel("Check-in")).toHaveValue("2031-02-02");
  await expect(page.getByLabel("Check-out")).toHaveValue("2031-02-05");
  await expect(page.getByLabel("Room", { exact: true })).toHaveValue("DLX");
  await expect(page.getByLabel("Room count")).toHaveValue("2");
  await expect(page.getByLabel("Room rate (VND, entered by staff)")).toHaveValue("2500000");
  await expect(page.getByLabel("Confirmation number")).toHaveValue("");
  await expect(page.getByRole("button", { name: "Remove BREAKFAST" })).toBeVisible();
  await page.getByRole("checkbox", { name: /Synthetic general policy/ }).check();
  await page.getByRole("button", { name: "Generate preview" }).click();
  await expect(page.getByLabel("Preview subject")).toHaveValue("Synthetic CFM · Synthetic Parser Guest");
  await expect(page.getByLabel("Confirmation number")).toHaveValue("");
  const previewText = await page.getByLabel("Preview body").inputValue();
  expect(previewText).toContain("2 adults · 1 children under 12");
  expect(previewText).toContain("2,500,000");
  expect(previewText).toContain("120,000 VND / PER_PERSON · quantity 2");
  expect(previewText).not.toContain("240,000");
  const browserState = await page.evaluate(() => ({
    url: window.location.href,
    localStorage: Object.values(localStorage),
    sessionStorage: Object.values(sessionStorage),
  }));
  const serializedBrowserState = JSON.stringify(browserState);
  expect(serializedBrowserState).not.toContain("Synthetic Parser Guest");
  expect(serializedBrowserState).not.toContain("SYN-BOOKING-E2E");
});

test("T10-01: CFM copy writes current rich and plain body plus a separate subject to the real clipboard", async ({ page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: "http://127.0.0.1:4179" });
  await generateClipboardPreview(page);
  await page.getByRole("button", { name: "Copy body to Outlook" }).click();
  await expect(page.getByRole("status", { name: "Clipboard status" })).toHaveText("CFM body copied as HTML for Outlook.");

  const bodyClipboard = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    if (!item) throw new Error("No clipboard item was written.");
    return {
      html: await (await item.getType("text/html")).text(),
      text: await (await item.getType("text/plain")).text(),
    };
  });
  const previewText = await page.getByLabel("Preview body").inputValue();
  expect(normalizeLineEndings(bodyClipboard.text)).toBe(normalizeLineEndings(previewText));
  expect(bodyClipboard.html).toContain("<table>");
  expect(bodyClipboard.html).toContain("Phòng tổng hợp");
  expect(bodyClipboard.html).toContain("Bữa sáng");
  expect(bodyClipboard.html).not.toMatch(/<script|<img|onerror|clipboard-test\.invalid/i);

  await page.getByRole("button", { name: "Copy subject" }).click();
  await expect(page.getByRole("status", { name: "Clipboard status" })).toHaveText("CFM subject copied as plain text.");
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("Synthetic CFM · Synthetic Clipboard Guest");
  const securityFlags = await page.evaluate(() => ({ scriptRan: Boolean((window as Window & { __templateScriptRan?: boolean }).__templateScriptRan), imageRan: Boolean((window as Window & { __templateImageRan?: boolean }).__templateImageRan) }));
  expect(securityFlags).toEqual({ scriptRan: false, imageRan: false });
});

test("T10-02: unsupported ClipboardItem falls back to real plain-text clipboard write", async ({ page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: "http://127.0.0.1:4179" });
  await generateClipboardPreview(page, "Synthetic Fallback Guest");
  await page.evaluate(() => Object.defineProperty(window, "ClipboardItem", { configurable: true, value: undefined }));
  await page.getByRole("button", { name: "Copy body to Outlook" }).click();
  await expect(page.getByRole("status", { name: "Clipboard status" })).toHaveText("CFM body copied as plain text.");
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("Synthetic Fallback Guest");
});

test("T10-02: denied clipboard permission selects body text and explains manual copy", async ({ page }) => {
  await generateClipboardPreview(page, "Synthetic Manual Copy Guest");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Browser.setPermission", { permission: { name: "clipboard-read" }, setting: "denied", origin: "http://127.0.0.1:4179" });
  await cdp.send("Browser.setPermission", { permission: { name: "clipboard-write" }, setting: "denied", origin: "http://127.0.0.1:4179" });
  await page.getByRole("button", { name: "Copy body to Outlook" }).click();
  await expect(page.getByRole("status", { name: "Clipboard status" })).toHaveText("Automatic copy failed. The preview body is selected; copy it manually.");
  const selection = await page.getByLabel("Preview body").evaluate((element) => ({
    active: document.activeElement === element,
    selected: (element as HTMLTextAreaElement).selectionEnd > (element as HTMLTextAreaElement).selectionStart,
  }));
  expect(selection).toEqual({ active: true, selected: true });
});

test("T10-03: missing required CFM fields disable subject and body copy", async ({ page }) => {
  await generateClipboardPreview(page, "Synthetic Incomplete Guest", "VILLA");
  await expect(page.getByLabel("Manual total (VND)")).toHaveValue("");
  await expect(page.getByRole("button", { name: "Copy subject" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Copy body to Outlook" })).toBeDisabled();
});

test("T10-03: changing a booking detail removes copy controls for the stale preview", async ({ page }) => {
  await generateClipboardPreview(page, "Synthetic Stale Guest");
  await expect(page.getByRole("button", { name: "Copy body to Outlook" })).toBeEnabled();
  await page.getByLabel("Check-out").fill("2031-04-13");
  await expect(page.getByRole("button", { name: /Copy (body|subject)/ })).toHaveCount(0);
  await expect(page.getByText("Generate a new preview after changing any booking detail.", { exact: true })).toBeVisible();
});

test("T10-06: edited markup is escaped in copied HTML and causes no remote request", async ({ page }) => {
  const remoteRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().startsWith("https://clipboard-test.invalid/")) remoteRequests.push(request.url());
  });
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: "http://127.0.0.1:4179" });
  await generateClipboardPreview(page, "Synthetic Security Guest");
  const attack = '<img src="https://clipboard-test.invalid/user" onerror="window.__editedImageRan=true"><script>window.__editedScriptRan=true</script>';
  await page.getByLabel("Preview body").fill(attack);
  await page.getByRole("button", { name: "Copy body to Outlook" }).click();
  await expect(page.getByRole("status", { name: "Clipboard status" })).toHaveText("CFM body copied as HTML for Outlook.");
  const copiedHtml = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    if (!item) throw new Error("No clipboard item was written.");
    return (await (await item.getType("text/html")).text());
  });
  expect(copiedHtml).toContain('&lt;img src="https://clipboard-test.invalid/user"');
  expect(copiedHtml).not.toMatch(/<script|<img/i);
  const activeMarkup = await page.evaluate((html) => {
    const documentFromClipboard = new DOMParser().parseFromString(html, "text/html");
    return Boolean(documentFromClipboard.querySelector("script, img, [onerror]"));
  }, copiedHtml);
  expect(activeMarkup).toBe(false);
  expect(remoteRequests).toEqual([]);
});

test("T10-04: CFM copy controls stay keyboard accessible and fit a 390px viewport", async ({ page }) => {
  await generateClipboardPreview(page, "Synthetic Mobile Guest");
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(page.getByTestId("cfm-scope")).toContainText("Synthetic");
  await expect(page.getByTestId("cfm-scope")).toContainText("English");
  await expect(page.getByTestId("cfm-scope")).toContainText("RESORT");
  const previewBody = page.getByLabel("Preview body");
  const bodyCopy = page.getByRole("button", { name: "Copy body to Outlook" });
  await previewBody.focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Copy subject" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(bodyCopy).toBeFocused();
  const desktopDimensions = await page.evaluate(() => ({ viewport: window.innerWidth, document: document.documentElement.scrollWidth }));
  expect(desktopDimensions.document).toBeLessThanOrEqual(desktopDimensions.viewport);
  await page.setViewportSize({ width: 390, height: 844 });
  const dimensions = await page.evaluate(() => ({ viewport: window.innerWidth, document: document.documentElement.scrollWidth }));
  expect(dimensions.document).toBeLessThanOrEqual(dimensions.viewport);
});

test("T09-01/T09-02/T09-06: structured CFM input, canonical preview, manual edit flag, and booking edit invalidation", async ({ page }) => {
  const storageWrites: string[] = [];
  await page.addInitScript(() => {
    const originalSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key: string, value: string) {
      (window as Window & { __brtStorageWrites?: string[] }).__brtStorageWrites ??= [];
      (window as Window & { __brtStorageWrites?: string[] }).__brtStorageWrites!.push(`${key}=${value}`);
      return originalSetItem.call(this, key, value);
    };
  });
  await logIn(page);
  await expect(page.getByRole("heading", { name: "Quick CFM" })).toBeVisible();
  await page.getByLabel("Property").selectOption(propertyId);
  await page.getByLabel("Language").selectOption("en");
  await page.getByLabel("CFM variant").selectOption("RESORT");
  await page.getByLabel("Applicable date").fill("2031-04-01");
  await page.getByLabel("Guest name").fill("Synthetic Browser Guest");
  await page.getByLabel("Adults").fill("2");
  await page.getByLabel("Children under 12").fill("1");
  await page.getByLabel("Special request").fill("Synthetic TEST-09 request");
  await page.getByLabel("Check-in").fill("2031-04-10");
  await page.getByLabel("Check-out").fill("2031-04-12");
  await page.getByLabel("Room", { exact: true }).selectOption("DLX");
  await page.getByLabel("Room rate (VND, entered by staff)").fill("7654321");
  await page.getByLabel("Service", { exact: true }).selectOption("BREAKFAST");
  await page.getByLabel("Service quantity").fill("2");
  await page.getByRole("button", { name: "Add service" }).click();
  await page.getByRole("checkbox", { name: /Synthetic general policy/ }).check();
  await page.getByRole("button", { name: "Generate preview" }).click();
  await expect(page.getByLabel("Preview subject")).toHaveValue("Synthetic CFM · Synthetic Browser Guest");
  await expect(page.getByLabel("Preview body")).toHaveValue(/Synthetic Browser Guest[\s\S]*2 adults · 1 children under 12[\s\S]*Synthetic TEST-09 request[\s\S]*7,654,321[\s\S]*2/);
  await expect(page.getByLabel("Preview body")).toHaveValue(/120,000 VND \/ PER_PERSON · quantity 2/);
  await expect(page.getByLabel("Preview body")).not.toHaveValue(/240,000/);
  await expect(page.getByTestId("cfm-revisions")).toContainText("Revision 1");
  await expect(page.getByRole("button", { name: "Copy subject" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Copy body to Outlook" })).toBeEnabled();

  await page.getByLabel("Preview body").fill("Manually edited synthetic preview");
  await expect(page.getByText(/Preview edited manually/)).toBeVisible();
  await page.getByLabel("Check-out").fill("2031-04-13");
  await expect(page.getByText("Generate a new preview after changing any booking detail.", { exact: true })).toBeVisible();
  await expect(page.getByText(/Preview edited manually/)).toHaveCount(0);

  await page.evaluate(() => {
    const writes = (window as Window & { __brtStorageWrites?: string[] }).__brtStorageWrites ?? [];
    const values = [...Object.values(localStorage), ...Object.values(sessionStorage)].join("\n");
    return { writes, values };
  }).then((storage) => {
    storageWrites.push(...storage.writes);
    expect(storage.values).not.toContain("Synthetic Browser Guest");
    expect(storage.values).not.toContain("Manually edited synthetic preview");
    expect(storageWrites.join("\n")).not.toContain("Synthetic Browser Guest");
    expect(storageWrites.join("\n")).not.toContain("Manually edited synthetic preview");
  });

  await page.reload();
  await expect(page.getByLabel("Guest name")).toHaveValue("");
  await expect(page.getByTestId("cfm-preview")).toContainText("No preview yet");
});

test("T09-04: switching the CFM variant clears the current preview", async ({ page }) => {
  await logIn(page);
  await page.getByLabel("Property").selectOption(propertyId);
  await page.getByLabel("Language").selectOption("en");
  await page.getByLabel("CFM variant").selectOption("RESORT");
  await page.getByLabel("Applicable date").fill("2031-04-01");
  await expect(page.getByLabel("Manual total (VND)")).toHaveCount(0);
  await page.getByLabel("Guest name").fill("Synthetic Variant Guest");
  await page.getByLabel("Check-in").fill("2031-04-10");
  await page.getByLabel("Check-out").fill("2031-04-12");
  await page.getByLabel("Room", { exact: true }).selectOption("DLX");
  await page.getByLabel("Room rate (VND, entered by staff)").fill("1000000");
  await page.getByLabel("Service", { exact: true }).selectOption("BREAKFAST");
  await page.getByRole("button", { name: "Add service" }).click();
  await page.getByRole("checkbox", { name: /Synthetic general policy/ }).check();
  await page.getByRole("button", { name: "Generate preview" }).click();
  await expect(page.getByLabel("Preview subject")).toHaveValue("Synthetic CFM · Synthetic Variant Guest");
  await page.getByLabel("CFM variant").selectOption("VILLA");
  await expect(page.getByText("Generate a new preview after changing any booking detail.", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Manual total (VND)")).toBeVisible();
  await page.getByLabel("Manual total (VND)").fill("7654321");
  await page.getByLabel("CFM variant").selectOption("RESORT");
  await expect(page.getByLabel("Manual total (VND)")).toHaveCount(0);
  await page.getByLabel("CFM variant").selectOption("VILLA");
  await expect(page.getByLabel("Manual total (VND)")).toHaveValue("");
});

test("T09-08: empty approved catalog shows no default selections and disables generation", async ({ page }) => {
  await logIn(page);
  await page.getByLabel("Property").selectOption(emptyPropertyId);
  await page.getByLabel("Language").selectOption("en");
  await page.getByLabel("CFM variant").selectOption("RESORT");
  await page.getByLabel("Applicable date").fill("2031-04-01");
  await page.getByLabel("Check-in").fill("2031-04-10");
  await page.getByLabel("Check-out").fill("2031-04-12");
  await expect(page.getByText("No active rooms are configured for this property.", { exact: true })).toBeVisible();
  await expect(page.getByText("No active services are configured for this property.", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Generate preview" })).toBeDisabled();
  await expect(page.getByLabel("Room", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("Service", { exact: true })).toHaveCount(0);
});

test("T09-06: review form remains usable at a narrow viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await logIn(page);
  await expect(page.getByRole("heading", { name: "Quick CFM" })).toBeVisible();
  await expect(page.getByLabel("Property")).toBeVisible();
  const layout = await page.evaluate(() => ({
    viewportWidth: window.innerWidth,
    documentWidth: document.documentElement.scrollWidth,
  }));
  expect(layout.documentWidth).toBeLessThanOrEqual(layout.viewportWidth);
});

test("T09-06: an older in-flight generation cannot restore a preview after booking edits", async ({ page }) => {
  let signalRequest!: () => void;
  let releaseResponse!: () => void;
  const requestStarted = new Promise<void>((resolve) => { signalRequest = resolve; });
  const responseGate = new Promise<void>((resolve) => { releaseResponse = resolve; });
  const responseReceived = page.waitForResponse((response) => response.url().endsWith("/api/cfm/generate"));
  await page.route("**/api/cfm/generate", async (route) => {
    signalRequest();
    await responseGate;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        subject: "Old synthetic guest",
        html: "<p>Old synthetic guest</p>",
        text: "Old synthetic guest",
        missingFields: [],
        warnings: [],
        revisions: { template: { id: crypto.randomUUID(), revision: 1 }, paymentProfile: null, services: [], policies: [] },
        ready: true,
        issues: [],
      }),
    });
  });

  await logIn(page);
  await page.getByLabel("Property").selectOption(propertyId);
  await page.getByLabel("Language").selectOption("en");
  await page.getByLabel("CFM variant").selectOption("RESORT");
  await page.getByLabel("Applicable date").fill("2031-04-01");
  await page.getByLabel("Guest name").fill("Original synthetic guest");
  await page.getByLabel("Check-in").fill("2031-04-10");
  await page.getByLabel("Check-out").fill("2031-04-12");
  await page.getByLabel("Room", { exact: true }).selectOption("DLX");
  await page.getByLabel("Room rate (VND, entered by staff)").fill("7654321");
  await page.getByRole("checkbox", { name: /Synthetic general policy/ }).check();
  await page.getByRole("button", { name: "Generate preview" }).click();
  await requestStarted;
  await page.getByLabel("Guest name").fill("Updated synthetic guest");
  releaseResponse();
  await responseReceived;

  await expect(page.getByTestId("cfm-preview")).toContainText("No preview yet");
  await expect(page.getByLabel("Preview subject")).toHaveCount(0);
  await expect(page.getByText("Old synthetic guest", { exact: true })).toHaveCount(0);
});

test("T09-02: duplicate selected services keep separate revision rows without breaking preview", async ({ page }) => {
  await logIn(page);
  await page.getByLabel("Property").selectOption(propertyId);
  await page.getByLabel("Language").selectOption("en");
  await page.getByLabel("CFM variant").selectOption("RESORT");
  await page.getByLabel("Applicable date").fill("2031-04-01");
  await page.getByLabel("Guest name").fill("Synthetic duplicate guest");
  await page.getByLabel("Check-in").fill("2031-04-10");
  await page.getByLabel("Check-out").fill("2031-04-12");
  await page.getByLabel("Room", { exact: true }).selectOption("DLX");
  await page.getByLabel("Room rate (VND, entered by staff)").fill("7654321");
  await page.getByLabel("Service", { exact: true }).selectOption("BREAKFAST");
  await page.getByRole("button", { name: "Add service" }).click();
  await page.getByLabel("Service", { exact: true }).selectOption("BREAKFAST");
  await page.getByRole("button", { name: "Add service" }).click();
  await page.getByRole("checkbox", { name: /Synthetic general policy/ }).check();
  await page.getByRole("button", { name: "Generate preview" }).click();

  await expect(page.getByTestId("cfm-revisions").getByText("Service BREAKFAST · Revision 1", { exact: true })).toHaveCount(2);
});

test("T09-01: a policy after the first 100 mixed knowledge topics remains selectable", async ({ page }) => {
  const firstPage = Array.from({ length: 100 }, (_, index) => ({
    topicId: `10000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    topicKey: `INFO_${index + 1}`,
    revisionId: `20000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    revision: 1,
    label: `Synthetic information ${index + 1}`,
    contentType: "INFO",
    body: "Synthetic information fixture.",
    conditions: {},
  }));
  await page.route("**/api/kb/topics?*", async (route) => {
    const pageNumber = new URL(route.request().url()).searchParams.get("page");
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        items: pageNumber === "1" ? firstPage : [{
          topicId: "30000000-0000-4000-8000-000000000001",
          topicKey: "LATE_POLICY",
          revisionId: "30000000-0000-4000-8000-000000000002",
          revision: 1,
          label: "Synthetic policy after page one",
          contentType: "POLICY",
          body: "Synthetic policy fixture.",
          conditions: {},
        }],
        page: Number(pageNumber ?? 1),
        limit: 100,
        total: 101,
      }),
    });
  });

  await logIn(page);
  await page.getByLabel("Property").selectOption(propertyId);
  await page.getByLabel("Language").selectOption("en");
  await page.getByLabel("CFM variant").selectOption("RESORT");
  await page.getByLabel("Applicable date").fill("2031-04-01");
  await expect(page.getByRole("checkbox", { name: /Synthetic policy after page one/ })).toBeVisible();
});

test("T09-02: services with different rates on the selected date and stay cannot be added", async ({ page }) => {
  await page.route("**/api/catalog/services?*", async (route) => {
    const params = new URL(route.request().url()).searchParams;
    const rate = params.has("asOf")
      ? { id: "40000000-0000-4000-8000-000000000001", revision: 1, amountVnd: "100000", unit: "PER_PERSON", effectiveFrom: "2031-01-01", effectiveTo: "2031-04-10" }
      : { id: "40000000-0000-4000-8000-000000000002", revision: 2, amountVnd: "120000", unit: "PER_PERSON", effectiveFrom: "2031-04-10", effectiveTo: null };
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items: [{ id: serviceId, propertyId, code: "BREAKFAST", label: "Synthetic breakfast", aliases: [], rateState: "effective", rate }] }),
    });
  });

  await logIn(page);
  await page.getByLabel("Property").selectOption(propertyId);
  await page.getByLabel("Language").selectOption("en");
  await page.getByLabel("CFM variant").selectOption("RESORT");
  await page.getByLabel("Applicable date").fill("2031-04-01");
  await page.getByLabel("Check-in").fill("2031-04-10");
  await page.getByLabel("Check-out").fill("2031-04-12");
  const mismatched = page.getByRole("option", { name: /rate differs between selected date and stay/i });
  await expect(mismatched).toHaveCount(1);
  await expect(mismatched).toBeDisabled();
});

test("T09-06: fractional booking counts stay visible and block generation", async ({ page }) => {
  await logIn(page);
  await page.getByLabel("Property").selectOption(propertyId);
  await page.getByLabel("Language").selectOption("en");
  await page.getByLabel("CFM variant").selectOption("RESORT");
  await page.getByLabel("Applicable date").fill("2031-04-01");
  await page.getByLabel("Guest name").fill("Synthetic fractional-count guest");
  await page.getByLabel("Check-in").fill("2031-04-10");
  await page.getByLabel("Check-out").fill("2031-04-12");
  await page.getByLabel("Room", { exact: true }).selectOption("DLX");
  await page.getByLabel("Room rate (VND, entered by staff)").fill("7654321");
  await page.getByRole("checkbox", { name: /Synthetic general policy/ }).check();
  await page.getByLabel("Room count").fill("1.5");

  await expect(page.getByText("Room count must be a whole number between 1 and 1,000.", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Generate preview" })).toBeDisabled();
});
