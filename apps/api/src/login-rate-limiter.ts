import { createHmac } from "node:crypto";
import type { SQL } from "bun";

export interface LoginAttemptResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

export interface LoginRateLimitOptions {
  maxAttempts?: number;
  maxAddressAttempts?: number;
  windowSeconds?: number;
  maxGenerationAttempts?: number;
  generationWindowSeconds?: number;
}

export function createLoginRateLimiter(
  client: SQL,
  secret: string,
  options: LoginRateLimitOptions = {},
) {
  const maxAccountAttempts = options.maxAttempts ?? 5;
  const maxAddressAttempts = options.maxAddressAttempts ?? 60;
  const windowSeconds = options.windowSeconds ?? 15 * 60;
  const maxGenerationAttempts = options.maxGenerationAttempts ?? 60;
  const generationWindowSeconds = options.generationWindowSeconds ?? 60;
  if (!secret || secret.length < 32) throw new Error("A 32-character auth secret is required for login rate limiting.");
  if (!Number.isInteger(maxAccountAttempts) || maxAccountAttempts < 1) throw new Error("maxAttempts must be a positive integer.");
  if (!Number.isInteger(maxAddressAttempts) || maxAddressAttempts < 1) throw new Error("maxAddressAttempts must be a positive integer.");
  if (!Number.isInteger(windowSeconds) || windowSeconds < 1) throw new Error("windowSeconds must be a positive integer.");
  if (!Number.isInteger(maxGenerationAttempts) || maxGenerationAttempts < 1) throw new Error("maxGenerationAttempts must be a positive integer.");
  if (!Number.isInteger(generationWindowSeconds) || generationWindowSeconds < 1) throw new Error("generationWindowSeconds must be a positive integer.");

  const hash = (scope: "account" | "address" | "generation", value: string) =>
    createHmac("sha256", secret).update(`${scope}:${value}`).digest("hex");

  function accountKey(email: string | undefined): string | undefined {
    const normalizedEmail = email?.trim().normalize("NFKC").toLowerCase();
    return normalizedEmail ? hash("account", normalizedEmail) : undefined;
  }

  function addressKey(address: string): string {
    return hash("address", address || "unknown");
  }

  async function incrementScope(
    scopeHash: string,
    maxAttempts: number,
    scopeWindowSeconds = windowSeconds,
  ): Promise<{ attempts: number; retryAfterSeconds: number }> {
    const rows = await client`
      INSERT INTO auth_login_limits ("scopeHash", "attempts", "windowStartedAt", "lastAttemptAt")
      VALUES (${scopeHash}, 1, now(), now())
      ON CONFLICT ("scopeHash") DO UPDATE SET
        "attempts" = CASE
          WHEN auth_login_limits."windowStartedAt" <= now() - (${scopeWindowSeconds} * interval '1 second') THEN 1
          ELSE LEAST(auth_login_limits."attempts" + 1, ${maxAttempts + 1})
        END,
        "windowStartedAt" = CASE
          WHEN auth_login_limits."windowStartedAt" <= now() - (${scopeWindowSeconds} * interval '1 second') THEN now()
          ELSE auth_login_limits."windowStartedAt"
        END,
        "lastAttemptAt" = now()
      WHERE auth_login_limits."windowStartedAt" <= now() - (${scopeWindowSeconds} * interval '1 second')
         OR auth_login_limits."attempts" <= ${maxAttempts}
      RETURNING "attempts",
        GREATEST(1, CEIL(EXTRACT(EPOCH FROM ("windowStartedAt" + (${scopeWindowSeconds} * interval '1 second') - now()))))::int AS retry_after
    ` as Array<{ attempts: number; retry_after: number }>;
    if (rows.length === 0) {
      const blocked = await client`
        SELECT "attempts",
          GREATEST(1, CEIL(EXTRACT(EPOCH FROM ("windowStartedAt" + (${scopeWindowSeconds} * interval '1 second') - now()))))::int AS retry_after
        FROM auth_login_limits
        WHERE "scopeHash" = ${scopeHash}
      ` as Array<{ attempts: number; retry_after: number }>;
      if (!blocked[0]) throw new Error("The blocked login limit row disappeared unexpectedly.");
      return {
        attempts: Number(blocked[0].attempts),
        retryAfterSeconds: Number(blocked[0].retry_after),
      };
    }
    return {
      attempts: Number(rows[0]?.attempts ?? 0),
      retryAfterSeconds: Number(rows[0]?.retry_after ?? 0),
    };
  }

  async function registerPeerAttempt(address: string): Promise<LoginAttemptResult> {
    await client`DELETE FROM auth_login_limits WHERE "lastAttemptAt" < now() - interval '1 day'`;
    const peer = await incrementScope(addressKey(address), maxAddressAttempts);
    if (peer.attempts > maxAddressAttempts) {
      return { allowed: false, retryAfterSeconds: peer.retryAfterSeconds };
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }

  async function registerAccountAttempt(email: string | undefined): Promise<LoginAttemptResult> {
    const normalizedAccountKey = accountKey(email);
    if (!normalizedAccountKey) return { allowed: true, retryAfterSeconds: 0 };

    const account = await incrementScope(normalizedAccountKey, maxAccountAttempts);
    if (account.attempts > maxAccountAttempts) {
      return { allowed: false, retryAfterSeconds: account.retryAfterSeconds };
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }

  async function registerGenerationAttempt(userId: string): Promise<LoginAttemptResult> {
    if (!userId) throw new Error("A user id is required for generation rate limiting.");
    await client`DELETE FROM auth_login_limits WHERE "lastAttemptAt" < now() - interval '1 day'`;
    const generation = await incrementScope(hash("generation", userId), maxGenerationAttempts, generationWindowSeconds);
    if (generation.attempts > maxGenerationAttempts) {
      return { allowed: false, retryAfterSeconds: generation.retryAfterSeconds };
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }

  return {
    registerPeerAttempt,
    registerAccountAttempt,
    registerGenerationAttempt,

    async registerAttempt(email: string | undefined, address: string): Promise<LoginAttemptResult> {
      const peer = await registerPeerAttempt(address);
      if (!peer.allowed) return peer;
      return registerAccountAttempt(email);
    },

    async clear(email: string | undefined): Promise<void> {
      const key = accountKey(email);
      if (key) await client`DELETE FROM auth_login_limits WHERE "scopeHash" = ${key}`;
    },
  };
}
