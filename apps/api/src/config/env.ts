import { appEnvironmentSchema, type AppEnvironment } from "@brt/contracts";
import { parseTrustedProxyAddresses } from "../client-address";

export type { AppEnvironment };

export function parseEnvironment(
  raw: Record<string, string | undefined> = process.env
): AppEnvironment {
  const parsed = appEnvironmentSchema.safeParse(raw);
  if (!parsed.success) {
    const invalidFields = [...new Set(parsed.error.issues.map((issue) => String(issue.path[0])))];
    throw new Error(`Invalid environment variables: ${invalidFields.join(", ")}`);
  }

  let trustedProxyAddresses: string[];
  try {
    trustedProxyAddresses = parseTrustedProxyAddresses(parsed.data.TRUSTED_PROXY_ADDRESSES);
  } catch {
    throw new Error("Invalid environment variables: TRUSTED_PROXY_ADDRESSES");
  }

  const invalidProductionFields: string[] = [];
  if (parsed.data.APP_ENV === "production") {
    for (const field of ["APP_ORIGIN", "DATABASE_URL"] as const) {
      if (!raw[field]?.trim()) invalidProductionFields.push(field);
    }

    let productionOriginUsesHttps = false;
    try {
      productionOriginUsesHttps = new URL(parsed.data.APP_ORIGIN).protocol === "https:";
    } catch {
      // The schema already rejects malformed origins; keep startup errors field-only.
    }
    if (!productionOriginUsesHttps) invalidProductionFields.push("APP_ORIGIN");

    if (trustedProxyAddresses.length === 0) invalidProductionFields.push("TRUSTED_PROXY_ADDRESSES");

    const authSecret = raw.AUTH_SECRET?.trim();
    if (
      !authSecret ||
      authSecret.length < 32 ||
      authSecret === "replace-with-a-local-secret"
    ) {
      invalidProductionFields.push("AUTH_SECRET");
    }
  }

  if (invalidProductionFields.length > 0) {
    throw new Error(
      `Invalid required production environment variables: ${invalidProductionFields.join(", ")}`
    );
  }

  return parsed.data;
}
