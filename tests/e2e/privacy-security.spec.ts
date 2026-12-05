import { expect, test } from "@playwright/test";

test("T12-04: browser receives no-store and security headers on API errors and app shell", async ({ request }) => {
  const apiError = await request.get("/api/unknown", { headers: { accept: "application/json" } });
  expect(apiError.status()).toBe(404);
  expect(apiError.headers()["cache-control"]).toBe("no-store");
  expect(apiError.headers()["referrer-policy"]).toBe("no-referrer");
  expect(apiError.headers()["x-frame-options"]).toBe("DENY");
  expect(apiError.headers()["x-content-type-options"]).toBe("nosniff");
  expect(apiError.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(apiError.headers()["content-security-policy"]).not.toContain("unsafe-eval");

  const shell = await request.get("/cfm", { headers: { accept: "text/html" } });
  expect(shell.status()).toBe(200);
  expect(shell.headers()["cache-control"]).toBe("no-store");
  expect(shell.headers()["referrer-policy"]).toBe("no-referrer");
  expect(shell.headers()["x-frame-options"]).toBe("DENY");
  expect(shell.headers()["x-content-type-options"]).toBe("nosniff");
  expect(shell.headers()["content-security-policy"]).not.toContain("unsafe-eval");
});
