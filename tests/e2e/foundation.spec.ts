import { expect, test, type Page } from "@playwright/test";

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

test("renders the workspace and toggles theme from the keyboard", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/cfm");
  await expect(page).toHaveTitle("BRT · Workspace");
  await expect(page.locator(".app-shell")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Email and CFM workspace");
  await expect(page.getByRole("group", { name: "Draft and preview workspace" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Draft details" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Email preview" })).toBeVisible();

  const brand = page.getByRole("link", { name: "BRT workspace home" });
  const workspaceLink = page.getByRole("link", { name: "Workspace", exact: true });
  const themeToggle = page.getByRole("button", { name: "Switch to light mode" });

  await page.keyboard.press("Tab");
  await expect(brand).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(workspaceLink).toBeFocused();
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

test("keeps the split pane side by side on desktop and stacked on narrow screens", async ({ page }) => {
  await page.goto("/");
  const draft = page.getByRole("region", { name: "Draft details" });
  const preview = page.getByRole("region", { name: "Email preview" });

  const desktopDraft = await draft.boundingBox();
  const desktopPreview = await preview.boundingBox();
  expect(desktopDraft).not.toBeNull();
  expect(desktopPreview).not.toBeNull();
  if (!desktopDraft || !desktopPreview) return;
  expect(desktopPreview.x).toBeGreaterThan(desktopDraft.x);

  await page.setViewportSize({ width: 390, height: 844 });
  const mobileDraft = await draft.boundingBox();
  const mobilePreview = await preview.boundingBox();
  expect(mobileDraft).not.toBeNull();
  expect(mobilePreview).not.toBeNull();
  if (!mobileDraft || !mobilePreview) return;
  expect(mobilePreview.y).toBeGreaterThan(mobileDraft.y);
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
