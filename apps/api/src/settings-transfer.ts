import { Hono, type Context, type MiddlewareHandler } from "hono";
import {
  settingsImportRequestSchema,
  type SettingsImportRequest,
} from "@brt/contracts";
import { SettingsTransferExportError, type SettingsTransferService } from "@brt/db";

const maxSettingsImportBytes = 5 * 1024 * 1024;

function failure(
  context: Context,
  status: 400 | 413 | 422 | 503,
  message: string,
  code: "INVALID_INPUT" | "SERVICE_UNAVAILABLE" = status === 503 ? "SERVICE_UNAVAILABLE" : "INVALID_INPUT",
) {
  const requestId = crypto.randomUUID();
  context.header("X-Request-Id", requestId);
  return context.json({ error: { code, message }, requestId }, status);
}

async function readBoundedJson(request: Request): Promise<unknown | "TOO_LARGE" | "INVALID_JSON"> {
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxSettingsImportBytes) return "TOO_LARGE";
  if (!request.body) return "INVALID_JSON";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxSettingsImportBytes) {
        await reader.cancel();
        return "TOO_LARGE";
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    try {
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown;
    } catch {
      return "INVALID_JSON";
    }
  } catch {
    return "INVALID_JSON";
  } finally {
    reader.releaseLock();
  }
}

async function parseImportRequest(context: Context): Promise<{ data: SettingsImportRequest } | { response: Response }> {
  const body = await readBoundedJson(context.req.raw);
  if (body === "TOO_LARGE") return { response: failure(context, 413, "Settings import exceeds the 5 MiB limit") };
  if (body === "INVALID_JSON") return { response: failure(context, 400, "Request body must be valid JSON") };
  const parsed = settingsImportRequestSchema.safeParse(body);
  return parsed.success
    ? { data: parsed.data }
    : { response: failure(context, 422, "Import payload is invalid or contains unsupported fields") };
}

export function createSettingsTransferRouter(
  service: SettingsTransferService | undefined,
  requireAdmin: MiddlewareHandler,
) {
  const router = new Hono();

  router.get("/export", requireAdmin, async (context) => {
    if (!service) return failure(context, 503, "Settings transfer is unavailable");
    try {
      const payload = await service.exportSnapshot(context.get("authPrincipal").userId);
      context.header("Content-Disposition", 'attachment; filename="brt-settings-v1.json"');
      return context.json(payload);
    } catch (error) {
      if (error instanceof SettingsTransferExportError) {
        return failure(context, 413, "Current settings exceed the supported export size. Export a smaller approved configuration set.");
      }
      return failure(context, 503, "Settings export is unavailable");
    }
  });

  router.post("/import/validate", requireAdmin, async (context) => {
    if (!service) return failure(context, 503, "Settings transfer is unavailable");
    const input = await parseImportRequest(context);
    if ("response" in input) return input.response;
    try {
      return context.json(await service.validateImport(input.data.payload));
    } catch {
      return failure(context, 503, "Settings validation is unavailable");
    }
  });

  router.post("/import/apply", requireAdmin, async (context) => {
    if (!service) return failure(context, 503, "Settings transfer is unavailable");
    const input = await parseImportRequest(context);
    if ("response" in input) return input.response;
    if (input.data.confirm !== true) return failure(context, 422, "Explicit confirmation is required to apply an import");
    try {
      const result = await service.applyImport(input.data.payload, context.get("authPrincipal").userId, input.data.confirm === true);
      return result.valid
        ? context.json(result)
        : context.json(result, 422);
    } catch {
      return failure(context, 503, "Settings import is unavailable");
    }
  });

  router.get("/audit", requireAdmin, async (context) => {
    if (!service) return failure(context, 503, "Audit is unavailable");
    const rawLimit = context.req.query("limit");
    const limit = rawLimit === undefined ? 50 : Number(rawLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) return failure(context, 422, "Audit limit must be between 1 and 200");
    try {
      return context.json({ items: await service.listAudit({ limit }) });
    } catch {
      return failure(context, 503, "Audit is unavailable");
    }
  });

  return router;
}
