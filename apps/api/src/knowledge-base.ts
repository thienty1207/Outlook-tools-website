import { Hono, type Context, type MiddlewareHandler } from "hono";
import {
  kbPropertyCreateSchema,
  kbRevisionCreateSchema,
  kbRevisionListQuerySchema,
  kbRevisionPatchSchema,
  kbRevisionReasonSchema,
  kbSearchQuerySchema,
  kbServiceCodeAliasesSchema,
  kbServiceCodeListQuerySchema,
  kbTopicsQuerySchema,
} from "@brt/contracts";
import { KnowledgeBaseError, type KnowledgeBaseService } from "@brt/db";

type Schema<T> = { safeParse(value: unknown): { success: true; data: T } | { success: false } };
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function failure(
  context: Context,
  status: 400 | 403 | 404 | 409 | 422 | 503,
  code: "INVALID_INPUT" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT" | "SERVICE_UNAVAILABLE",
  message: string,
) {
  const requestId = crypto.randomUUID();
  context.header("X-Request-Id", requestId);
  return context.json({ error: { code, message }, requestId }, status);
}

function schemaFailure(context: Context) {
  return failure(context, 422, "INVALID_INPUT", "Check the Knowledge Base details and try again");
}

async function parseBody<T>(context: Context, schema: Schema<T>): Promise<{ data: T } | { response: Response }> {
  let body: unknown;
  try {
    body = await context.req.json();
  } catch {
    return { response: failure(context, 400, "INVALID_INPUT", "Request body must be valid JSON") };
  }
  const parsed = schema.safeParse(body);
  return parsed.success ? { data: parsed.data } : { response: schemaFailure(context) };
}

function serviceFailure(context: Context, error: unknown) {
  if (error instanceof KnowledgeBaseError) {
    switch (error.code) {
      case "NOT_FOUND":
        return failure(context, 404, "NOT_FOUND", "Knowledge Base record not found");
      case "CONFLICT":
        return failure(context, 409, "CONFLICT", "The requested change conflicts with current approved content");
      case "INVALID_CONDITIONS":
        return failure(context, 422, "INVALID_INPUT", "Policy conditions are invalid");
    }
  }
  return failure(context, 503, "SERVICE_UNAVAILABLE", "Knowledge Base is unavailable");
}

function route<T>(context: Context, schema: Schema<T>) {
  const parsed = schema.safeParse(context.req.query());
  return parsed.success ? { data: parsed.data } : { response: schemaFailure(context) };
}

function unavailable(context: Context) {
  return failure(context, 503, "SERVICE_UNAVAILABLE", "Knowledge Base is unavailable");
}

export function createKnowledgeBasePublicRouter(service: KnowledgeBaseService | undefined) {
  const router = new Hono();

  router.get("/properties", async (context) => {
    if (!service) return unavailable(context);
    try {
      return context.json({ items: await service.listProperties() });
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.get("/topics", async (context) => {
    if (!service) return unavailable(context);
    const input = route(context, kbTopicsQuerySchema);
    if ("response" in input) return input.response;
    try {
      return context.json(await service.listApprovedTopics(input.data));
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.get("/search", async (context) => {
    if (!service) return unavailable(context);
    const input = route(context, kbSearchQuerySchema);
    if ("response" in input) return input.response;
    try {
      return context.json(await service.searchApprovedTopics(input.data));
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  return router;
}

export function createKnowledgeBaseAdminRouter(
  service: KnowledgeBaseService | undefined,
  requireEditor: MiddlewareHandler,
  requireAdmin: MiddlewareHandler,
) {
  const router = new Hono();

  router.get("/revisions", requireEditor, async (context) => {
    if (!service) return unavailable(context);
    const input = route(context, kbRevisionListQuerySchema);
    if ("response" in input) return input.response;
    try {
      return context.json(await service.listRevisions(input.data));
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.post("/properties", requireAdmin, async (context) => {
    if (!service) return unavailable(context);
    const input = await parseBody(context, kbPropertyCreateSchema);
    if ("response" in input) return input.response;
    try {
      const property = await service.createProperty(input.data, context.get("authPrincipal").userId);
      return context.json(property, 201);
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.post("/revisions", requireEditor, async (context) => {
    if (!service) return unavailable(context);
    const input = await parseBody(context, kbRevisionCreateSchema);
    if ("response" in input) return input.response;
    try {
      const revision = await service.createDraft(input.data, context.get("authPrincipal").userId);
      return context.json(revision, 201);
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.patch("/revisions/:id", requireEditor, async (context) => {
    if (!service) return unavailable(context);
    const id = context.req.param("id");
    if (!UUID_PATTERN.test(id)) return schemaFailure(context);
    const input = await parseBody(context, kbRevisionPatchSchema);
    if ("response" in input) return input.response;
    try {
      return context.json(await service.updateDraft(id, input.data, context.get("authPrincipal").userId));
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.post("/revisions/:id/approve", requireAdmin, async (context) => {
    if (!service) return unavailable(context);
    const id = context.req.param("id");
    if (!UUID_PATTERN.test(id)) return schemaFailure(context);
    const input = await parseBody(context, kbRevisionReasonSchema);
    if ("response" in input) return input.response;
    try {
      const revision = await service.approveDraft(id, input.data.reason, context.get("authPrincipal").userId);
      return context.json({ revision });
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.post("/revisions/:id/retire", requireAdmin, async (context) => {
    if (!service) return unavailable(context);
    const id = context.req.param("id");
    if (!UUID_PATTERN.test(id)) return schemaFailure(context);
    const input = await parseBody(context, kbRevisionReasonSchema);
    if ("response" in input) return input.response;
    try {
      await service.retireRevision(id, input.data.reason, context.get("authPrincipal").userId);
      return context.json({ retired: true });
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.get("/service-codes", requireEditor, async (context) => {
    if (!service) return unavailable(context);
    const input = route(context, kbServiceCodeListQuerySchema);
    if ("response" in input) return input.response;
    try {
      return context.json(await service.listServiceCodesWithAliases(input.data));
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.put("/service-codes/:id/aliases", requireEditor, async (context) => {
    if (!service) return unavailable(context);
    const id = context.req.param("id");
    if (!UUID_PATTERN.test(id)) return schemaFailure(context);
    const input = await parseBody(context, kbServiceCodeAliasesSchema);
    if ("response" in input) return input.response;
    try {
      await service.replaceServiceCodeAliases(id, input.data, context.get("authPrincipal").userId);
      return context.json({ updated: true });
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  return router;
}
