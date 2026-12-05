import { Hono, type Context, type MiddlewareHandler } from "hono";
import {
  paymentProfileCreateSchema,
  paymentProfileListQuerySchema,
  paymentProfilePatchSchema,
  signatureWriteSchema,
  templateAdminListQuerySchema,
  templateApprovalReasonSchema,
  templateRenderRequestSchema,
  templateScopeSchema,
  templateTemplateCreateSchema,
  templateTemplatePatchSchema,
} from "@brt/contracts";
import { TemplatesError, type TemplateServiceApi } from "@brt/db";
import { deriveNights, formatTemplateDate, formatVndAmount, renderTemplate, type TemplateRenderInput } from "@brt/domain";
import type { CatalogServiceApi, KnowledgeBaseService } from "@brt/db";

type Schema<T> = { safeParse(value: unknown): { success: true; data: T } | { success: false } };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const maxRequestBytes = 64 * 1024;

function failure(
  context: Context,
  status: 400 | 401 | 403 | 404 | 409 | 413 | 422 | 503,
  code: "INVALID_INPUT" | "UNAUTHENTICATED" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT" | "UNCONFIGURED" | "SERVICE_UNAVAILABLE",
  message: string,
) {
  const requestId = crypto.randomUUID();
  context.header("X-Request-Id", requestId);
  return context.json({ error: { code, message }, requestId }, status);
}

function schemaFailure(context: Context) {
  return failure(context, 422, "INVALID_INPUT", "Check the template details and try again");
}

function serviceFailure(context: Context, error: unknown) {
  if (error instanceof TemplatesError) {
    if (error.code === "NOT_FOUND") return failure(context, 404, "NOT_FOUND", "Template record not found");
    if (error.code === "CONFLICT") return failure(context, 409, "CONFLICT", "The requested revision conflicts with existing records");
    if (error.code === "INVALID_INPUT") return schemaFailure(context);
  }
  return failure(context, 503, "SERVICE_UNAVAILABLE", "Templates are unavailable");
}

async function parseBody<T>(context: Context, schema: Schema<T>): Promise<{ data: T } | { response: Response }> {
  const contentLength = Number(context.req.header("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > maxRequestBytes) {
    return { response: failure(context, 413, "INVALID_INPUT", "Request body is too large") };
  }
  let raw: ArrayBuffer;
  try {
    raw = await context.req.raw.arrayBuffer();
  } catch {
    return { response: failure(context, 400, "INVALID_INPUT", "Request body must be valid JSON") };
  }
  if (raw.byteLength > maxRequestBytes) return { response: failure(context, 413, "INVALID_INPUT", "Request body is too large") };
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return { response: failure(context, 400, "INVALID_INPUT", "Request body must be valid JSON") };
  }
  const parsed = schema.safeParse(value);
  return parsed.success ? { data: parsed.data } : { response: schemaFailure(context) };
}

function query<T>(context: Context, schema: Schema<T>) {
  const parsed = schema.safeParse(context.req.query());
  return parsed.success ? { data: parsed.data } : { response: schemaFailure(context) };
}

function idParam(context: Context) {
  const id = context.req.param("id") ?? "";
  return uuidPattern.test(id) ? id : null;
}

