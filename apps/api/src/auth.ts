import { betterAuth } from "better-auth";
import { createAuthAdapter, type AppDatabase } from "@brt/db";
import type { AppEnvironment } from "./config/env";

export function createIdentity(database: AppDatabase, environment: AppEnvironment) {
  if (!environment.AUTH_SECRET) {
    throw new Error("AUTH_SECRET is required to initialize authentication");
  }

  const isProduction = environment.APP_ENV === "production";

  return betterAuth({
    appName: "Baron Reservation Toolkit",
    baseURL: environment.APP_ORIGIN,
    basePath: "/api/auth",
    secret: environment.AUTH_SECRET,
    trustedOrigins: [environment.APP_ORIGIN],
    database: createAuthAdapter(database),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
    },
    user: {
      additionalFields: {
        role: {
          type: "string",
          required: false,
          defaultValue: "user",
          input: false,
        },
      },
    },
    advanced: {
      useSecureCookies: isProduction,
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: "lax",
        secure: isProduction,
      },
      cookiePrefix: "brt",
    },
  });
}

export type Identity = ReturnType<typeof createIdentity>;
