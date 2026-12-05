import { expect, test } from "@playwright/test";
import { SQL } from "bun";
import { readFile } from "node:fs/promises";
import { createBrowserIdentityFixtures, type BrowserIdentityFixtures } from "./identity-fixtures";

let identities: BrowserIdentityFixtures | undefined;
let fixtureWriter: SQL | undefined;
const propertyId = crypto.randomUUID();
const propertyCode = `PREFERENCE-E2E-${crypto.randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase()}`;

test.beforeAll(async () => {
  identities = await createBrowserIdentityFixtures(["user", "editor", "admin"]);
  const databaseUrl = Bun.env.BRT_TEST_DATABASE_URL;
  if (!databaseUrl) throw new Error("The isolated TEST-11 browser fixture database is not configured.");
  fixtureWriter = new SQL(databaseUrl);
});

test.afterAll(async () => {
  try {
    if (fixtureWriter) await fixtureWriter`DELETE FROM properties WHERE id = ${propertyId}::uuid`;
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
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/login\?next=/);
  await page.getByLabel("Email address").fill(user.email);
  await page.getByLabel("Password").fill(identities.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/settings");
}

async function logOut(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL("/login");
}

test("T11 Settings: preferences are non-PII and admin transfer UI validates, exports, and audits", async ({ page }) => {
  await logIn(page, "user");
  await expect(page.getByText("No approved property is configured yet.")).toBeVisible();
  await expect(page.getByLabel("Preferred property")).toBeDisabled();
  await logOut(page);

  if (!fixtureWriter) throw new Error("The isolated TEST-11 fixture writer was not initialized.");
  await fixtureWriter`
    INSERT INTO properties (id, code, name)
    VALUES (${propertyId}::uuid, ${propertyCode}, 'Synthetic TEST-11 preference property')
  `;
  const editor = identities?.users.find((candidate) => candidate.role === "editor");
  if (!editor) throw new Error("Synthetic TEST-11 editor was not initialized.");
  await logIn(page, "editor");
  await page.getByLabel("Preferred property").selectOption(propertyId);
  await page.getByLabel("Preferred language").selectOption("en");
  await page.getByRole("button", { name: "Save preferences" }).click();
  await expect(page.getByText("Workspace preferences saved on this device.")).toBeVisible();
  await expect(page.getByRole("status", { name: "Administrator access required" })).toContainText("restricted to administrators");
  await expect(page.getByRole("button", { name: "Export settings" })).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel("Preferred property")).toHaveValue(propertyId);
  await expect(page.getByLabel("Preferred language")).toHaveValue("en");
  const saved = await page.evaluate((key) => localStorage.getItem(key), `brt.workspace-preferences.v1.${editor.id}`);
  expect(JSON.parse(saved ?? "null")).toEqual({ version: 1, propertyId, locale: "en" });
  expect(saved).not.toContain(editor.email);
  await page.goto("/knowledge-base");
  await expect(page.getByLabel("Property", { exact: true })).toHaveValue(propertyId);
  await expect(page.getByLabel("Locale", { exact: true })).toHaveValue("en");

  await logOut(page);
  await logIn(page, "admin");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export settings" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("brt-settings-v1.json");
  const downloadPath = await download.path();
  if (!downloadPath) throw new Error("Settings export download did not produce a file.");
  const exported = JSON.parse(await readFile(downloadPath, "utf8")) as { schemaVersion: number; properties: Array<{ code: string }> };
  expect(exported.schemaVersion).toBe(1);
  expect(exported.properties.some((property) => property.code === propertyCode)).toBe(true);
  await expect(page.getByRole("table", { name: "Administrator audit" })).toContainText("SETTINGS_EXPORT");

  const emptyPayload = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    properties: [],
    globalTemplates: [],
  };
  await page.getByLabel("Versioned BRT settings JSON").setInputFiles({
    name: "isolated-empty-settings.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(emptyPayload)),
  });
  await page.getByRole("button", { name: "Validate import" }).click();
  await expect(page.getByRole("status", { name: "Import preview" })).toContainText("Dry run passed");
  await expect(page.getByText("No database records were changed.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Apply as drafts" })).toBeDisabled();
  await page.getByLabel("I reviewed these counts and explicitly confirm this import.").check();
  await expect(page.getByRole("button", { name: "Apply as drafts" })).toBeEnabled();
});
