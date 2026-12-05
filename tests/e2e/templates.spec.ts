import { expect, test } from "@playwright/test";
import { SQL } from "bun";
import { createBrowserIdentityFixtures, type BrowserIdentityFixtures } from "./identity-fixtures";

let identities: BrowserIdentityFixtures | undefined;
let fixtureWriter: SQL | undefined;
const propertyId = crypto.randomUUID();
const propertyCode = `TPL-E2E-${crypto.randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase()}`;

test.beforeAll(async () => {
  identities = await createBrowserIdentityFixtures(["user", "editor", "admin"]);
  const databaseUrl = Bun.env.BRT_TEST_DATABASE_URL;
  if (!databaseUrl) throw new Error("The isolated TEST-06 browser fixture database is not configured.");
  fixtureWriter = new SQL(databaseUrl);
  await fixtureWriter`
    INSERT INTO properties (id, code, name)
    VALUES (${propertyId}::uuid, ${propertyCode}, 'Synthetic TEST-06 UI property')
  `;
});

test.afterAll(async () => {
  try {
    if (fixtureWriter) {
      await fixtureWriter`ALTER TABLE templates DISABLE TRIGGER USER`;
      await fixtureWriter`ALTER TABLE payment_profiles DISABLE TRIGGER USER`;
      try {
        const templateIds = await fixtureWriter`SELECT id FROM templates WHERE property_id = ${propertyId}::uuid` as Array<{ id: string }>;
        const paymentIds = await fixtureWriter`SELECT id FROM payment_profiles WHERE property_id = ${propertyId}::uuid` as Array<{ id: string }>;
        const entityIds = [...templateIds, ...paymentIds].map((row) => row.id);
        if (entityIds.length > 0) await fixtureWriter`DELETE FROM audit_events WHERE entity_id = ANY(${entityIds}::text[])`;
        await fixtureWriter`DELETE FROM templates WHERE property_id = ${propertyId}::uuid`;
        await fixtureWriter`DELETE FROM payment_profiles WHERE property_id = ${propertyId}::uuid`;
        if (identities?.users.length) {
          const ownerIds = identities.users.map((user) => user.id);
          await fixtureWriter`DELETE FROM signatures WHERE user_id = ANY(${ownerIds}::text[])`;
        }
        await fixtureWriter`DELETE FROM properties WHERE id = ${propertyId}::uuid`;
        const remaining = await fixtureWriter`SELECT count(*)::int AS count FROM properties WHERE id = ${propertyId}::uuid` as Array<{ count: number }>;
        if (remaining[0]?.count !== 0) throw new Error("Synthetic TEST-06 browser fixtures were not cleaned.");
      } finally {
        await fixtureWriter`ALTER TABLE templates ENABLE TRIGGER USER`;
        await fixtureWriter`ALTER TABLE payment_profiles ENABLE TRIGGER USER`;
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
  await page.goto("/templates");
  await expect(page).toHaveURL(/\/login\?next=/);
  await page.getByLabel("Email address").fill(user.email);
  await page.getByLabel("Password").fill(identities.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/templates");
}

async function logOut(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL("/login");
}

test("T06-01/T06-02/T06-03/T06-04/T06-06: protected Templates UI, admin setup, safe render and owner signature", async ({ page }) => {
  await logIn(page, "user");
  await expect(page.getByRole("heading", { name: "Templates", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /Templates/ })).toHaveCount(0);
  await expect(page.getByTestId("template-unconfigured")).toContainText("No approved template is configured");
  await expect(page.getByRole("heading", { name: "Template revisions" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "User management" })).toHaveCount(0);

  await page.locator(".signature-panel").getByLabel("Display name").fill("Synthetic user signature");
  await page.locator(".signature-panel #signature-title").fill("Synthetic test role");
  await page.locator(".signature-panel #signature-body").fill("Synthetic TEST-06 only");
  await page.getByRole("button", { name: "Save my signature" }).click();
  await expect(page.getByText("Your signature was saved.")).toBeVisible();
  await logOut(page);

  await logIn(page, "admin");
  await expect(page.getByRole("link", { name: "User management" })).toBeVisible();
  await page.getByLabel("Property", { exact: true }).selectOption({ value: propertyId });
  await expect(page.getByRole("heading", { name: "Template revisions", exact: true })).toBeVisible();
  await expect(page.getByText("No template revisions")).toBeVisible();
  await expect(page.getByText("No payment profiles")).toBeVisible();

  await page.locator(".payment-admin-panel").getByLabel("Owner-approved details (JSON fields)").fill(
    '{"accountNumber":null,"nested":{"description":"synthetic"}}',
  );
  await page.locator(".payment-admin-panel").getByLabel("Effective from").fill("2030-01-01");
  await page.locator(".payment-admin-panel").getByLabel("Reason for this payment-profile change").fill("Synthetic invalid-details browser check");
  await page.locator(".payment-admin-panel").getByRole("button", { name: "Create draft", exact: true }).click();
  await expect(page.getByText("Enter valid JSON containing only the owner-approved payment fields.", { exact: true })).toBeVisible();
  await expect(page.getByText("No payment profiles")).toBeVisible();

  await page.getByLabel("Language").selectOption("en");
  await page.getByLabel("Subject template").fill("Synthetic approved correspondence for {{ guestName }}");
  await page.getByLabel("Body template").fill("<table><tbody><tr><td>{{ guestName }}</td><td>{{ totalAmountManual }}</td><td>{{ confirmationNo }}</td></tr></tbody></table><script>top.document.body.dataset.injected='yes'</script>");
  await page.getByLabel("Required field names").fill("guestName, totalAmountManual");
  await page.locator(".template-admin-panel").getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByText("Template draft saved.")).toBeVisible();
  await expect(page.getByText("Revision 1 · DRAFT")).toBeVisible();
  await page.getByLabel("Approval or retirement reason").fill("Synthetic isolated TEST-06 approval");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByText("Template revision approved.")).toBeVisible();
  await expect(page.getByText("Revision 1 · APPROVED")).toBeVisible();

  await page.getByLabel("Guest name").fill("Synthetic browser guest");
  await page.getByLabel("Total amount (manual entry)").fill("123000");
  await page.getByRole("button", { name: "Render preview" }).click();
  const preview = page.frameLocator('iframe[title="Sanitized template preview"]');
  await expect(preview.locator("body")).toContainText("Synthetic browser guest");
  await expect(preview.locator("body")).toContainText("123,000");
  await expect(page.getByRole("status").filter({ hasText: "Optional placeholders left blank: confirmationNo" })).toBeVisible();
  await expect(preview.locator("script")).toHaveCount(0);
  await expect(page.locator('iframe[title="Sanitized template preview"]')).toHaveAttribute("sandbox", "");
  await expect(page.getByText("Approved revision 1")).toBeVisible();

  await page.setViewportSize({ width: 375, height: 812 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);
  await logOut(page);

  await logIn(page, "user");
  await page.goto("/admin/users");
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: "Prepare a guest response", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /Compose an email/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Prepare a Quick CFM/ })).toBeVisible();
  await logOut(page);
});
