import { Hono, type Context, type MiddlewareHandler } from "hono";
import { matchedRoutes } from "hono/route";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";
import {
  changeUserDisabledSchema,
  changeUserRoleSchema,
  createAdminUserSchema,
  resetUserPasswordSchema,
} from "@brt/contracts";
import type { Identity } from "./auth";
import { AdminAccountError, type AdminAccountService } from "./admin-accounts";
import { createAuthMiddleware } from "./auth-middleware";
import { createEmailComposerRouter, createEmailFavoritesRouter } from "./email";
import { createQuickCfmRouter } from "./quick-cfm";
import { createSettingsTransferRouter } from "./settings-transfer";
import { createKnowledgeBaseAdminRouter, createKnowledgeBasePublicRouter } from "./knowledge-base";
import type { KnowledgeBaseService } from "@brt/db";
import { createCatalogAdminRouter, createCatalogPublicRouter } from "./catalog";
import {
  createPaymentProfilesAdminRouter,
  createSignatureRouter,
  createTemplatesAdminRouter,
  createTemplatesPublicRouter,
} from "./templates";
import type { CatalogServiceApi, EmailFavoritesService, SettingsTransferService, TemplateServiceApi } from "@brt/db";

export interface AppDependencies {
  checkDatabase: () => Promise<void>;
  auth?: Identity;
  appOrigin?: string;
  isProduction?: boolean;
  getClientAddress?: (request: Request) => string;
  loginRateLimiter?: {
    registerPeerAttempt(address: string): Promise<{ allowed: boolean; retryAfterSeconds: number }>;
    registerAccountAttempt(email: string | undefined): Promise<{ allowed: boolean; retryAfterSeconds: number }>;
    registerGenerationAttempt?(userId: string): Promise<{ allowed: boolean; retryAfterSeconds: number }>;
    clear(email: string | undefined): Promise<void>;
  };
  generationRateLimiter?: {
    registerGenerationAttempt(userId: string): Promise<{ allowed: boolean; retryAfterSeconds: number }>;
  };
  adminAccounts?: AdminAccountService;
  knowledgeBase?: KnowledgeBaseService;
  catalog?: CatalogServiceApi;
  templates?: TemplateServiceApi;
  emailFavorites?: EmailFavoritesService;
  settingsTransfer?: SettingsTransferService;
  onQuickCfmInternalError?: (error: unknown) => void;
  staticRoot?: string;
}

const mutationMethods = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const maxSignInBodyBytes = 16 * 1024;
const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
].join("; ");

function apiFailure(
  context: Context,
  status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 503,
  code: "UNAUTHENTICATED" | "AUTH_UNAVAILABLE" | "ORIGIN_REJECTED" | "RATE_LIMITED" | "INVALID_INPUT" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT",
  message: string,
) {
  const requestId = crypto.randomUUID();
  context.header("X-Request-Id", requestId);
  return context.json({ error: { code, message }, requestId }, status);
}

