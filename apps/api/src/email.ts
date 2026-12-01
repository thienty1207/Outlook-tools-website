import { Hono, type Context, type MiddlewareHandler } from "hono";
import {
  emailFavoriteCreateSchema,
  emailFavoriteListQuerySchema,
  emailGenerateRequestSchema,
  type EmailGenerateRequest,
  type ParsedEmailGenerationVariables,
} from "@brt/contracts";
import {
  EmailFavoritesError,
  type EmailFavoriteMetadata,
  type EmailFavoritesService,
  type KnowledgeBaseService,
  type CatalogServiceApi,
  type TemplateServiceApi,
} from "@brt/db";
import {
  EmailTopicRenderError,
  canonicalizeTopicKeys,
  renderTemplate,
  renderTopicBody,
  validateSelectedPolicies,
  type EmailComposerIssue,
  type EmailComposerTopic,
  type TemplateRenderInput,
} from "@brt/domain";

type Schema<T> = { safeParse(value: unknown): { success: true; data: T } | { success: false } };
type EmailIssueCode = EmailComposerIssue["code"]
  | "PROPERTY_UNAVAILABLE"
  | "TOPIC_UNAVAILABLE"
  | "EMAIL_TEMPLATE_UNAVAILABLE"
  | "CATALOG_RATE_UNAVAILABLE"
  | "CONTEXT_VALUE_UNAVAILABLE"
  | "REQUIRED_TEMPLATE_CONTEXT";
type EmailIssue = { code: EmailIssueCode; topicKeys: string[]; fields: string[] };
type RevisionListItem = { id: string; revision: number };

const maxRequestBytes = 32 * 1024;
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function failure(
  context: Context,
  status: 400 | 403 | 404 | 409 | 413 | 422 | 503,
  code: "INVALID_INPUT" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT" | "SERVICE_UNAVAILABLE",
  message: string,
) {
  const requestId = crypto.randomUUID();
  context.header("X-Request-Id", requestId);
  return context.json({ error: { code, message }, requestId }, status);
}

function responseId(context: Context): string {
  const requestId = crypto.randomUUID();
  context.header("X-Request-Id", requestId);
  return requestId;
}

function schemaFailure(context: Context) {
  return failure(context, 422, "INVALID_INPUT", "Check the email details and try again");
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
  if (raw.byteLength > maxRequestBytes) {
    return { response: failure(context, 413, "INVALID_INPUT", "Request body is too large") };
  }
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
  } catch {
    return { response: failure(context, 400, "INVALID_INPUT", "Request body must be valid JSON") };
  }
  const parsed = schema.safeParse(value);
  return parsed.success ? { data: parsed.data } : { response: schemaFailure(context) };
}

function blockedDraft() {
  return {
    subject: "",
    html: "",
    text: "",
    missingFields: [] as string[],
    warnings: [] as string[],
    revisions: { template: null as RevisionListItem | null, topics: [] as Array<RevisionListItem & { topicKey: string }>, services: [] as RevisionListItem[] },
    ready: false,
  };
}

function blocked(context: Context, issues: EmailIssue[]) {
  const requestId = responseId(context);
  return context.json({ draft: blockedDraft(), issues, requestId }, 422);
}

async function selectedApprovedTopics(
  service: KnowledgeBaseService,
  query: { propertyId: string; locale: "vi" | "en"; asOf: string },
  topicKeys: string[],
) {
  const found = new Map<string, Array<Awaited<ReturnType<KnowledgeBaseService["listApprovedTopics"]>>["items"][number]>>();
  const pageSize = 100;
  let page = 1;
  let pageCount = 1;
  while (page <= pageCount) {
    const result = await service.listApprovedTopics({ ...query, page, limit: pageSize });
    pageCount = Math.max(1, Math.ceil(result.total / result.limit));
    for (const topic of result.items) {
      if (!topicKeys.includes(topic.topicKey)) continue;
      const current = found.get(topic.topicKey) ?? [];
      current.push(topic);
      found.set(topic.topicKey, current);
    }
    if (topicKeys.every((key) => (found.get(key)?.length ?? 0) > 0)) break;
    page += 1;
  }
  return topicKeys.map((key) => {
    const matches = found.get(key) ?? [];
    return matches.length === 1 ? matches[0] : undefined;
  });
}

function toComposerTopic(topic: Awaited<ReturnType<KnowledgeBaseService["listApprovedTopics"]>>["items"][number]): EmailComposerTopic {
  return {
    topicKey: topic.topicKey,
    contentType: topic.contentType,
    body: topic.body,
    conditions: topic.conditions,
  };
}

