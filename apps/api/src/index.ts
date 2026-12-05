import { resolve } from "node:path";
import { checkDatabase, createDatabase } from "@brt/db";
import { createCatalogService, createEmailFavoritesService, createKnowledgeBaseService, createSettingsTransferService, createTemplateService } from "@brt/db";
import { createAdminAccountService } from "./admin-accounts";
import { createIdentity } from "./auth";
import { createLoginRateLimiter } from "./login-rate-limiter";
import { parseTrustedProxyAddresses, resolveClientAddress } from "./client-address";
import { createApp } from "./app";
import { serveApi } from "./http-server";
import { parseEnvironment, type AppEnvironment } from "./config/env";

export function startApi(environment: AppEnvironment = parseEnvironment()) {
  if (!environment.DATABASE_URL) {
    throw new Error("DATABASE_URL is required to start the API");
  }

  const database = createDatabase(environment.DATABASE_URL);
  const trustedProxyAddresses = new Set(parseTrustedProxyAddresses(environment.TRUSTED_PROXY_ADDRESSES));
  const auth = createIdentity(database.db, environment);
  const adminAccounts = createAdminAccountService(database.client, {
    hash: async (password) => (await auth.$context).password.hash(password),
  });
  const knowledgeBase = createKnowledgeBaseService(database.db);
  const catalog = createCatalogService(database.db);
  const templates = createTemplateService(database.db);
  const emailFavorites = createEmailFavoritesService(database.db);
  const settingsTransfer = createSettingsTransferService(database.client);
  const socketAddresses = new WeakMap<Request, string | undefined>();
  const app = createApp({
    auth,
    isProduction: environment.APP_ENV === "production",
    adminAccounts,
    knowledgeBase,
    catalog,
    templates,
    emailFavorites,
    settingsTransfer,
    appOrigin: environment.APP_ORIGIN,
    getClientAddress: (request) =>
      resolveClientAddress(request, socketAddresses.get(request), trustedProxyAddresses),
    loginRateLimiter: createLoginRateLimiter(database.client, environment.AUTH_SECRET!),
    checkDatabase: () => checkDatabase(database.db),
    staticRoot: resolve(import.meta.dir, "../../web/dist")
  });
  const server = serveApi({
    hostname: environment.HOST,
    port: environment.PORT,
    fetch: (request, server) => {
      socketAddresses.set(request, server.requestIP(request)?.address);
      return app.fetch(request);
    }
  });

  return {
    server,
    close: async () => {
      server.stop(true);
      await database.close();
    }
  };
}

if (import.meta.main) {
  try {
    const { server } = startApi();
    console.info(`BRT API listening on http://${server.hostname}:${server.port}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown startup error";
    console.error(`BRT API startup failed: ${message}`);
    process.exitCode = 1;
  }
}
