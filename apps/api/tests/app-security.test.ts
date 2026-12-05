import { describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/app";
import type { Identity } from "../src/auth";

const trustedOrigin = "http://127.0.0.1:5173";

describe("API Origin guard", () => {
  const app = createApp({ checkDatabase: async () => undefined, appOrigin: trustedOrigin });

  test.each(["POST", "PUT", "PATCH", "DELETE"] as const)("checks the configured Origin on %s", async (method) => {
    for (const origin of [undefined, "https://attacker.example", `${trustedOrigin}/path`]) {
      const response = await app.request("/api/future/mutation", {
        method,
        headers: origin ? { origin } : {},
      });
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ error: { code: "ORIGIN_REJECTED" } });
    }
  });

  test("allows the exact configured Origin to proceed into authentication", async () => {
    const response = await app.request("/api/admin/users", {
      method: "POST",
      headers: { origin: trustedOrigin },
    });
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: { code: "AUTH_UNAVAILABLE" } });
  });
});

describe("response privacy and browser security headers", () => {
  test("applies no-referrer, CSP, frame denial, and no-store on API errors and the static shell", async () => {
    const staticRoot = await mkdtemp(join(tmpdir(), "brt-security-shell-"));
    try {
      await writeFile(join(staticRoot, "index.html"), "<!doctype html><html><body>Isolated test shell</body></html>");
      const app = createApp({ checkDatabase: async () => undefined, appOrigin: trustedOrigin, staticRoot });
      const apiError = await app.request("/api/unknown");
    expect(apiError.headers.get("referrer-policy")).toBe("no-referrer");
    expect(apiError.headers.get("x-frame-options")).toBe("DENY");
    expect(apiError.headers.get("x-content-type-options")).toBe("nosniff");
    expect(apiError.headers.get("cache-control")).toBe("no-store");
    const apiCsp = apiError.headers.get("content-security-policy") ?? "";
    expect(apiCsp).toContain("default-src 'self'");
    expect(apiCsp).toContain("frame-ancestors 'none'");
    expect(apiCsp).not.toContain("unsafe-eval");

      const shell = await app.request("/cfm", { headers: { accept: "text/html" } });
      expect(shell.status).toBe(200);
      expect(shell.headers.get("cache-control")).toBe("no-store");
      expect(shell.headers.get("referrer-policy")).toBe("no-referrer");
      expect(shell.headers.get("x-frame-options")).toBe("DENY");
      expect(shell.headers.get("content-security-policy")).toBe(apiError.headers.get("content-security-policy"));
    } finally {
      await rm(staticRoot, { recursive: true, force: true });
    }
  });

  test("sends HSTS only for production configured with an HTTPS app origin", async () => {
    const secureProduction = createApp({
      checkDatabase: async () => undefined,
      appOrigin: "https://brt.example.invalid",
      isProduction: true,
    });
    const insecureProduction = createApp({
      checkDatabase: async () => undefined,
      appOrigin: "http://127.0.0.1:5173",
      isProduction: true,
    });
    const secureTest = createApp({
      checkDatabase: async () => undefined,
      appOrigin: "https://brt.example.invalid",
      isProduction: false,
    });

    const secureResponse = await secureProduction.request("/api/health/live");
    const insecureResponse = await insecureProduction.request("/api/health/live");
    const testResponse = await secureTest.request("/api/health/live");
    expect(secureResponse.headers.get("strict-transport-security")).toBe("max-age=31536000");
    expect(insecureResponse.headers.get("strict-transport-security")).toBeNull();
    expect(testResponse.headers.get("strict-transport-security")).toBeNull();
  });
});

