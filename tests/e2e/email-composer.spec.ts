import { expect, test } from "@playwright/test";
import { SQL } from "bun";
import { createBrowserIdentityFixtures, type BrowserIdentityFixtures } from "./identity-fixtures";

let identities: BrowserIdentityFixtures | undefined;
let fixtureWriter: SQL | undefined;
const propertyId = crypto.randomUUID();
const emptyPropertyId = crypto.randomUUID();
const propertyCode = `EMAIL-E2E-${crypto.randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase()}`;
const emptyPropertyCode = `EMPTY-E2E-${crypto.randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase()}`;
const arrivalTopicId = crypto.randomUUID();
const childTopicId = crypto.randomUUID();
const arrivalRevisionId = crypto.randomUUID();
const childRevisionId = crypto.randomUUID();
const templateId = crypto.randomUUID();

function normalizeLineEndings(value: string): string {
  return value.replace(/\r\n?/g, "\n");
}

test.beforeAll(async () => {
  identities = await createBrowserIdentityFixtures(["user", "editor", "admin"]);
  const databaseUrl = Bun.env.BRT_TEST_DATABASE_URL;
  if (!databaseUrl) throw new Error("The isolated TEST-07 browser fixture database is not configured.");
  fixtureWriter = new SQL(databaseUrl);
  await fixtureWriter`
    INSERT INTO properties (id, code, name) VALUES
      (${propertyId}::uuid, ${propertyCode}, 'Synthetic TEST-07 email property'),
      (${emptyPropertyId}::uuid, ${emptyPropertyCode}, 'Synthetic TEST-07 empty property')
  `;
  await fixtureWriter`
    INSERT INTO knowledge_topics (id, property_id, topic_key) VALUES
      (${arrivalTopicId}::uuid, ${propertyId}::uuid, 'ARRIVAL_INFO'),
      (${childTopicId}::uuid, ${propertyId}::uuid, 'CHILD_POLICY')
  `;
  await fixtureWriter`
    INSERT INTO content_revisions (
      id, property_id, topic_key, locale, label, content_type, body, conditions,
      effective_from, status, revision, approved_by, approved_at
    ) VALUES
      (${arrivalRevisionId}::uuid, ${propertyId}::uuid, 'ARRIVAL_INFO', 'en', 'Arrival information', 'INFO', 'Welcome {{guestName}}.', '{}'::jsonb, '2020-01-01', 'APPROVED', 1, ${identities.users[2]!.id}, now()),
      (${childRevisionId}::uuid, ${propertyId}::uuid, 'CHILD_POLICY', 'en', 'Child policy', 'POLICY', 'Child age: {{childAge}}.', '{"childAge":{"min":0,"max":12}}'::jsonb, '2020-01-01', 'APPROVED', 1, ${identities.users[2]!.id}, now())
  `;
  await fixtureWriter`
    INSERT INTO content_revision_aliases (content_revision_id, locale, normalized_aliases)
    VALUES (${arrivalRevisionId}::uuid, 'en', ARRAY['arrival details', 'arrival instructions']::text[])
  `;
  await fixtureWriter`
    INSERT INTO templates (
      id, property_id, kind, locale, revision, status, subject_template, body_template, required_fields, approved_by, approved_at
    ) VALUES (
      ${templateId}::uuid, ${propertyId}::uuid, 'EMAIL', 'en', 1, 'APPROVED', 'Hello {{guestName}}',
      '<p>{{bookingPolicy}}</p>', '["guestName","bookingPolicy"]'::jsonb, ${identities.users[2]!.id}, now()
    )
  `;
});