export function createApp(dependencies: AppDependencies) {
  const app = new Hono();
  const identity = dependencies.auth;
  const staticRoot = resolve(
    dependencies.staticRoot ?? resolve(import.meta.dir, "../../web/dist")
  );

  app.use("*", async (context, next) => {
    await next();
    context.header("X-Content-Type-Options", "nosniff");
    context.header("X-Frame-Options", "DENY");
    context.header("Referrer-Policy", "no-referrer");
    context.header("Content-Security-Policy", contentSecurityPolicy);
    const immutableStaticAsset = context.req.path.startsWith("/assets/")
      && context.res.status === 200
      && context.res.headers.get("Cache-Control")?.includes("immutable");
    if (!immutableStaticAsset) context.header("Cache-Control", "no-store");
    if (dependencies.isProduction && isHttpsOrigin(dependencies.appOrigin)) {
      context.header("Strict-Transport-Security", "max-age=31536000");
    }
  });

  app.use("/api/*", async (context, next) => {
    if (!mutationMethods.has(context.req.method)) return next();
    const origin = context.req.header("origin") ?? null;
    if (!dependencies.appOrigin || !originMatches(origin, dependencies.appOrigin)) {
      return apiFailure(context, 403, "ORIGIN_REJECTED", "Request origin is not allowed");
    }
    await next();
  });

  app.get("/api/health/live", (context) => context.json({ status: "ok" as const }));

  app.get("/api/health/ready", async (context) => {
    try {
      await dependencies.checkDatabase();
      return context.json({ status: "ready" as const });
    } catch {
      return context.json({ status: "unavailable" as const }, 503);
    }
  });

  app.all("/api/auth/*", async (context) => {
    if (!identity) {
      return apiFailure(context, 503, "AUTH_UNAVAILABLE", "Authentication is unavailable");
    }
    const request = context.req.raw;

    const isEmailSignIn = request.method === "POST" && context.req.path === "/api/auth/sign-in/email";
    if (!isEmailSignIn) return identity.handler(request);
    if (!dependencies.loginRateLimiter) {
      return apiFailure(context, 503, "AUTH_UNAVAILABLE", "Authentication is unavailable");
    }

    let clientAddress: string;
    try {
      clientAddress = dependencies.getClientAddress?.(request) ?? "unknown";
    } catch {
      return apiFailure(context, 503, "AUTH_UNAVAILABLE", "Authentication is unavailable");
    }
    let attempt: { allowed: boolean; retryAfterSeconds: number };
    try {
      attempt = await dependencies.loginRateLimiter.registerPeerAttempt(clientAddress);
    } catch {
      return apiFailure(context, 503, "AUTH_UNAVAILABLE", "Authentication is unavailable");
    }
    if (!attempt.allowed) return rateLimitedResponse(context, attempt.retryAfterSeconds);

    let parsedRequest: Awaited<ReturnType<typeof readSignInRequest>>;
    try {
      parsedRequest = await readSignInRequest(request);
    } catch {
      return apiFailure(context, 400, "INVALID_INPUT", "Sign-in request is invalid");
    }
    if (parsedRequest.tooLarge) {
      return apiFailure(context, 413, "INVALID_INPUT", "Sign-in request is too large");
    }
    const email = parsedRequest.email;
    try {
      attempt = await dependencies.loginRateLimiter.registerAccountAttempt(email);
    } catch {
      return apiFailure(context, 503, "AUTH_UNAVAILABLE", "Authentication is unavailable");
    }
    if (!attempt.allowed) return rateLimitedResponse(context, attempt.retryAfterSeconds);

    const response = await identity.handler(replayRequest(request, parsedRequest.body));
    if (response.status >= 200 && response.status < 300) {
      try {
        await dependencies.loginRateLimiter.clear(email);
      } catch {
        // Authentication has already created the session; retain its response and let the
        // next request retry against the existing window rather than orphaning that session.
      }
    }
    return response;
  });

  const authMiddleware = createAuthMiddleware(async (request) => {
    if (!identity) throw new Error("Authentication is unavailable");
    const session = await identity.api.getSession({ headers: request.headers });
    if (!session) return null;
    const role = session.user.role;
    if (role !== "user" && role !== "editor" && role !== "admin") {
      throw new Error("Authentication role is unavailable");
    }
    return { userId: session.user.id, displayName: session.user.name, role };
  });

  app.use("/api/*", async (context, next) => {
    const path = context.req.path;
    const protectedNamespace = ["/api/kb", "/api/cfm"].some(
      (prefix) => path === prefix || path.startsWith(`${prefix}/`),
    );
    const explicitApiRoute = matchedRoutes(context).some(
      (route) => route.path.startsWith("/api/") && route.path !== "/api/*",
    );
    if (!protectedNamespace && !explicitApiRoute) return next();
    return authMiddleware.requireAuth(context, next);
  });

  const limitGeneration: MiddlewareHandler = async (context, next) => {
    const register = dependencies.generationRateLimiter?.registerGenerationAttempt
      ?? dependencies.loginRateLimiter?.registerGenerationAttempt;
    if (!register) {
      if (dependencies.isProduction) return apiFailure(context, 503, "AUTH_UNAVAILABLE", "Generation is unavailable");
      return next();
    }
    try {
      const result = await register(context.get("authPrincipal").userId);
      if (!result.allowed) return generationRateLimitedResponse(context, result.retryAfterSeconds);
    } catch {
      return apiFailure(context, 503, "AUTH_UNAVAILABLE", "Generation is unavailable");
    }
    await next();
  };
  app.use("/api/cfm/generate", limitGeneration);
  app.use("/api/email/generate", limitGeneration);

  app.get("/api/me", (context) => {
    const principal = context.get("authPrincipal");
    return context.json({
      id: principal.userId,
      displayName: principal.displayName,
      role: principal.role,
    });
  });

  const requireAdmin = authMiddleware.requireRole("admin");
  const requireEditor = authMiddleware.requireRole("editor", "admin");

  app.route("/api/kb", createKnowledgeBasePublicRouter(dependencies.knowledgeBase));
  app.route("/api/admin/kb", createKnowledgeBaseAdminRouter(dependencies.knowledgeBase, requireEditor, requireAdmin));
  app.route("/api/catalog", createCatalogPublicRouter(dependencies.catalog));
  app.route("/api/admin", createCatalogAdminRouter(dependencies.catalog, requireEditor, requireAdmin));
  app.route("/api/admin", createSettingsTransferRouter(dependencies.settingsTransfer, requireAdmin));
  app.route("/api/templates", createTemplatesPublicRouter(dependencies.templates, dependencies.catalog, dependencies.knowledgeBase));
  app.route("/api/admin/templates", createTemplatesAdminRouter(dependencies.templates, requireAdmin));
  app.route("/api/admin/payment-profiles", createPaymentProfilesAdminRouter(dependencies.templates, requireAdmin));
  app.route("/api/me", createSignatureRouter(dependencies.templates, authMiddleware.requireOwner(
    async (context) => context.get("authPrincipal").userId,
    { allowAdmin: false },
  )));
  const requireEmailFavoriteOwner = authMiddleware.requireOwner(async (context) => {
    const id = context.req.param("id") ?? "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return null;
    if (!dependencies.emailFavorites) throw new Error("Favorite service is unavailable");
    return dependencies.emailFavorites.getFavoriteOwnerId(id);
  }, { allowAdmin: false });
  app.route("/api/me", createEmailFavoritesRouter(dependencies.emailFavorites, requireEmailFavoriteOwner));
  app.route("/api/email", createEmailComposerRouter({
    knowledgeBase: dependencies.knowledgeBase,
    catalog: dependencies.catalog,
    templates: dependencies.templates,
  }));
  app.route("/api/cfm", createQuickCfmRouter({
    knowledgeBase: dependencies.knowledgeBase,
    catalog: dependencies.catalog,
    templates: dependencies.templates,
    getActorId: (context) => context.get("authPrincipal").userId,
    onInternalError: dependencies.onQuickCfmInternalError,
  }));

  app.get("/api/admin/users", requireAdmin, async (context) => {
    if (!dependencies.adminAccounts) {
      return apiFailure(context, 503, "AUTH_UNAVAILABLE", "Account management is unavailable");
    }
    try {
      return context.json({ users: await dependencies.adminAccounts.listUsers() });
    } catch {
      return apiFailure(context, 503, "AUTH_UNAVAILABLE", "Account management is unavailable");
    }
  });

  app.post("/api/admin/users", requireAdmin, async (context) => {
    if (!dependencies.adminAccounts) {
      return apiFailure(context, 503, "AUTH_UNAVAILABLE", "Account management is unavailable");
    }
    const input = await parseJson(context.req.raw, createAdminUserSchema);
    if (!input) return apiFailure(context, 400, "INVALID_INPUT", "Check the account details and try again");
    try {
      const { id } = await dependencies.adminAccounts.createUser(input, context.get("authPrincipal").userId);
      return context.json({ id, name: input.name, email: input.email, role: input.role, disabled: false }, 201);
    } catch (error) {
      return adminAccountFailure(context, error);
    }
  });

  app.patch("/api/admin/users/:userId/role", requireAdmin, async (context) => {
    if (!dependencies.adminAccounts) {
      return apiFailure(context, 503, "AUTH_UNAVAILABLE", "Account management is unavailable");
    }
    const input = await parseJson(context.req.raw, changeUserRoleSchema);
    if (!input) return apiFailure(context, 400, "INVALID_INPUT", "Check the role and try again");
    const userId = context.req.param("userId");
    try {
      await dependencies.adminAccounts.changeRole(userId, input.role, context.get("authPrincipal").userId);
      return context.json({ id: userId, role: input.role });
    } catch (error) {
      return adminAccountFailure(context, error);
    }
  });

  app.patch("/api/admin/users/:userId/disabled", requireAdmin, async (context) => {
    if (!dependencies.adminAccounts) {
      return apiFailure(context, 503, "AUTH_UNAVAILABLE", "Account management is unavailable");
    }
    const input = await parseJson(context.req.raw, changeUserDisabledSchema);
    if (!input) return apiFailure(context, 400, "INVALID_INPUT", "Check the account status and try again");
    const userId = context.req.param("userId");
    try {
      await dependencies.adminAccounts.setDisabled(userId, input.disabled, context.get("authPrincipal").userId);
      return context.json({ id: userId, disabled: input.disabled });
    } catch (error) {
      return adminAccountFailure(context, error);
    }
  });

  app.post("/api/admin/users/:userId/password-reset", requireAdmin, async (context) => {
    if (!dependencies.adminAccounts) {
      return apiFailure(context, 503, "AUTH_UNAVAILABLE", "Account management is unavailable");
    }
    const input = await parseJson(context.req.raw, resetUserPasswordSchema);
    if (!input) return apiFailure(context, 400, "INVALID_INPUT", "Use a password with at least 12 characters");
    const userId = context.req.param("userId");
    try {
      await dependencies.adminAccounts.resetPassword(userId, input.password, context.get("authPrincipal").userId);
      return context.json({ id: userId, passwordReset: true });
    } catch (error) {
      return adminAccountFailure(context, error);
    }
  });

  const apiNotFound = (context: Context) => {
    const requestId = crypto.randomUUID();
    context.header("X-Request-Id", requestId);
    return context.json(
      { error: { code: "NOT_FOUND", message: "Not found" }, requestId },
      404
    );
  };

  app.all("/api", apiNotFound);
  app.all("/api/*", apiNotFound);

  app.get("*", async (context) => {
    if (context.req.method !== "GET") return context.notFound();

    let requestedPath: string;
    try {
      requestedPath = decodeURIComponent(context.req.path);
    } catch {
      return context.notFound();
    }

    const relativePath = requestedPath.replace(/^\/+/, "");
    const filePath = resolve(staticRoot, relativePath);
    const fromRoot = relative(staticRoot, filePath);
    if (fromRoot === ".." || fromRoot.startsWith(`..${sep}`) || isAbsolute(fromRoot)) {
      return context.notFound();
    }

    const file = Bun.file(filePath);
    if (await file.exists()) {
      const headers = new Headers({
        "Content-Type": file.type || "application/octet-stream",
        "Cache-Control": requestedPath.startsWith("/assets/")
          ? "public, max-age=31536000, immutable"
          : "no-cache"
      });
      return new Response(file, { headers });
    }

    if (extname(requestedPath) || !context.req.header("accept")?.includes("text/html")) {
      return context.notFound();
    }

    const index = Bun.file(resolve(staticRoot, "index.html"));
    if (!(await index.exists())) return context.notFound();

    return new Response(index, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-cache"
      }
    });
  });

  return app;
}