describe("login request preflight", () => {
  const origin = trustedOrigin;
  const headers = { origin, "content-type": "application/json" };

  test("rejects an over-limit peer before reading its request body", async () => {
    let bodyPulls = 0;
    let authCalls = 0;
    const request = new Request("http://127.0.0.1/api/auth/sign-in/email", {
      method: "POST",
      headers,
      body: new ReadableStream<Uint8Array>({
        pull(controller) {
          bodyPulls += 1;
          controller.enqueue(new TextEncoder().encode('{"email":"blocked@example.invalid"}'));
          controller.close();
        },
      }, { highWaterMark: 0 }),
      duplex: "half",
    } as RequestInit);
    const app = createApp({
      checkDatabase: async () => undefined,
      appOrigin: origin,
      getClientAddress: () => "proxy-client",
      auth: {
        handler: async () => {
          authCalls += 1;
          return Response.json({ ok: true });
        },
      } as unknown as Identity,
      loginRateLimiter: {
        registerPeerAttempt: async () => ({ allowed: false, retryAfterSeconds: 60 }),
        registerAccountAttempt: async () => ({ allowed: true, retryAfterSeconds: 0 }),
        clear: async () => undefined,
      },
    });

    const response = await app.fetch(request);

    expect(response.status).toBe(429);
    expect(bodyPulls).toBe(0);
    expect(authCalls).toBe(0);
  });

  test("bounds login request bodies before account parsing or authentication", async () => {
    let accountChecks = 0;
    let authCalls = 0;
    const app = createApp({
      checkDatabase: async () => undefined,
      appOrigin: origin,
      getClientAddress: () => "allowed-client",
      auth: {
        handler: async () => {
          authCalls += 1;
          return Response.json({ ok: true });
        },
      } as unknown as Identity,
      loginRateLimiter: {
        registerPeerAttempt: async () => ({ allowed: true, retryAfterSeconds: 0 }),
        registerAccountAttempt: async () => {
          accountChecks += 1;
          return { allowed: true, retryAfterSeconds: 0 };
        },
        clear: async () => undefined,
      },
    });

    const response = await app.request("/api/auth/sign-in/email", {
      method: "POST",
      headers,
      body: JSON.stringify({ email: "large@example.invalid", padding: "x".repeat(20_000) }),
    });

    expect(response.status).toBe(413);
    expect(accountChecks).toBe(0);
    expect(authCalls).toBe(0);
  });

  test("returns a generic client error when reading a sign-in body fails", async () => {
    const app = createApp({
      checkDatabase: async () => undefined,
      appOrigin: origin,
      getClientAddress: () => "allowed-client",
      auth: { handler: async () => Response.json({ ok: true }) } as unknown as Identity,
      loginRateLimiter: {
        registerPeerAttempt: async () => ({ allowed: true, retryAfterSeconds: 0 }),
        registerAccountAttempt: async () => ({ allowed: true, retryAfterSeconds: 0 }),
        clear: async () => undefined,
      },
    });
    const request = new Request("http://127.0.0.1/api/auth/sign-in/email", {
      method: "POST",
      headers,
      body: new ReadableStream<Uint8Array>({
        pull() { throw new Error("synthetic-stream-failure-secret"); },
      }, { highWaterMark: 0 }),
      duplex: "half",
    } as RequestInit);

    const response = await app.fetch(request);

    expect(response.status).toBe(400);
    expect(await response.text()).not.toContain("synthetic-stream-failure-secret");
  });

  test("fails closed when an allowlisted proxy does not provide a valid client address", async () => {
    let limiterCalls = 0;
    const app = createApp({
      checkDatabase: async () => undefined,
      appOrigin: origin,
      getClientAddress: () => { throw new Error("synthetic-proxy-detail"); },
      auth: { handler: async () => Response.json({ ok: true }) } as unknown as Identity,
      loginRateLimiter: {
        registerPeerAttempt: async () => {
          limiterCalls += 1;
          return { allowed: true, retryAfterSeconds: 0 };
        },
        registerAccountAttempt: async () => ({ allowed: true, retryAfterSeconds: 0 }),
        clear: async () => undefined,
      },
    });

    const response = await app.request("/api/auth/sign-in/email", {
      method: "POST",
      headers,
      body: JSON.stringify({ email: "proxy-test@example.invalid", password: "not-a-real-account" }),
    });

    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("synthetic-proxy-detail");
    expect(limiterCalls).toBe(0);
  });
});

describe("per-user generation rate limits", () => {
  test("limits CFM and email generation before request parsing", async () => {
    const userIds: string[] = [];
    const app = createApp({
      checkDatabase: async () => undefined,
      appOrigin: trustedOrigin,
      auth: {
        handler: async () => Response.json({ ok: true }),
        api: { getSession: async () => ({ user: { id: "synthetic-generation-user", name: "Synthetic User", role: "user" } }) },
      } as unknown as Identity,
      generationRateLimiter: {
        registerGenerationAttempt: async (userId) => {
          userIds.push(userId);
          return { allowed: false, retryAfterSeconds: 37 };
        },
      },
    });

    for (const path of ["/api/cfm/generate", "/api/email/generate"]) {
      const response = await app.request(path, {
        method: "POST",
        headers: { origin: trustedOrigin, "content-type": "application/json" },
        body: "not parsed when blocked",
      });
      expect(response.status).toBe(429);
      expect(response.headers.get("retry-after")).toBe("37");
      expect(await response.json()).toMatchObject({ error: { code: "RATE_LIMITED" } });
    }
    expect(userIds).toEqual(["synthetic-generation-user", "synthetic-generation-user"]);
  });
});