test.afterAll(async () => {
  try {
    if (fixtureWriter) {
      await fixtureWriter`DELETE FROM email_favorites WHERE property_id = ${propertyId}::uuid`;
      await fixtureWriter`ALTER TABLE content_revisions DISABLE TRIGGER USER`;
      await fixtureWriter`ALTER TABLE templates DISABLE TRIGGER USER`;
      try {
        await fixtureWriter`DELETE FROM content_revision_aliases WHERE content_revision_id IN (${arrivalRevisionId}::uuid, ${childRevisionId}::uuid)`;
        await fixtureWriter`DELETE FROM content_revisions WHERE property_id = ${propertyId}::uuid`;
        await fixtureWriter`DELETE FROM templates WHERE id = ${templateId}::uuid`;
        await fixtureWriter`DELETE FROM knowledge_topics WHERE property_id = ${propertyId}::uuid`;
        await fixtureWriter`DELETE FROM properties WHERE id IN (${propertyId}::uuid, ${emptyPropertyId}::uuid)`;
        const remaining = await fixtureWriter`
          SELECT (SELECT count(*)::int FROM properties WHERE id IN (${propertyId}::uuid, ${emptyPropertyId}::uuid)) AS properties,
                 (SELECT count(*)::int FROM email_favorites WHERE property_id = ${propertyId}::uuid) AS favorites
        ` as Array<{ properties: number; favorites: number }>;
        if (Number(remaining[0]?.properties) !== 0 || Number(remaining[0]?.favorites) !== 0) {
          throw new Error("Synthetic TEST-07 browser fixtures were not cleaned.");
        }
      } finally {
        await fixtureWriter`ALTER TABLE content_revisions ENABLE TRIGGER USER`;
        await fixtureWriter`ALTER TABLE templates ENABLE TRIGGER USER`;
      }
    }
  } finally {
    await fixtureWriter?.close();
    await identities?.cleanup();
    fixtureWriter = undefined;
    identities = undefined;
  }
});

