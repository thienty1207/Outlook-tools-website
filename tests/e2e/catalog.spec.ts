import { expect, test } from "@playwright/test";
import { SQL } from "bun";
import { createBrowserIdentityFixtures, type BrowserIdentityFixtures } from "./identity-fixtures";

let identities: BrowserIdentityFixtures | undefined;
let fixtureWriter: SQL | undefined;
const propertyId = crypto.randomUUID();
const propertyCode = `CAT-E2E-${crypto.randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase()}`;
const roomCode = `ROOM-${crypto.randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase()}`;
const serviceCode = `SVC-${crypto.randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase()}`;

test.beforeAll(async () => {
  identities = await createBrowserIdentityFixtures(["user", "editor", "admin"]);
  const databaseUrl = Bun.env.BRT_TEST_DATABASE_URL;
  if (!databaseUrl) throw new Error("The isolated TEST-05 browser fixture database is not configured.");
  fixtureWriter = new SQL(databaseUrl);
});

test.afterAll(async () => {
  try {
    if (fixtureWriter) {
      const propertyRows = await fixtureWriter`SELECT id FROM properties WHERE id = ${propertyId}::uuid` as Array<{ id: string }>;
      if (propertyRows.length > 0) {
        const roomRows = await fixtureWriter`SELECT id FROM room_types WHERE property_id = ${propertyId}::uuid` as Array<{ id: string }>;
        const serviceRows = await fixtureWriter`SELECT id FROM service_codes WHERE property_id = ${propertyId}::uuid` as Array<{ id: string }>;
        const serviceIds = serviceRows.map((row) => row.id);
        const rateRows = serviceIds.length
          ? await fixtureWriter`SELECT id FROM service_rate_revisions WHERE service_code_id = ANY(${serviceIds}::uuid[])` as Array<{ id: string }>
          : [];
        const entityIds = [...roomRows, ...serviceRows, ...rateRows].map((row) => row.id);
        await fixtureWriter`ALTER TABLE service_rate_revisions DISABLE TRIGGER USER`;
        try {
          await fixtureWriter`DELETE FROM aliases WHERE property_id = ${propertyId}::uuid`;
          if (serviceIds.length > 0) {
            await fixtureWriter`DELETE FROM service_rate_revisions WHERE service_code_id = ANY(${serviceIds}::uuid[])`;
          }
          if (entityIds.length > 0) {
            await fixtureWriter`DELETE FROM audit_events WHERE entity_id = ANY(${entityIds}::text[])`;
          }
          await fixtureWriter`DELETE FROM room_types WHERE property_id = ${propertyId}::uuid`;
          await fixtureWriter`DELETE FROM service_codes WHERE property_id = ${propertyId}::uuid`;
          await fixtureWriter`DELETE FROM properties WHERE id = ${propertyId}::uuid`;
        } finally {
          await fixtureWriter`ALTER TABLE service_rate_revisions ENABLE TRIGGER USER`;
        }
        const remaining = await fixtureWriter`SELECT count(*)::int AS count FROM properties WHERE id = ${propertyId}::uuid` as Array<{ count: number }>;
        if (remaining[0]?.count !== 0) throw new Error("Synthetic TEST-05 catalog fixtures were not cleaned.");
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
  await page.goto("/catalog");
  await expect(page).toHaveURL(/\/login\?next=/);
  await page.getByLabel("Email address").fill(user.email);
  await page.getByLabel("Password").fill(identities.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/catalog");
}

async function logOut(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL("/login");
}

test("T05-06/T05-07: catalog workflow, deactivation and complete rate history", async ({ page }) => {
  await logIn(page, "user");
  await expect(page.getByRole("heading", { name: "Catalog", exact: true })).toBeVisible();
  await expect(page.getByTestId("catalog-unconfigured")).toContainText("No properties have been configured");
  await expect(page.getByRole("link", { name: "User management" })).toHaveCount(0);

  if (!fixtureWriter) throw new Error("TEST-05 fixture writer is unavailable.");
  await fixtureWriter`
    INSERT INTO properties (id, code, name, active)
    VALUES (${propertyId}::uuid, ${propertyCode}, 'Synthetic TEST-05 property', true)
  `;
  await logOut(page);

  await logIn(page, "admin");
  await expect(page.getByRole("link", { name: /^Catalog\b/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "User management" })).toBeVisible();
  await page.getByLabel("Property", { exact: true }).selectOption({ label: propertyCode });
  await expect(page.getByTestId("catalog-room-empty")).toContainText("No room types have been configured");
  await expect(page.getByTestId("catalog-admin-service-empty")).toContainText("No services have been configured");

  await page.getByLabel("Room code").fill(roomCode.toLowerCase());
  await page.getByLabel("Vietnamese room label").fill("Synthetic phòng thử nghiệm");
  await page.getByLabel("English room label").fill("Synthetic test room");
  await page.getByRole("button", { name: "Add room type" }).click();
  await expect(page.getByTestId("catalog-feedback")).toContainText("Room type added");
  await expect(page.getByTestId("catalog-admin-room-row").getByText(roomCode, { exact: true })).toBeVisible();

  await page.getByLabel("Service code").fill(serviceCode.toLowerCase());
  await page.getByLabel("Vietnamese service label").fill("Synthetic dịch vụ thử nghiệm");
  await page.getByLabel("English service label").fill("Synthetic test service");
  await page.getByRole("button", { name: "Add service" }).click();
  await expect(page.getByTestId("catalog-feedback")).toContainText("Service added");
  const serviceRow = page.getByTestId("catalog-service-row").filter({ hasText: serviceCode });
  await expect(serviceRow).toBeVisible();

  await logOut(page);
  await logIn(page, "editor");
  await page.getByLabel("Property", { exact: true }).selectOption({ label: propertyCode });
  await expect(page.getByRole("heading", { name: "Service-rate revisions" })).toBeVisible();
  await page.getByLabel("Service for rate").selectOption({ label: `${serviceCode} — Synthetic dịch vụ thử nghiệm` });
  await page.getByLabel("Rate amount in VND").fill("120000");
  await page.getByLabel("Rate unit").selectOption("PER_STAY");
  await page.getByLabel("Rate effective from").fill("2030-01-01");
  await page.getByRole("button", { name: "Save rate draft" }).click();
  await expect(page.getByTestId("catalog-feedback")).toContainText("Rate draft saved");
  await expect(page.getByTestId("catalog-rate-row")).toContainText("DRAFT");
  await expect(page.getByRole("link", { name: "User management" })).toHaveCount(0);
  await logOut(page);

  await logIn(page, "user");
  await page.getByLabel("Property", { exact: true }).selectOption({ label: propertyCode });
  await page.getByLabel("Locale").selectOption("en");
  await page.getByLabel("Rate date").fill("2030-02-01");
  await page.getByRole("button", { name: "Check approved rates" }).click();
  const publicService = page.getByTestId("catalog-public-service").filter({ hasText: serviceCode });
  await expect(publicService).toContainText("Synthetic test service");
  await expect(publicService).toContainText("No approved rate is available for this date");
  await expect(publicService).not.toContainText("120000");
  await page.getByRole("button", { name: "Show stay window" }).click();
  await page.getByLabel("Stay from").fill("2030-01-31");
  await page.getByLabel("Stay to (exclusive)").fill("2030-02-02");
  await page.getByRole("button", { name: "Check approved rates" }).click();
  await expect(publicService).toContainText("No approved rate is available for this stay window");
  await logOut(page);

  await logIn(page, "admin");
  await page.getByLabel("Property", { exact: true }).selectOption({ label: propertyCode });
  const draftRow = page.getByTestId("catalog-rate-row").filter({ hasText: serviceCode });
  await expect(draftRow).toContainText("DRAFT");
  await draftRow.getByLabel("Reason for rate approval").fill("Synthetic TEST-05 approval");
  await draftRow.getByRole("button", { name: "Approve rate" }).click();
  await expect(page.getByTestId("catalog-feedback")).toContainText("Rate approved");
  await expect(draftRow).toContainText("APPROVED");

  const serviceRecords = await fixtureWriter`
    SELECT id FROM service_codes
    WHERE property_id = ${propertyId}::uuid AND code = ${serviceCode}
  ` as Array<{ id: string }>;
  const serviceRecordId = serviceRecords[0]?.id;
  if (!serviceRecordId) throw new Error("The synthetic TEST-05 service fixture was not found.");
  await fixtureWriter`
    INSERT INTO service_rate_revisions
      (id, service_code_id, amount_vnd, unit, effective_from, status, revision)
    SELECT gen_random_uuid(), ${serviceRecordId}::uuid, 120000 + revision,
      'PER_STAY', '2030-01-01', 'DRAFT', revision
    FROM generate_series(2, 101) AS revision
  `;
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByRole("button", { name: "Load older revisions" })).toBeVisible();
  await page.getByRole("button", { name: "Load older revisions" }).click();
  await expect(page.getByText("Revision 1 · 120000 VND · PER_STAY", { exact: true })).toBeVisible();

  await logOut(page);
  await logIn(page, "user");
  await page.getByLabel("Property", { exact: true }).selectOption({ label: propertyCode });
  await page.getByLabel("Locale").selectOption("en");
  await page.getByLabel("Rate date").fill("2030-02-01");
  await page.getByRole("button", { name: "Check approved rates" }).click();
  const approvedService = page.getByTestId("catalog-public-service").filter({ hasText: serviceCode });
  await expect(approvedService).toContainText("Synthetic test service");
  await expect(approvedService).toContainText("120000");
  await expect(approvedService).toContainText("PER_STAY");
  await expect(approvedService).not.toContainText(/total|subtotal/i);
  await page.getByLabel("Locale").selectOption("vi");
  await page.getByRole("button", { name: "Check approved rates" }).click();
  await expect(page.getByText("Synthetic phòng thử nghiệm")).toBeVisible();

  await logOut(page);
  await logIn(page, "editor");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const manageMenu = page.locator(".manage-nav > summary");
  await manageMenu.focus();
  await page.keyboard.press("Enter");
  const catalogLink = page.getByRole("link", { name: /^Catalog\b/ });
  await expect(catalogLink).toBeVisible();
  await catalogLink.focus();
  await expect(catalogLink).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Catalog", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  await logOut(page);
  await logIn(page, "admin");
  await page.getByLabel("Property", { exact: true }).selectOption({ label: propertyCode });
  const roomRow = page.getByTestId("catalog-admin-room-row").filter({ hasText: roomCode });
  await roomRow.getByRole("button", { name: "Deactivate room" }).click();
  await expect(page.getByTestId("catalog-feedback")).toContainText("Room type deactivated");
  await expect(roomRow).toContainText("Inactive");
  await expect(page.getByTestId("catalog-public-room").filter({ hasText: roomCode })).toHaveCount(0);
});
