export function createIsolatedTestApiEnvironment(
  source: Record<string, string | undefined>,
): Record<string, string> {
  const databaseUrl = source.BRT_TEST_APP_DATABASE_URL;
  const authSecret = source.BRT_TEST_AUTH_SECRET;
  let isolatedDatabase = false;
  try {
    if (databaseUrl) {
      const url = new URL(databaseUrl);
      isolatedDatabase =
        (url.protocol === "postgres:" || url.protocol === "postgresql:") &&
        ["127.0.0.1", "localhost", "::1"].includes(url.hostname) &&
        decodeURIComponent(url.pathname.slice(1)).endsWith("_test");
    }
  } catch {
    isolatedDatabase = false;
  }
  if (!databaseUrl || !isolatedDatabase) {
    throw new Error("BRT_TEST_APP_DATABASE_URL must target an isolated loopback PostgreSQL _test database.");
  }
  if (!authSecret || authSecret.length < 32) {
    throw new Error("BRT_TEST_AUTH_SECRET must be at least 32 characters for isolated browser tests.");
  }

  return {
    PATH: source.PATH ?? "",
    APP_ENV: "test",
    APP_ORIGIN: "http://127.0.0.1:4179",
    DATABASE_URL: databaseUrl,
    AUTH_SECRET: authSecret,
    HOST: "127.0.0.1",
    PORT: "4179",
    TZ: "UTC",
  };
}
