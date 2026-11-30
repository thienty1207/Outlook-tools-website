import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { createAuthMiddleware, type AuthRole } from "../src/auth-middleware";

function testApp(role: AuthRole | undefined, options: { fail?: boolean } = {}) {
  const auth = createAuthMiddleware(async () => {
    if (options.fail) throw new Error("synthetic auth backend failure");
    return role ? { userId: `${role}-fixture`, displayName: "Synthetic test account", role } : null;
  });
  const app = new Hono();
  app.use("*", auth.requireAuth);
  app.get("/role", auth.requireRole("admin"), (context) => context.json({ allowed: true }));
  app.get(
    "/owner/:id",
    auth.requireOwner(async (context) => context.req.param("id") === "owned" ? "editor-fixture" : null),
    (context) => context.json({ allowed: true }),
  );
  return app;
}

describe("SPEC-03 shared authentication, RBAC and ownership middleware", () => {
  test("rejects anonymous requests and fails closed when the session service is unavailable", async () => {
    const anonymous = await testApp(undefined).request("/role");
    expect(anonymous.status).toBe(401);
    expect(await anonymous.json()).toMatchObject({ error: { code: "UNAUTHENTICATED" } });

    const unavailable = await testApp(undefined, { fail: true }).request("/role");
    expect(unavailable.status).toBe(503);
    expect(await unavailable.json()).toMatchObject({ error: { code: "AUTH_UNAVAILABLE" } });
  });

  test.each([
    ["user", 403],
    ["editor", 403],
    ["admin", 200],
  ] as const)("admin route returns the expected status for %s", async (role, expectedStatus) => {
    const response = await testApp(role).request("/role", { headers: { "x-user-role": "admin" } });
    expect(response.status).toBe(expectedStatus);
  });

  test.each([
    ["user", 403],
    ["editor", 200],
    ["admin", 200],
  ] as const)("content editor route returns the expected status for %s", async (role, expectedStatus) => {
    const auth = createAuthMiddleware(async () => ({ userId: `${role}-fixture`, displayName: "Synthetic test account", role }));
    const app = new Hono();
    app.use("*", auth.requireAuth);
    app.get("/content", auth.requireRole("editor", "admin"), (context) => context.json({ allowed: true }));
    const response = await app.request("/content", { headers: { "x-user-role": "user" } });
    expect(response.status).toBe(expectedStatus);
  });

  test("allows the owner, rejects another account, returns 404 for missing resources, and permits admin review", async () => {
    const owner = await testApp("editor").request("/owner/owned");
    const otherAccount = await testApp("user").request("/owner/owned", {
      headers: { "x-owner-id": "editor-fixture", "x-user-role": "admin" },
    });
    const missing = await testApp("user").request("/owner/missing");
    const admin = await testApp("admin").request("/owner/owned");

    expect(owner.status).toBe(200);
    expect(otherAccount.status).toBe(403);
    expect(missing.status).toBe(404);
    expect(admin.status).toBe(200);
  });

  test("returns a generic service error if ownership cannot be resolved", async () => {
    const auth = createAuthMiddleware(async () => ({ userId: "user-fixture", displayName: "Synthetic test account", role: "user" }));
    const app = new Hono();
    app.use("*", auth.requireAuth);
    app.get("/owner/:id", auth.requireOwner(async () => { throw new Error("synthetic repository failure"); }), (context) => context.text("unreachable"));

    const response = await app.request("/owner/owned");
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: { code: "AUTH_UNAVAILABLE" } });
  });

  test("allows private user-owned resources to disable the admin ownership bypass", async () => {
    const auth = createAuthMiddleware(async () => ({ userId: "admin-fixture", displayName: "Synthetic test account", role: "admin" }));
    const app = new Hono();
    app.use("*", auth.requireAuth);
    app.get("/private/:id", auth.requireOwner(async () => "different-user-fixture", { allowAdmin: false }), (context) => context.text("unreachable"));

    const response = await app.request("/private/signature");
    expect(response.status).toBe(403);
  });
});
