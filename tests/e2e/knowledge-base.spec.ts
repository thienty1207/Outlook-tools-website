import { expect, test } from "@playwright/test";
import { SQL } from "bun";
import { createBrowserIdentityFixtures, type BrowserIdentityFixtures } from "./identity-fixtures";

let identities: BrowserIdentityFixtures | undefined;
let fixtureWriter: SQL | undefined;
const propertyCode = `KB-E2E-${crypto.randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`;
const serviceCode = `SVC-E2E-${crypto.randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase()}`;

test.beforeAll(async () => {
  identities = await createBrowserIdentityFixtures(["user", "editor", "admin"]);
  const databaseUrl = Bun.env.BRT_TEST_DATABASE_URL;
  if (!databaseUrl) throw new Error("The isolated TEST-04 browser fixture database is not configured.");
  fixtureWriter = new SQL(databaseUrl);
});

test.afterAll(async () => {
  try {
    if (fixtureWriter) {
      const propertyIds = await fixtureWriter`SELECT id FROM properties WHERE code = ${propertyCode}` as Array<{ id: string }>;
      const ids = propertyIds.map((property) => property.id);
      if (ids.length > 0) {
        const revisions = await fixtureWriter`SELECT id FROM content_revisions WHERE property_id = ANY(${ids}::uuid[])` as Array<{ id: string }>;
        const serviceIds = await fixtureWriter`SELECT id FROM service_codes WHERE property_id = ANY(${ids}::uuid[])` as Array<{ id: string }>;
        const serviceIdsOnly = serviceIds.map((service) => service.id);
        const entityIds = [...ids, ...revisions.map((revision) => revision.id), ...serviceIdsOnly];
        await fixtureWriter`ALTER TABLE content_revisions DISABLE TRIGGER USER`;
        try {
          await fixtureWriter`DELETE FROM aliases WHERE property_id = ANY(${ids}::uuid[])`;
          await fixtureWriter`DELETE FROM content_revision_aliases WHERE content_revision_id = ANY(${revisions.map((revision) => revision.id)}::uuid[])`;
          await fixtureWriter`DELETE FROM service_rate_revisions WHERE service_code_id = ANY(${serviceIdsOnly}::uuid[])`;
          await fixtureWriter`DELETE FROM service_codes WHERE id = ANY(${serviceIdsOnly}::uuid[])`;
          await fixtureWriter`DELETE FROM audit_events WHERE entity_id = ANY(${entityIds}::text[])`;
          await fixtureWriter`DELETE FROM content_revisions WHERE property_id = ANY(${ids}::uuid[])`;
        } finally {
          await fixtureWriter`ALTER TABLE content_revisions ENABLE TRIGGER USER`;
        }
        await fixtureWriter`DELETE FROM knowledge_topics WHERE property_id = ANY(${ids}::uuid[])`;
        await fixtureWriter`DELETE FROM properties WHERE id = ANY(${ids}::uuid[])`;
        const remaining = await fixtureWriter`SELECT count(*)::int AS count FROM properties WHERE id = ANY(${ids}::uuid[])` as Array<{ count: number }>;
        if (remaining[0]?.count !== 0) throw new Error("Synthetic TEST-04 property fixture was not cleaned.");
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
  await page.goto("/knowledge-base");
  await expect(page).toHaveURL(/\/login\?next=/);
  await page.getByLabel("Email address").fill(user.email);
  await page.getByLabel("Password").fill(identities.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/knowledge-base");
}

async function logOut(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL("/login");
}

async function configureSearch(page: import("@playwright/test").Page, query: string) {
  await page.getByLabel("Property", { exact: true }).selectOption({ label: propertyCode });
  await page.getByLabel("Locale").selectOption("en");
  await page.getByLabel("Effective on").fill("2026-06-15");
  await page.getByLabel("Search approved content").fill(query);
}

test("T04-06: empty state, editor draft, admin approval/retirement and user visibility", async ({ page }) => {
  await logIn(page, "user");
  await expect(page.getByRole("heading", { name: "Knowledge Base" })).toBeVisible();
  await expect(page.getByRole("status")).toContainText("No properties have been configured");
  await expect(page.getByRole("link", { name: "User management" })).toHaveCount(0);
  await logOut(page);

  await logIn(page, "admin");
  await expect(page.getByRole("heading", { name: "Property setup" })).toBeVisible();
  await page.getByLabel("Property code").fill(propertyCode);
  await page.getByLabel("Property name").fill("Synthetic TEST-04 property");
  await page.getByRole("button", { name: "Add property" }).click();
  await expect(page.getByTestId("kb-feedback")).toContainText("Property added");
  if (!fixtureWriter) throw new Error("TEST-04 fixture writer is unavailable.");
  const propertyRows = await fixtureWriter`SELECT id FROM properties WHERE code = ${propertyCode}` as Array<{ id: string }>;
  const propertyId = propertyRows[0]?.id;
  if (!propertyId) throw new Error("The synthetic TEST-04 property fixture was not created.");
  await fixtureWriter`
    INSERT INTO service_codes (id, property_id, code, label_vi, label_en)
    VALUES (${crypto.randomUUID()}::uuid, ${propertyId}::uuid, ${serviceCode}, 'Synthetic service code', 'Synthetic service code')
  `;
  await logOut(page);

  await logIn(page, "editor");
  await expect(page.getByRole("heading", { name: "Knowledge Base" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "New content revision" })).toBeVisible();
  await page.getByLabel("Property", { exact: true }).selectOption({ label: propertyCode });
  await page.getByLabel("History locale").selectOption("en");
  await expect(page.getByRole("heading", { name: "Service-code aliases" })).toBeVisible();
  await page.getByLabel(`English aliases for ${serviceCode}`).fill("airport transfer\nsynthetic shuttle");
  await page.getByRole("button", { name: "Save aliases" }).click();
  await expect(page.getByTestId("kb-feedback")).toContainText("Service code aliases updated");
  await page.getByLabel("Topic key").fill("test_guest_policy");
  await page.getByLabel("Revision locale").selectOption("en");
  await page.getByLabel("Content label").fill("Synthetic guest policy");
  await page.getByLabel("Content type").selectOption("POLICY");
  await page.getByLabel("Content body").fill("Synthetic content is visible only after approval.");
  await page.getByLabel("Effective from").fill("2026-01-01");
  await page.getByLabel("Policy conditions (JSON)").fill('{"guestCount":{"max":4}}');
  await page.getByLabel("English aliases", { exact: true }).fill("test knowledge\nsynthetic policy");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByTestId("kb-feedback")).toContainText("Draft saved");
  await expect(page.getByText("Synthetic guest policy").first()).toBeVisible();
  await logOut(page);

  await logIn(page, "user");
  await configureSearch(page, "test knowledge");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByRole("status")).toContainText("No approved content matched");
  await logOut(page);

  await logIn(page, "admin");
  await page.getByLabel("Property", { exact: true }).selectOption({ label: propertyCode });
  await page.getByLabel("History locale").selectOption("en");
  await expect(page.getByText("Synthetic guest policy").first()).toBeVisible();
  await page.getByLabel("Reason for approval").fill("Synthetic TEST-04 approval");
  await page.getByRole("button", { name: "Approve revision" }).click();
  await expect(page.getByTestId("kb-feedback")).toContainText("Revision approved");
  await logOut(page);

  await logIn(page, "user");
  await configureSearch(page, "test knowledge");
  await page.getByRole("button", { name: "Search" }).click();
  const result = page.getByRole("button", { name: /Synthetic guest policy/ });
  await expect(result).toBeVisible();
  await expect(page.getByText("Synthetic content is visible only after approval.")).toHaveCount(0);
  await result.click();
  await expect(page.getByText("Synthetic content is visible only after approval.")).toBeVisible();
  await logOut(page);

  await logIn(page, "admin");
  await page.getByLabel("Property", { exact: true }).selectOption({ label: propertyCode });
  await page.getByLabel("History locale").selectOption("en");
  await page.getByLabel("Reason for retirement").fill("Synthetic TEST-04 retirement");
  await page.getByRole("button", { name: "Retire revision" }).click();
  await expect(page.getByTestId("kb-feedback")).toContainText("Revision retired");
  await logOut(page);

  await logIn(page, "user");
  await configureSearch(page, "test knowledge");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByRole("status")).toContainText("No approved content matched");
});

test("T04-06: Knowledge Base navigation is keyboard accessible and fits a narrow viewport", async ({ page }) => {
  await logIn(page, "editor");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const manageMenu = page.locator(".manage-nav > summary");
  await manageMenu.focus();
  await page.keyboard.press("Enter");
  const knowledgeBaseLink = page.getByRole("link", { name: /^Knowledge Base/ });
  await knowledgeBaseLink.focus();
  await expect(knowledgeBaseLink).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Knowledge Base" })).toBeVisible();

  const horizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(horizontalOverflow).toBeLessThanOrEqual(0);
});