async function generateEmail(
  context: Context,
  input: EmailGenerateRequest,
  dependencies: {
    knowledgeBase: KnowledgeBaseService;
    catalog: CatalogServiceApi;
    templates: TemplateServiceApi;
  },
) {
  const topicKeys = canonicalizeTopicKeys(input.topicKeys);
  const issues: EmailIssue[] = [];
  const properties = await dependencies.knowledgeBase.listProperties();
  const property = properties.find((item) => item.id === input.propertyId);
  if (!property) issues.push({ code: "PROPERTY_UNAVAILABLE", topicKeys: [], fields: ["propertyId"] });

  const topicRows = await selectedApprovedTopics(dependencies.knowledgeBase, {
    propertyId: input.propertyId,
    locale: input.locale,
    asOf: input.asOf,
  }, topicKeys);
  const topics = topicRows.filter((topic): topic is NonNullable<typeof topic> => topic !== undefined);
  for (const [index, topic] of topicRows.entries()) {
    if (!topic) issues.push({ code: "TOPIC_UNAVAILABLE", topicKeys: [topicKeys[index]!], fields: [] });
  }

  const template = await dependencies.templates.getApprovedTemplate({
    propertyId: input.propertyId,
    kind: "EMAIL",
    locale: input.locale,
  });
  if (!template) issues.push({ code: "EMAIL_TEMPLATE_UNAVAILABLE", topicKeys: [], fields: ["template"] });
  if (issues.length > 0 || !property || !template || topics.length !== topicKeys.length) return blocked(context, issues);

  let variables: ParsedEmailGenerationVariables = { ...input.variables, serviceItems: input.variables.serviceItems ?? [] };
  if (variables.propertyCode !== undefined && variables.propertyCode !== property.code) {
    issues.push({ code: "CONTEXT_VALUE_UNAVAILABLE", topicKeys: [], fields: ["propertyCode"] });
  }
  variables = { ...variables, propertyCode: property.code };

  let serviceItems: Array<{ code: string; label: string; amountVnd: string; unit: string; revision: RevisionListItem; quantity?: number }> = [];
  let catalogServices: Awaited<ReturnType<CatalogServiceApi["listServices"]>>["items"] | undefined;
  if (variables.serviceItems.length > 0 || variables.serviceCode !== undefined) {
    catalogServices = (await dependencies.catalog.listServices({
      propertyId: input.propertyId,
      locale: input.locale,
      asOf: input.asOf,
    })).items;
  }
  if (variables.serviceCode !== undefined && catalogServices) {
    const exactService = catalogServices.find((service) => service.code === variables.serviceCode);
    if (!exactService) issues.push({ code: "CONTEXT_VALUE_UNAVAILABLE", topicKeys: [], fields: ["serviceCode"] });
    else variables = { ...variables, serviceCode: exactService.code };
  }
  if (variables.roomCode !== undefined) {
    const rooms = await dependencies.catalog.listRooms({ propertyId: input.propertyId, locale: input.locale });
    const exactRoom = rooms.items.find((room) => room.code === variables.roomCode);
    if (!exactRoom) issues.push({ code: "CONTEXT_VALUE_UNAVAILABLE", topicKeys: [], fields: ["roomCode"] });
    else variables = { ...variables, roomCode: exactRoom.code };
  }
  if (variables.serviceItems.length > 0) {
    const items = variables.serviceItems.map((selection) => {
      const service = catalogServices?.find((candidate) => candidate.id === selection.serviceCodeId);
      if (!service || service.rateState !== "effective" || !service.rate) return undefined;
      return {
        code: service.code,
        label: service.label,
        amountVnd: service.rate.amountVnd,
        unit: service.rate.unit,
        revision: { id: service.rate.id, revision: service.rate.revision },
        quantity: selection.quantity,
      };
    });
    if (items.some((item) => item === undefined)) {
      issues.push({ code: "CATALOG_RATE_UNAVAILABLE", topicKeys: [], fields: ["serviceItems"] });
    } else {
      serviceItems = items as typeof serviceItems;
      if (serviceItems.length === 1 && variables.serviceCode === undefined) {
        variables = { ...variables, serviceCode: serviceItems[0]!.code };
      }
    }
  }
  if (issues.length > 0) return blocked(context, issues);

  const composerTopics = topics.map(toComposerTopic);
  const policyIssues = validateSelectedPolicies(composerTopics, variables, input.guestName);
  if (policyIssues.length > 0) return blocked(context, policyIssues);

  let topicText: string;
  try {
    topicText = topics.map((topic) => `${topic.label}: ${renderTopicBody(topic.body, variables, input.guestName)}`).join("\n\n");
  } catch (error) {
    if (error instanceof EmailTopicRenderError) {
      const issue: EmailIssue = {
        code: error.code,
        topicKeys: error.field ? topicKeys : [],
        fields: error.field ? [error.field] : [],
      };
      return blocked(context, [issue]);
    }
    throw error;
  }

  const renderValues: TemplateRenderInput["values"] = {
    guestName: input.guestName,
    bookingPolicy: topicText,
  };
  if (variables.guestCount !== undefined) renderValues.pax = String(variables.guestCount);
  if (variables.checkIn) renderValues.checkIn = variables.checkIn;
  if (variables.checkOut) renderValues.checkOut = variables.checkOut;
  if (variables.checkIn && variables.checkOut) {
    const checkIn = new Date(`${variables.checkIn}T00:00:00.000Z`).getTime();
    const checkOut = new Date(`${variables.checkOut}T00:00:00.000Z`).getTime();
    renderValues.nights = String((checkOut - checkIn) / 86_400_000);
  }
  if (serviceItems.length > 0) {
    renderValues.services = serviceItems.map((item) => {
      const quantity = item.quantity === undefined ? "" : ` · quantity ${item.quantity}`;
      return `${item.label} — ${item.amountVnd} VND / ${item.unit}${quantity}`;
    }).join("; ");
  }
  const signature = await dependencies.templates.getSignature(context.get("authPrincipal").userId);
  if (signature) {
    renderValues.signature = [signature.displayName, signature.title, signature.phone, signature.email, signature.body]
      .filter((value): value is string => Boolean(value?.trim())).join("\n");
  }

  const rendered = renderTemplate({
    subjectTemplate: template.subjectTemplate,
    bodyTemplate: template.bodyTemplate,
    requiredFields: template.requiredFields as TemplateRenderInput["requiredFields"],
    values: renderValues,
  });
  if (!rendered.ready) {
    return blocked(context, [{ code: "REQUIRED_TEMPLATE_CONTEXT", topicKeys: [], fields: rendered.requiredMissingFields }]);
  }

  const requestId = responseId(context);
  return context.json({
    draft: {
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      missingFields: rendered.missingFields,
      warnings: signature ? [] : ["SIGNATURE_NOT_CONFIGURED"],
      revisions: {
        template: { id: template.id, revision: template.revision },
        topics: topics.map((topic) => ({ id: topic.revisionId, revision: topic.revision, topicKey: topic.topicKey })),
        services: serviceItems.map((item) => item.revision),
      },
      ready: true,
    },
    issues: [],
    requestId,
  });
}

