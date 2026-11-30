import { describe, expect, test } from "bun:test";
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
