import type { Context, MiddlewareHandler } from "hono";

export type AuthRole = "user" | "editor" | "admin";

export interface AuthPrincipal {
  userId: string;
  displayName: string;
  role: AuthRole;
}

export interface SessionResolver {
  (request: Request): Promise<AuthPrincipal | null>;
}

declare module "hono" {
  interface ContextVariableMap {
    authPrincipal: AuthPrincipal;
  }
}

type AuthContext = Context;

function failure(
  context: AuthContext,
  status: 401 | 403 | 404 | 503,
  code: "UNAUTHENTICATED" | "AUTH_UNAVAILABLE" | "FORBIDDEN" | "NOT_FOUND",
  message: string,
) {
  const requestId = crypto.randomUUID();
  context.header("X-Request-Id", requestId);
  return context.json({ error: { code, message }, requestId }, status);
}

export function createAuthMiddleware(resolveSession: SessionResolver) {
  const requireAuth: MiddlewareHandler = async (context, next) => {
    let principal: AuthPrincipal | null;
    try {
      principal = await resolveSession(context.req.raw);
    } catch {
      return failure(context, 503, "AUTH_UNAVAILABLE", "Authentication is unavailable");
    }

    if (!principal) return failure(context, 401, "UNAUTHENTICATED", "Authentication required");
    if (!principal.userId || !principal.displayName || !isAuthRole(principal.role)) {
      return failure(context, 503, "AUTH_UNAVAILABLE", "Authentication is unavailable");
    }
    context.set("authPrincipal", principal);
    await next();
  };

  function requireRole(...allowedRoles: AuthRole[]): MiddlewareHandler {
    return async (context, next) => {
      const principal = context.get("authPrincipal");
      if (!principal) return failure(context, 401, "UNAUTHENTICATED", "Authentication required");
      if (!allowedRoles.includes(principal.role)) {
        return failure(context, 403, "FORBIDDEN", "You do not have permission to perform this action");
      }
      await next();
    };
  }

  function requireOwner(
    resolveOwnerId: (context: AuthContext) => Promise<string | null>,
    options: { allowAdmin?: boolean } = {},
  ): MiddlewareHandler {
    return async (context, next) => {
      const principal = context.get("authPrincipal");
      if (!principal) return failure(context, 401, "UNAUTHENTICATED", "Authentication required");
      if (options.allowAdmin !== false && principal.role === "admin") {
        await next();
        return;
      }

      let ownerId: string | null;
      try {
        ownerId = await resolveOwnerId(context);
      } catch {
        return failure(context, 503, "AUTH_UNAVAILABLE", "Authentication is unavailable");
      }
      if (ownerId === null) return failure(context, 404, "NOT_FOUND", "Not found");
      if (ownerId !== principal.userId) {
        return failure(context, 403, "FORBIDDEN", "You do not have permission to access this resource");
      }
      await next();
    };
  }

  return { requireAuth, requireRole, requireOwner };
}

function isAuthRole(role: unknown): role is AuthRole {
  return role === "user" || role === "editor" || role === "admin";
}