export function createEmailComposerRouter(dependencies: {
  knowledgeBase?: KnowledgeBaseService;
  catalog?: CatalogServiceApi;
  templates?: TemplateServiceApi;
}) {
  const router = new Hono();
  router.post("/generate", async (context) => {
    if (!dependencies.knowledgeBase || !dependencies.catalog || !dependencies.templates) {
      return failure(context, 503, "SERVICE_UNAVAILABLE", "Email generation is unavailable");
    }
    const input = await parseBody(context, emailGenerateRequestSchema);
    if ("response" in input) return input.response;
    try {
      return await generateEmail(context, input.data, {
        knowledgeBase: dependencies.knowledgeBase,
        catalog: dependencies.catalog,
        templates: dependencies.templates,
      });
    } catch {
      return failure(context, 503, "SERVICE_UNAVAILABLE", "Email generation is unavailable");
    }
  });
  return router;
}

function favoritesFailure(context: Context, error: unknown) {
  if (error instanceof EmailFavoritesError) {
    if (error.code === "NOT_FOUND") return failure(context, 404, "NOT_FOUND", "Favorite not found");
    if (error.code === "CONFLICT") return failure(context, 409, "CONFLICT", "Favorite conflicts with an existing selection");
    if (error.code === "INVALID_INPUT") return schemaFailure(context);
  }
  return failure(context, 503, "SERVICE_UNAVAILABLE", "Favorites are unavailable");
}

function isFavoriteMetadata(value: EmailFavoriteMetadata): EmailFavoriteMetadata {
  return value;
}

export function createEmailFavoritesRouter(service: EmailFavoritesService | undefined, requireOwner: MiddlewareHandler) {
  const router = new Hono();

  router.get("/favorites", async (context) => {
    if (!service) return failure(context, 503, "SERVICE_UNAVAILABLE", "Favorites are unavailable");
    const query = emailFavoriteListQuerySchema.safeParse(context.req.query());
    if (!query.success) return schemaFailure(context);
    try {
      const ownerId = context.get("authPrincipal").userId;
      const items = await service.listFavorites(ownerId, query.data);
      return context.json({ items: items.map(isFavoriteMetadata) });
    } catch (error) {
      return favoritesFailure(context, error);
    }
  });

  router.post("/favorites", async (context) => {
    if (!service) return failure(context, 503, "SERVICE_UNAVAILABLE", "Favorites are unavailable");
    const input = await parseBody(context, emailFavoriteCreateSchema);
    if ("response" in input) return input.response;
    try {
      const item = await service.createFavorite(context.get("authPrincipal").userId, input.data);
      return context.json({ item: isFavoriteMetadata(item) }, 201);
    } catch (error) {
      return favoritesFailure(context, error);
    }
  });

  router.delete("/favorites/:id", requireOwner, async (context) => {
    if (!service) return failure(context, 503, "SERVICE_UNAVAILABLE", "Favorites are unavailable");
    const id = context.req.param("id") ?? "";
    if (!idPattern.test(id)) return schemaFailure(context);
    try {
      const removed = await service.deleteFavorite(id, context.get("authPrincipal").userId);
      return removed ? context.body(null, 204) : failure(context, 404, "NOT_FOUND", "Favorite not found");
    } catch (error) {
      return favoritesFailure(context, error);
    }
  });

  return router;
}
