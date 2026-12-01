import { Hono, type Context, type MiddlewareHandler } from "hono";
import {
  catalogAdminRoomListQuerySchema,
  catalogAdminServiceListQuerySchema,
  catalogAliasesSchema,
  catalogRateCreateSchema,
  catalogRateListQuerySchema,
  catalogRatePatchSchema,
  catalogReasonSchema,
  catalogRoomCreateSchema,
  catalogRoomListQuerySchema,
  catalogRoomPatchSchema,
  catalogServiceCreateSchema,
  catalogServiceListQuerySchema,
  catalogServicePatchSchema,
} from "@brt/contracts";
import { CatalogError, type CatalogServiceApi } from "@brt/db";

type Schema<T> = { safeParse(value: unknown): { success: true; data: T } | { success: false } };
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function failure(
  context: Context,
  status: 400 | 404 | 409 | 422 | 503,
  code: "INVALID_INPUT" | "NOT_FOUND" | "CONFLICT" | "SERVICE_UNAVAILABLE",
  message: string,
) {
  const requestId = crypto.randomUUID();
  context.header("X-Request-Id", requestId);
  return context.json({ error: { code, message }, requestId }, status);
}

function schemaFailure(context: Context) {
  return failure(context, 422, "INVALID_INPUT", "Check the catalog details and try again");
}

function route<T>(context: Context, schema: Schema<T>) {
  const parsed = schema.safeParse(context.req.query());
  return parsed.success ? { data: parsed.data } : { response: schemaFailure(context) };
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
  if (error instanceof CatalogError) {
    switch (error.code) {
      case "NOT_FOUND":
        return failure(context, 404, "NOT_FOUND", "Catalog record not found");
      case "CONFLICT":
        return failure(context, 409, "CONFLICT", "The requested catalog change conflicts with current records");
      case "INVALID_INPUT":
        return schemaFailure(context);
    }
  }
  return failure(context, 503, "SERVICE_UNAVAILABLE", "Catalog is unavailable");
}

function unavailable(context: Context) {
  return failure(context, 503, "SERVICE_UNAVAILABLE", "Catalog is unavailable");
}

function entityId(context: Context): { id: string } | { response: Response } {
  const id = context.req.param("id");
  return id && UUID_PATTERN.test(id) ? { id } : { response: schemaFailure(context) };
}