async function logIn(page: import("@playwright/test").Page, role: "user" | "editor" | "admin") {
  const user = identities?.users.find((candidate) => candidate.role === role);
  if (!user || !identities) throw new Error(`The synthetic browser ${role} fixture was not provisioned.`);
  await page.goto("/email");
  await expect(page).toHaveURL(/\/login\?next=/);
  await page.getByLabel("Email address").fill(user.email);
  await page.getByLabel("Password").fill(identities.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/email");
}

async function logOut(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL("/login");
}

test("T07-01/T07-02/T07-03/T07-06/T10-01/T10-03/T10-04: composer preview, Outlook clipboard, stale preview, and metadata favorites", async ({ page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: "http://127.0.0.1:4179" });
  await page.route("**/api/kb/properties", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 250));
    await route.continue();
  });
  await logIn(page, "user");
  const emailLink = page.getByRole("link", { name: "Email composer", exact: true });
  await expect(emailLink).toBeVisible();
  await expect(page.getByRole("heading", { name: "Smart Email Composer" })).toBeVisible();
  await expect(page.getByText("Loading properties…")).toBeVisible();
  await page.getByLabel("Property", { exact: true }).selectOption(propertyId);
  await page.getByLabel("Language").selectOption("en");
  await page.getByLabel("Search approved topics").fill("arrival details");
  const aliasResult = page.getByRole("option", { name: /Arrival information.*alias/i });
  await expect(aliasResult).toBeVisible();
  await expect(page.getByTestId("email-selected-topics")).toContainText("No topics selected");
  await aliasResult.click();
  await expect(page.getByTestId("email-selected-topics")).toContainText("ARRIVAL_INFO");

  const topicSearch = page.getByLabel("Search approved topics");
  await topicSearch.fill("child policy");
  await expect(page.getByRole("option", { name: /Child policy/i })).toBeVisible();
  await topicSearch.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("email-selected-topics")).toContainText("CHILD_POLICY");
  const childAge = page.getByLabel("Child age");
  await expect(childAge).toBeVisible();
  await childAge.fill("8");
  await page.getByLabel("Guest name").fill("Synthetic UI guest");
  await page.getByRole("button", { name: "Generate preview" }).click();
  await expect(page.getByLabel("Email subject (editable)")).toHaveValue("Hello Synthetic UI guest");
  const body = page.getByLabel("Email body (editable)");
  await expect(body).toHaveValue(/Welcome Synthetic UI guest/);
  await body.fill("Edited in page memory only\nSecond line with tiếng Việt");
  const copyBody = page.getByRole("button", { name: "Copy body to Outlook" });
  await expect(copyBody).toBeEnabled();
  await body.focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Copy subject" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(copyBody).toBeFocused();
  await copyBody.click();
  await expect(page.getByRole("status", { name: "Clipboard status" })).toHaveText("Email body copied as HTML for Outlook.");
  const clipboardBody = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    if (!item) throw new Error("No clipboard item was written.");
    return {
      html: await (await item.getType("text/html")).text(),
      text: await (await item.getType("text/plain")).text(),
    };
  });
  expect(normalizeLineEndings(clipboardBody.text)).toBe("Edited in page memory only\nSecond line with tiếng Việt");
  expect(clipboardBody.html).toContain("<p>Edited in page memory only</p>");
  expect(clipboardBody.html).toContain("Second line with tiếng Việt");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await copyBody.focus();
  await expect(copyBody).toBeFocused();
  await page.evaluate(() => Object.defineProperty(window, "ClipboardItem", { configurable: true, value: undefined }));
  await copyBody.click();
  await expect(page.getByRole("status", { name: "Clipboard status" })).toHaveText("Email body copied as plain text.");
  await expect.poll(async () =>
    normalizeLineEndings(await page.evaluate(() => navigator.clipboard.readText()))
  ).toBe("Edited in page memory only\nSecond line with tiếng Việt");
  await page.getByRole("button", { name: "Copy subject" }).click();
  await expect(page.getByRole("status", { name: "Clipboard status" })).toHaveText("Email subject copied as plain text.");
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("Hello Synthetic UI guest");
  await page.getByLabel("Guest name").fill("Synthetic Updated UI guest");
  await expect(page.getByRole("button", { name: "Copy body to Outlook" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Generate preview" })).toBeEnabled();

  await page.getByRole("button", { name: "Save selection" }).click();
  await page.getByLabel("Favorite name").fill("Arrival set");
  await page.getByRole("button", { name: "Save favorite" }).click();
  const favorite = page.getByTestId("email-favorite");
  await expect(favorite).toContainText("Arrival set");
  await expect(favorite).toContainText("2 topics");
  const storedDraft = await page.evaluate(() => Object.keys(localStorage).map((key) => `${key}:${localStorage.getItem(key)}`).join("\n"));
  expect(storedDraft).not.toContain("Synthetic UI guest");
  expect(storedDraft).not.toContain("Edited in page memory only");

  await page.reload();
  await page.getByLabel("Property", { exact: true }).selectOption(propertyId);
  await page.getByLabel("Language").selectOption("en");
  const reloadedFavorite = page.getByTestId("email-favorite").filter({ hasText: "Arrival set" });
  await expect(reloadedFavorite.getByRole("button", { name: "Use favorite" })).toBeEnabled();
  await reloadedFavorite.getByRole("button", { name: "Use favorite" }).click();
  await expect(page.getByTestId("email-selected-topics")).toContainText("ARRIVAL_INFO");
  await expect(page.getByTestId("email-selected-topics")).toContainText("CHILD_POLICY");
  await expect(page.getByLabel("Email subject (editable)")).toHaveCount(0);
  await expect(page.getByText("Current approved topic revisions were loaded from this favorite.", { exact: true })).toBeVisible();
});

test("T10-03: a response for an outdated Email booking is discarded", async ({ page }) => {
  let releaseResponse!: () => void;
  let markResponseReady!: () => void;
  const responseReady = new Promise<void>((resolve) => { markResponseReady = resolve; });
  const responseGate = new Promise<void>((resolve) => { releaseResponse = resolve; });

  await page.route("**/api/email/generate", async (route) => {
    const response = await route.fetch();
    markResponseReady();
    await responseGate;
    await route.fulfill({ response });
  });
  await logIn(page, "user");
  await page.getByLabel("Property", { exact: true }).selectOption(propertyId);
  await page.getByLabel("Language").selectOption("en");
  await page.getByLabel("Search approved topics").fill("arrival details");
  await page.getByRole("option", { name: /Arrival information.*alias/i }).click();
  await page.getByLabel("Guest name").fill("Synthetic Before Change");
  const response = page.waitForResponse((candidate) => candidate.url().endsWith("/api/email/generate"));
  await page.getByRole("button", { name: "Generate preview" }).click();
  await responseReady;
  await page.getByLabel("Guest name").fill("Synthetic After Change");
  releaseResponse();
  await response;

  await expect(page.getByLabel("Email subject (editable)")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Copy body to Outlook" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Generate preview" })).toBeEnabled();
});