function originMatches(rawOrigin: string | null, appOrigin: string): boolean {
  if (!rawOrigin) return false;
  try {
    const origin = new URL(rawOrigin);
    const expected = new URL(appOrigin);
    return origin.origin === rawOrigin && origin.origin === expected.origin;
  } catch {
    return false;
  }
}

function isHttpsOrigin(rawOrigin: string | undefined): boolean {
  if (!rawOrigin) return false;
  try {
    return new URL(rawOrigin).protocol === "https:";
  } catch {
    return false;
  }
}

function rateLimitedResponse(context: Context, retryAfterSeconds: number): Response {
  const response = apiFailure(context, 429, "RATE_LIMITED", "Unable to sign in right now");
  response.headers.set("Retry-After", String(retryAfterSeconds));
  return response;
}

function generationRateLimitedResponse(context: Context, retryAfterSeconds: number): Response {
  const response = apiFailure(context, 429, "RATE_LIMITED", "Generation limit reached. Try again later.");
  response.headers.set("Retry-After", String(retryAfterSeconds));
  return response;
}

async function readSignInRequest(request: Request): Promise<{
  body: Uint8Array;
  email: string | undefined;
  tooLarge: boolean;
}> {
  const reader = request.body?.getReader();
  if (!reader) return { body: new Uint8Array(), email: undefined, tooLarge: false };

  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    byteLength += value.byteLength;
    if (byteLength > maxSignInBodyBytes) {
      await reader.cancel();
      return { body: new Uint8Array(), email: undefined, tooLarge: true };
    }
    chunks.push(value);
  }

  const body = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return { body, email: parseSignInEmail(request.headers.get("content-type"), body), tooLarge: false };
}

