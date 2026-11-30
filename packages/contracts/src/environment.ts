import { z } from "zod";

const postgresUrl = z.string().url().refine(
  (value) => value.startsWith("postgres://") || value.startsWith("postgresql://"),
  "Expected a PostgreSQL URL"
);

const httpOrigin = z.string().url().refine((value) => {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  return (
    (parsed.protocol === "http:" || parsed.protocol === "https:") &&
    parsed.pathname === "/" &&
    parsed.search === "" &&
    parsed.hash === "" &&
    parsed.username === "" &&
    parsed.password === ""
  );
}, "Expected an HTTP(S) origin without a path or credentials");

export const appEnvironmentSchema = z.object({
  APP_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_ORIGIN: httpOrigin.default("http://127.0.0.1:5173"),
  DATABASE_URL: postgresUrl.optional(),
  AUTH_SECRET: z.string().optional().transform((value) => value?.trim()),
  TRUSTED_PROXY_ADDRESSES: z.string().optional(),
  PORT: z
    .string()
    .regex(/^\d+$/)
    .optional()
    .default("3000")
    .transform(Number)
    .pipe(z.number().int().min(1).max(65535)),
  HOST: z.enum(["127.0.0.1", "0.0.0.0"]).default("127.0.0.1")
});

export type AppEnvironment = z.infer<typeof appEnvironmentSchema>;
