import { expect, test } from "@playwright/test";
import { createBrowserIdentityFixtures, type BrowserIdentityFixtures } from "./identity-fixtures";

let fixtures: BrowserIdentityFixtures | undefined;

test.beforeAll(async () => {
  fixtures = await createBrowserIdentityFixtures(["user", "admin"]);
});

test.afterAll(async () => {
  await fixtures?.cleanup();
});

async function logIn(page: import("@playwright/test").Page, user: { email: string }) {
  await page.getByLabel("Email address").fill(user.email);
  await page.getByLabel("Password").fill(fixtures!.password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("user login, protected-route guard, role navigation and logout", async ({ page }) => {
  const user = fixtures?.users.find((candidate) => candidate.role === "user");
  if (!user) throw new Error("The synthetic browser user was not provisioned.");
  await page.route("**/api/me", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 150));
    await route.continue();
  });
  await page.goto("/admin/users");
  await expect(page.getByRole("status", { name: "Checking your account" })).toBeVisible();
  await expect(page).toHaveURL(/\/login\?next=/);
  await page.getByLabel("Email address").fill(user.email);
  await page.getByLabel("Password").fill("synthetic-wrong-ui-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toContainText("Email or password is incorrect");
  await expect(page).toHaveURL(/\/login\?next=/);
  await logIn(page, user);
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: "Prepare a guest response", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /Compose an email/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Prepare a Quick CFM/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "User management" })).toHaveCount(0);
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL("/login");
  await expect(page.getByRole("heading", { name: "Sign in to BRT" })).toBeVisible();
});

test("admin UI reads real users and creates accounts through the protected API", async ({ page }) => {
  const admin = fixtures?.users.find((candidate) => candidate.role === "admin");
  if (!admin) throw new Error("The synthetic browser admin was not provisioned.");
  await page.goto("/admin/users");
  await expect(page).toHaveURL(/\/login\?next=/);
  await logIn(page, admin);
  await expect(page).toHaveURL("/admin/users");
  await expect(page.getByRole("heading", { name: "User management" })).toBeVisible();
  await expect(page.getByText(admin.email)).toBeVisible();

  const suffix = crypto.randomUUID().slice(0, 8);
  const newEmail = `${fixtures!.prefix}-created-${suffix}@example.invalid`;
  await page.getByLabel("Display name").fill("Synthetic UI-created user");
  await page.getByLabel("New user email").fill(newEmail);
  await page.getByLabel("Temporary password").fill("synthetic-ui-created-password");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText(newEmail)).toBeVisible();
  await expect(page.getByRole("status")).toContainText("Account created");

  await page.route("**/api/admin/users", (route) => route.abort());
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByRole("alert")).toContainText("User accounts could not be loaded");
});

test("login next parameter cannot redirect outside the application origin", async ({ page }) => {
  const user = fixtures?.users.find((candidate) => candidate.role === "user");
  if (!user) throw new Error("The synthetic browser user was not provisioned.");

  await page.goto("/login?next=%2F%5C%5Cevil.example%2Fcapture");
  await logIn(page, user);

  await expect(page).toHaveURL("/");
  await expect(page).not.toHaveURL(/evil\.example/);
});