export function createTemplatesPublicRouter(
  service: TemplateServiceApi | undefined,
  catalog: CatalogServiceApi | undefined,
  knowledgeBase: KnowledgeBaseService | undefined,
) {
  const router = new Hono();

  router.get("/", async (context) => {
    if (!service) return failure(context, 503, "SERVICE_UNAVAILABLE", "Templates are unavailable");
    const input = query(context, templateScopeSchema);
    if ("response" in input) return input.response;
    try {
      const item = await service.getApprovedTemplate(input.data);
      return context.json({ item, configured: item !== null });
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.post("/render", async (context) => {
    if (!service) return failure(context, 503, "SERVICE_UNAVAILABLE", "Templates are unavailable");
    const parsed = await parseBody(context, templateRenderRequestSchema);
    if ("response" in parsed) return parsed.response;
    try {
      const request = parsed.data;
      const template = await service.getApprovedTemplate(request);
      if (!template) return failure(context, 404, "UNCONFIGURED", "No approved template is configured for this selection");

      const values: TemplateRenderInput["values"] = {};
      for (const field of ["guestName", "confirmationNo", "invoiceInfo", "specialRequest"] as const) {
        const value = request[field];
        if (value !== undefined) values[field] = value;
      }
      if (request.totalAmountManual !== undefined) values.totalAmountManual = formatVndAmount(request.totalAmountManual);
      if (request.roomRateVnd !== undefined) values.roomRateVnd = formatVndAmount(request.roomRateVnd);
      if (request.pax !== undefined) values.pax = String(request.pax);
      if (request.adultCount !== undefined) values.adultCount = String(request.adultCount);
      if (request.childCountUnder12 !== undefined) values.childCountUnder12 = String(request.childCountUnder12);
      if (request.roomCount !== undefined) values.roomCount = String(request.roomCount);
      if (request.checkIn && request.checkOut) {
        values.checkIn = formatTemplateDate(request.checkIn, request.locale);
        values.checkOut = formatTemplateDate(request.checkOut, request.locale);
        values.nights = String(deriveNights(request.checkIn, request.checkOut));
      }

      if (request.roomTypeId && catalog) {
        const rooms = await catalog.listRooms({ propertyId: request.propertyId, locale: request.locale });
        const room = rooms.items.find((item) => item.id === request.roomTypeId);
        if (room) values.roomLabel = room.label;
      }

      const serviceRevisions: Array<{ id: string; revision: number }> = [];
      if (request.serviceItems.length > 0 && catalog) {
        const rateScope = request.checkIn && request.checkOut
          ? { stayFrom: request.checkIn, stayTo: request.checkOut }
          : { asOf: request.asOf };
        const services = await catalog.listServices({
          propertyId: request.propertyId,
          locale: request.locale,
          ...rateScope,
        });
        const selected = request.serviceItems.map((selection) => {
          const match = services.items.find((item) => item.id === selection.serviceCodeId && item.rateState === "effective" && item.rate);
          if (!match?.rate) return null;
          serviceRevisions.push({ id: match.rate.id, revision: match.rate.revision });
          const quantity = selection.quantity === undefined ? "" : ` · quantity ${selection.quantity}`;
          return `${match.label} — ${formatVndAmount(match.rate.amountVnd)} VND / ${match.rate.unit}${quantity}`;
        });
        if (selected.every((item): item is string => item !== null)) values.services = selected.join("; ");
      }

      const policyRevisions: Array<{ id: string; revision: number }> = [];
      if (request.policyTopicKeys.length > 0 && knowledgeBase) {
        const approved = await knowledgeBase.listApprovedTopics({
          propertyId: request.propertyId,
          locale: request.locale,
          asOf: request.asOf,
          page: 1,
          limit: 100,
        });
        const selected = request.policyTopicKeys.map((topicKey) => approved.items.find((item) => item.topicKey === topicKey && item.contentType === "POLICY"));
        if (selected.every((item) => item !== undefined)) {
          values.bookingPolicy = selected.map((item) => `${item!.label}: ${item!.body}`).join("\n");
          for (const item of selected) policyRevisions.push({ id: item!.revisionId, revision: item!.revision });
        }
      }

      const payment = await service.getApprovedPaymentProfile(request.propertyId, request.locale, request.asOf);
      if (payment) {
        values.paymentProfile = Object.entries(payment.details).map(([key, value]) => `${key}: ${String(value)}`).join(" · ");
        if (typeof payment.details.beneficiaryName === "string") values.paymentBeneficiaryName = payment.details.beneficiaryName;
        if (typeof payment.details.accountNo === "string") values.paymentAccountNo = payment.details.accountNo;
        if (typeof payment.details.bankName === "string") values.paymentBankName = payment.details.bankName;
      }
      const signature = await service.getSignature(context.get("authPrincipal").userId);
      if (signature) {
        values.signature = [signature.displayName, signature.title, signature.phone, signature.email, signature.body]
          .filter((value): value is string => Boolean(value?.trim())).join("\n");
      }

      const rendered = renderTemplate({
        subjectTemplate: template.subjectTemplate,
        bodyTemplate: template.bodyTemplate,
        requiredFields: template.requiredFields as TemplateRenderInput["requiredFields"],
        values,
      });
      return context.json({
        ...rendered,
        revisions: {
          template: { id: template.id, revision: template.revision },
          paymentProfile: payment ? { id: payment.id, revision: payment.revision } : null,
          services: serviceRevisions,
          policies: policyRevisions,
        },
      });
    } catch (error) {
      if (error instanceof Error && error.name === "TemplateRenderError") return schemaFailure(context);
      return serviceFailure(context, error);
    }
  });

  return router;
}

export function createTemplatesAdminRouter(
  service: TemplateServiceApi | undefined,
  requireAdmin: MiddlewareHandler,
) {
  const router = new Hono();

  router.get("/", requireAdmin, async (context) => {
    if (!service) return failure(context, 503, "SERVICE_UNAVAILABLE", "Templates are unavailable");
    const input = query(context, templateAdminListQuerySchema);
    if ("response" in input) return input.response;
    try {
      return context.json(await service.listAdminTemplates(input.data));
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.post("/", requireAdmin, async (context) => {
    if (!service) return failure(context, 503, "SERVICE_UNAVAILABLE", "Templates are unavailable");
    const input = await parseBody(context, templateTemplateCreateSchema);
    if ("response" in input) return input.response;
    try {
      const item = await service.createTemplateDraft(input.data, context.get("authPrincipal").userId);
      return context.json({ item }, 201);
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.patch("/:id", requireAdmin, async (context) => {
    if (!service) return failure(context, 503, "SERVICE_UNAVAILABLE", "Templates are unavailable");
    const id = idParam(context);
    if (!id) return schemaFailure(context);
    const input = await parseBody(context, templateTemplatePatchSchema);
    if ("response" in input) return input.response;
    try {
      const item = await service.updateTemplateDraft(id, input.data, context.get("authPrincipal").userId);
      return context.json({ item });
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.post("/:id/approve", requireAdmin, async (context) => {
    if (!service) return failure(context, 503, "SERVICE_UNAVAILABLE", "Templates are unavailable");
    const id = idParam(context);
    if (!id) return schemaFailure(context);
    const input = await parseBody(context, templateApprovalReasonSchema);
    if ("response" in input) return input.response;
    try {
      const item = await service.approveTemplateDraft(id, context.get("authPrincipal").userId, input.data.reason);
      return context.json({ item });
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.post("/:id/retire", requireAdmin, async (context) => {
    if (!service) return failure(context, 503, "SERVICE_UNAVAILABLE", "Templates are unavailable");
    const id = idParam(context);
    if (!id) return schemaFailure(context);
    const input = await parseBody(context, templateApprovalReasonSchema);
    if ("response" in input) return input.response;
    try {
      await service.retireTemplateRevision(id, context.get("authPrincipal").userId, input.data.reason);
      return context.json({ retired: true });
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  return router;
}

export function createPaymentProfilesAdminRouter(service: TemplateServiceApi | undefined, requireAdmin: MiddlewareHandler) {
  const router = new Hono();

  router.get("/", requireAdmin, async (context) => {
    if (!service) return failure(context, 503, "SERVICE_UNAVAILABLE", "Payment profiles are unavailable");
    const input = query(context, paymentProfileListQuerySchema);
    if ("response" in input) return input.response;
    try {
      return context.json(await service.listPaymentProfiles(input.data));
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.post("/", requireAdmin, async (context) => {
    if (!service) return failure(context, 503, "SERVICE_UNAVAILABLE", "Payment profiles are unavailable");
    const input = await parseBody(context, paymentProfileCreateSchema);
    if ("response" in input) return input.response;
    try {
      const item = await service.createPaymentProfileDraft(input.data, context.get("authPrincipal").userId);
      return context.json({ item }, 201);
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.patch("/:id", requireAdmin, async (context) => {
    if (!service) return failure(context, 503, "SERVICE_UNAVAILABLE", "Payment profiles are unavailable");
    const id = idParam(context);
    if (!id) return schemaFailure(context);
    const input = await parseBody(context, paymentProfilePatchSchema);
    if ("response" in input) return input.response;
    try {
      const item = await service.updatePaymentProfileDraft(id, input.data, context.get("authPrincipal").userId);
      return context.json({ item });
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.post("/:id/approve", requireAdmin, async (context) => {
    if (!service) return failure(context, 503, "SERVICE_UNAVAILABLE", "Payment profiles are unavailable");
    const id = idParam(context);
    if (!id) return schemaFailure(context);
    const input = await parseBody(context, templateApprovalReasonSchema);
    if ("response" in input) return input.response;
    try {
      const item = await service.approvePaymentProfileDraft(id, context.get("authPrincipal").userId, input.data.reason);
      return context.json({ item });
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  router.post("/:id/retire", requireAdmin, async (context) => {
    if (!service) return failure(context, 503, "SERVICE_UNAVAILABLE", "Payment profiles are unavailable");
    const id = idParam(context);
    if (!id) return schemaFailure(context);
    const input = await parseBody(context, templateApprovalReasonSchema);
    if ("response" in input) return input.response;
    try {
      await service.retirePaymentProfile(id, context.get("authPrincipal").userId, input.data.reason);
      return context.json({ retired: true });
    } catch (error) {
      return serviceFailure(context, error);
    }
  });

  return router;
}

export function createSignatureRouter(service: TemplateServiceApi | undefined, requireOwner: MiddlewareHandler) {
  const router = new Hono();

  router.get("/signature", requireOwner, async (context) => {
    if (!service) return failure(context, 503, "SERVICE_UNAVAILABLE", "Signatures are unavailable");
    try {
      const item = await service.getSignature(context.get("authPrincipal").userId);
      return context.json({ item });
    } catch {
      return failure(context, 503, "SERVICE_UNAVAILABLE", "Signatures are unavailable");
    }
  });

  router.put("/signature", requireOwner, async (context) => {
    if (!service) return failure(context, 503, "SERVICE_UNAVAILABLE", "Signatures are unavailable");
    const input = await parseBody(context, signatureWriteSchema);
    if ("response" in input) return input.response;
    try {
      const item = await service.saveSignature(context.get("authPrincipal").userId, input.data);
      return context.json({ item });
    } catch {
      return failure(context, 503, "SERVICE_UNAVAILABLE", "Signatures are unavailable");
    }
  });

  return router;
}
