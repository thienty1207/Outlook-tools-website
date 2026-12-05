import { expect, test, type Page } from "@playwright/test";
import { createBrowserIdentityFixtures, type BrowserIdentityFixtures } from "./identity-fixtures";

let identityFixtures: BrowserIdentityFixtures | undefined;

test.beforeAll(async () => {
  identityFixtures = await createBrowserIdentityFixtures(["user"]);
});

test.afterAll(async () => {
  await identityFixtures?.cleanup();
});

function waitForSystemThemeChange(page: Page, expectedDark: boolean) {
  return page.evaluate(
    (expected) =>
      new Promise<void>((resolve) => {
        const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
        const onChange = (event: MediaQueryListEvent) => {
          if (event.matches === expected) {
            systemTheme.removeEventListener("change", onChange);
            resolve();
          }
        };
        systemTheme.addEventListener("change", onChange);
      }),
    expectedDark
  );
}

test("protects workspace routes and keeps the sign-in page keyboard accessible", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/cfm");
  await expect(page).toHaveURL(/\/login\?next=/);
  await expect(page).toHaveTitle("Sign in · BRT");
  await expect(page.locator(".app-shell")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("heading", { name: "Sign in to BRT" })).toBeVisible();

  const brand = page.getByRole("link", { name: "BRT home" });
  const emailField = page.getByLabel("Email address");
  const passwordField = page.getByLabel("Password");
  const signInButton = page.getByRole("button", { name: "Sign in" });
  const themeToggle = page.getByRole("button", { name: "Switch to light mode" });

  await page.keyboard.press("Tab");
  await expect(brand).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(emailField).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(passwordField).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(signInButton).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(themeToggle).toBeFocused();
  await page.keyboard.press("Enter");

  await expect(page.getByRole("button", { name: "Switch to dark mode" })).toBeVisible();
  await expect(page.locator(".app-shell")).toHaveAttribute("data-theme", "light");
  expect(await page.evaluate(() => localStorage.getItem("brt.theme"))).toBe("light");

  await page.evaluate(() => localStorage.removeItem("brt.theme"));
  const lightSchemeChanged = waitForSystemThemeChange(page, false);
  await page.emulateMedia({ colorScheme: "light" });
  await lightSchemeChanged;
  await expect(page.locator(".app-shell")).toHaveAttribute("data-theme", "light");
  const darkSchemeChanged = waitForSystemThemeChange(page, true);
  await page.emulateMedia({ colorScheme: "dark" });
  await darkSchemeChanged;
  await expect(page.locator(".app-shell")).toHaveAttribute("data-theme", "dark");
  expect(pageErrors).toEqual([]);
});

test("keeps the client workflow cards side by side on desktop and stacked on narrow screens", async ({ page }) => {
  const user = identityFixtures?.users.find((candidate) => candidate.role === "user");
  if (!user || !identityFixtures) throw new Error("Synthetic workspace test account was not provisioned.");
  await page.goto("/");
  await expect(page).toHaveURL(/\/login\?next=/);
  await page.getByLabel("Email address").fill(user.email);
  await page.getByLabel("Password").fill(identityFixtures.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/");
  const workflow = page.getByRole("region", { name: "Start a correspondence workflow" });
  const cards = workflow.getByRole("link");
  await expect(cards).toHaveCount(2);

  const desktopEmail = await cards.nth(0).boundingBox();
  const desktopCfm = await cards.nth(1).boundingBox();
  expect(desktopEmail).not.toBeNull();
  expect(desktopCfm).not.toBeNull();
  if (!desktopEmail || !desktopCfm) return;
  expect(desktopCfm.x).toBeGreaterThan(desktopEmail.x);

  await page.setViewportSize({ width: 390, height: 844 });
  const mobileEmail = await cards.nth(0).boundingBox();
  const mobileCfm = await cards.nth(1).boundingBox();
  expect(mobileEmail).not.toBeNull();
  expect(mobileCfm).not.toBeNull();
  if (!mobileEmail || !mobileCfm) return;
  expect(mobileCfm.y).toBeGreaterThan(mobileEmail.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("follows the operating system theme when the saved preference is invalid", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.addInitScript(() => localStorage.setItem("brt.theme", "system"));
  await page.goto("/");
  await expect(page.locator(".app-shell")).toHaveAttribute("data-theme", "light");

  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator(".app-shell")).toHaveAttribute("data-theme", "dark");
});

test("serves JSON API 404 and does not turn missing assets into the SPA", async ({ request }) => {
  const apiResponse = await request.get("/api/unknown", { headers: { accept: "text/html" } });
  expect(apiResponse.status()).toBe(404);
  expect(apiResponse.headers()["content-type"]).toContain("application/json");
  expect(apiResponse.headers()["cache-control"]).toBe("no-store");
  const apiError = await apiResponse.json();
  expect(apiError.requestId).toMatch(/^[0-9a-f-]{36}$/);
  expect(apiResponse.headers()["x-request-id"]).toBe(apiError.requestId);

  const missingAsset = await request.get("/assets/missing.js", {
    headers: { accept: "text/html" }
  });
  expect(missingAsset.status()).toBe(404);
  expect(await missingAsset.text()).not.toContain("BRT · Workspace");
});
