import { appEnvironmentSchema, type AppEnvironment } from "@brt/contracts";

export type { AppEnvironment };

export function parseEnvironment(
  raw: Record<string, string | undefined> = process.env
): AppEnvironment {
  const parsed = appEnvironmentSchema.safeParse(raw);
  if (!parsed.success) {
    const invalidFields = [...new Set(parsed.error.issues.map((issue) => String(issue.path[0])))];
    throw new Error(`Invalid environment variables: ${invalidFields.join(", ")}`);
  }

  const invalidProductionFields: string[] = [];
  if (parsed.data.APP_ENV === "production") {
    for (const field of ["APP_ORIGIN", "DATABASE_URL"] as const) {
      if (!raw[field]?.trim()) invalidProductionFields.push(field);
    }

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