export function createCatalogPublicRouter(service: CatalogServiceApi | undefined) {
  const router = new Hono();

  router.get("/rooms", async (context) => {
    if (!service) return unavailable(context);
    const input = route(context, catalogRoomListQuerySchema);
    if ("response" in input) return input.response;
    try {
      return context.json(await service.listRooms(input.data));
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.get("/services", async (context) => {
    if (!service) return unavailable(context);
    const input = route(context, catalogServiceListQuerySchema);
    if ("response" in input) return input.response;
    try {
      return context.json(await service.listServices(input.data));
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  return router;
}

export function createCatalogAdminRouter(
  service: CatalogServiceApi | undefined,
  requireEditor: MiddlewareHandler,
  requireAdmin: MiddlewareHandler,
) {
  const router = new Hono();

  router.get("/rooms", requireAdmin, async (context) => {
    if (!service) return unavailable(context);
    const input = route(context, catalogAdminRoomListQuerySchema);
    if ("response" in input) return input.response;
    try {
      return context.json(await service.listAdminRooms(input.data));
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.post("/rooms", requireAdmin, async (context) => {
    if (!service) return unavailable(context);
    const input = await parseBody(context, catalogRoomCreateSchema);
    if ("response" in input) return input.response;
    try {
      return context.json(await service.createRoom(input.data, context.get("authPrincipal").userId), 201);
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.patch("/rooms/:id", requireAdmin, async (context) => {
    if (!service) return unavailable(context);
    const parameter = entityId(context);
    if ("response" in parameter) return parameter.response;
    const input = await parseBody(context, catalogRoomPatchSchema);
    if ("response" in input) return input.response;
    try {
      return context.json(await service.updateRoom(parameter.id, input.data, context.get("authPrincipal").userId));
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.delete("/rooms/:id", requireAdmin, async (context) => {
    if (!service) return unavailable(context);
    const parameter = entityId(context);
    if ("response" in parameter) return parameter.response;
    try {
      await service.deactivateRoom(parameter.id, context.get("authPrincipal").userId);
      return context.json({ deactivated: true });
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.put("/rooms/:id/aliases", requireAdmin, async (context) => {
    if (!service) return unavailable(context);
    const parameter = entityId(context);
    if ("response" in parameter) return parameter.response;
    const input = await parseBody(context, catalogAliasesSchema);
    if ("response" in input) return input.response;
    try {
      await service.replaceRoomAliases(parameter.id, input.data, context.get("authPrincipal").userId);
      return context.json({ updated: true });
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.get("/services", requireEditor, async (context) => {
    if (!service) return unavailable(context);
    const input = route(context, catalogAdminServiceListQuerySchema);
    if ("response" in input) return input.response;
    try {
      return context.json(await service.listAdminServices(input.data));
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.post("/services", requireAdmin, async (context) => {
    if (!service) return unavailable(context);
    const input = await parseBody(context, catalogServiceCreateSchema);
    if ("response" in input) return input.response;
    try {
      return context.json(await service.createService(input.data, context.get("authPrincipal").userId), 201);
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.patch("/services/:id", requireAdmin, async (context) => {
    if (!service) return unavailable(context);
    const parameter = entityId(context);
    if ("response" in parameter) return parameter.response;
    const input = await parseBody(context, catalogServicePatchSchema);
    if ("response" in input) return input.response;
    try {
      return context.json(await service.updateService(parameter.id, input.data, context.get("authPrincipal").userId));
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.delete("/services/:id", requireAdmin, async (context) => {
    if (!service) return unavailable(context);
    const parameter = entityId(context);
    if ("response" in parameter) return parameter.response;
    try {
      await service.deactivateService(parameter.id, context.get("authPrincipal").userId);
      return context.json({ deactivated: true });
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.get("/service-rates", requireEditor, async (context) => {
    if (!service) return unavailable(context);
    const input = route(context, catalogRateListQuerySchema);
    if ("response" in input) return input.response;
    try {
      return context.json(await service.listRateRevisions(input.data));
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.post("/service-rates", requireEditor, async (context) => {
    if (!service) return unavailable(context);
    const input = await parseBody(context, catalogRateCreateSchema);
    if ("response" in input) return input.response;
    try {
      return context.json(await service.createRateDraft(input.data, context.get("authPrincipal").userId), 201);
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.patch("/service-rates/:id", requireEditor, async (context) => {
    if (!service) return unavailable(context);
    const parameter = entityId(context);
    if ("response" in parameter) return parameter.response;
    const input = await parseBody(context, catalogRatePatchSchema);
    if ("response" in input) return input.response;
    try {
      return context.json(await service.updateRateDraft(parameter.id, input.data, context.get("authPrincipal").userId));
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.post("/service-rates/:id/approve", requireAdmin, async (context) => {
    if (!service) return unavailable(context);
    const parameter = entityId(context);
    if ("response" in parameter) return parameter.response;
    const input = await parseBody(context, catalogReasonSchema);
    if ("response" in input) return input.response;
    try {
      return context.json({ revision: await service.approveRateDraft(parameter.id, input.data.reason, context.get("authPrincipal").userId) });
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.post("/service-rates/:id/retire", requireAdmin, async (context) => {
    if (!service) return unavailable(context);
    const parameter = entityId(context);
    if ("response" in parameter) return parameter.response;
    const input = await parseBody(context, catalogReasonSchema);
    if ("response" in input) return input.response;
    try {
      await service.retireRateRevision(parameter.id, input.data.reason, context.get("authPrincipal").userId);
      return context.json({ retired: true });
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  return router;
}