function parseSignInEmail(contentTypeHeader: string | null, body: Uint8Array): string | undefined {
  const contentType = contentTypeHeader?.toLowerCase() ?? "";
  try {
    if (contentType.includes("application/json")) {
      const parsed: unknown = JSON.parse(new TextDecoder().decode(body));
      if (typeof parsed === "object" && parsed !== null && "email" in parsed && typeof parsed.email === "string") {
        return parsed.email;
      }
    } else if (contentType.includes("application/x-www-form-urlencoded")) {
      return new URLSearchParams(new TextDecoder().decode(body)).get("email") ?? undefined;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function replayRequest(request: Request, body: Uint8Array): Request {
  const replayBody = body.byteLength > 0 ? new ArrayBuffer(body.byteLength) : undefined;
  if (replayBody) new Uint8Array(replayBody).set(body);
  return new Request(request.url, {
    method: request.method,
    headers: request.headers,
    body: replayBody,
  });
}

async function parseJson<T>(request: Request, schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } }): Promise<T | null> {
  try {
    const result = schema.safeParse(await request.json());
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

function adminAccountFailure(context: Context, error: unknown) {
  if (!(error instanceof AdminAccountError)) {
    return apiFailure(context, 503, "AUTH_UNAVAILABLE", "Account management is unavailable");
  }
  switch (error.code) {
    case "INITIAL_ADMIN_ALREADY_EXISTS":
      return apiFailure(context, 409, "CONFLICT", "Initial administrator provisioning is closed");
    case "DUPLICATE_EMAIL":
      return apiFailure(context, 409, "CONFLICT", "An account with that email already exists");
    case "USER_NOT_FOUND":
      return apiFailure(context, 404, "NOT_FOUND", "User not found");
    case "SELF_ROLE_CHANGE":
    case "SELF_DISABLE":
      return apiFailure(context, 403, "FORBIDDEN", "You cannot remove your own administrator access");
  }
}