test("workspace home links directly to Email composer and Quick CFM", async ({ page }) => {
  await logIn(page, "user");
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "Prepare a guest response", exact: true })).toBeVisible();
  const emailWorkflow = page.getByRole("link", { name: /Compose an email/ });
  const cfmWorkflow = page.getByRole("link", { name: /Prepare a Quick CFM/ });
  await expect(emailWorkflow).toBeVisible();
  await expect(cfmWorkflow).toBeVisible();
  await emailWorkflow.click();
  await expect(page).toHaveURL("/email");
  await page.goto("/");
  await cfmWorkflow.click();
  await expect(page).toHaveURL("/cfm");
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  await expect(page.getByRole("status", { name: "Administrator access required" })).toContainText("restricted to administrators");
  await expect(page.getByRole("button", { name: "Export settings" })).toHaveCount(0);
});

test("T07-07/T07-08: favorite topics must still be current; empty properties stay unconfigured", async ({ page }) => {
  if (!fixtureWriter) throw new Error("Synthetic TEST-07 database fixture writer is unavailable.");
  await logIn(page, "user");
  await page.getByLabel("Property", { exact: true }).selectOption(propertyId);
  await page.getByLabel("Language").selectOption("en");
  await expect(page.getByTestId("email-scope")).toContainText(propertyCode);
  await expect(page.getByTestId("email-scope")).toContainText("English");
  await page.getByLabel("Search approved topics").fill("arrival details");
  await page.getByRole("option", { name: /Arrival information.*alias/i }).click();
  await page.getByLabel("Guest name").fill("Synthetic UI stale guest");
  await page.getByRole("button", { name: "Save selection" }).click();
  await page.getByLabel("Favorite name").fill("Stale favorite");
  await page.getByRole("button", { name: "Save favorite" }).click();
  const staleFavorite = page.getByTestId("email-favorite").filter({ hasText: "Stale favorite" });
  await expect(staleFavorite).toContainText("Stale favorite");

  await fixtureWriter`ALTER TABLE content_revisions DISABLE TRIGGER USER`;
  try {
    await fixtureWriter`
      UPDATE content_revisions SET effective_to = '2020-01-02'
      WHERE id = ${arrivalRevisionId}::uuid
    `;
  } finally {
    await fixtureWriter`ALTER TABLE content_revisions ENABLE TRIGGER USER`;
  }
  await page.reload();
  await page.getByLabel("Property", { exact: true }).selectOption(propertyId);
  await page.getByLabel("Language").selectOption("en");
  await expect(staleFavorite).toContainText("Needs review");
  await expect(staleFavorite.getByRole("button", { name: "Use favorite" })).toBeDisabled();

  await page.getByLabel("Property", { exact: true }).selectOption(emptyPropertyId);
  await expect(page.getByTestId("email-topic-empty")).toContainText("No approved topics are configured");
  await expect(page.getByRole("button", { name: "Generate preview" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Copy body to Outlook" })).toBeDisabled();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("T07-08: property loading errors are visible and retryable", async ({ page }) => {
  await page.route("**/api/kb/properties", (route) => route.abort());
  await logIn(page, "editor");
  await expect(page.getByRole("alert")).toContainText("Properties could not be loaded");
  await expect(page.getByRole("button", { name: "Retry loading properties" })).toBeVisible();
  await page.unroute("**/api/kb/properties");
  await page.getByRole("button", { name: "Retry loading properties" }).click();
  await expect(page.getByLabel("Property", { exact: true })).toBeVisible();
});

test("T07-01: composer navigation is available to each authenticated role", async ({ page }) => {
  for (const role of ["editor", "admin"] as const) {
    await logIn(page, role);
    await expect(page.getByRole("link", { name: "Email composer", exact: true })).toBeVisible();
    await logOut(page);
  }
});
