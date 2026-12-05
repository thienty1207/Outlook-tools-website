import { Hono, type Context } from "hono";
import {
  bookingParseResponseSchema,
  bookingParserRequestSchema,
  quickCfmGenerateRequestSchema,
  quickCfmResponseSchema,
  type QuickCfmGenerateRequest,
  type QuickCfmIssue,
  type QuickCfmResponse,
  type QuickCfmWarning,
} from "@brt/contracts";
import {
  EmailTopicRenderError,
  buildQuickCfmValues,
  parseBookingLine,
  renderTemplate,
  renderTopicBody,
  resolveQuickCfmCode,
  validateSelectedPolicies,
  type EmailComposerTopic,
  type TemplateRenderInput,
} from "@brt/domain";
import type { CatalogServiceApi, KnowledgeBaseService, TemplateServiceApi } from "@brt/db";

const maxRequestBytes = 32 * 1024;
const maxBookingParseRequestBytes = 4 * 1024;

function failure(context: Context, status: 400 | 413 | 422 | 503, code: string, message: string) {
  const requestId = crypto.randomUUID();
  context.header("X-Request-Id", requestId);
  return context.json({ error: { code, message }, requestId }, status);
}

async function parseBookingLineRequest(context: Context) {
  const contentLength = Number(context.req.header("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > maxBookingParseRequestBytes) {
    return { response: failure(context, 413, "INVALID_INPUT", "Booking input is too large") };
  }
  const reader = context.req.raw.body?.getReader();
  if (!reader) return { response: failure(context, 400, "INVALID_INPUT", "Request body must be valid JSON") };
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  while (true) {
    let next: Awaited<ReturnType<typeof reader.read>>;
    try {
      next = await reader.read();
    } catch {
      return { response: failure(context, 400, "INVALID_INPUT", "Request body must be valid JSON") };
    }
    if (next.done) break;
    byteLength += next.value.byteLength;
    if (byteLength > maxBookingParseRequestBytes) {
      await reader.cancel();
      return { response: failure(context, 413, "INVALID_INPUT", "Booking input is too large") };
    }
    chunks.push(next.value);
  }
  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return { response: failure(context, 400, "INVALID_INPUT", "Request body must be valid JSON") };
  }
  const parsed = bookingParserRequestSchema.safeParse(value);
  return parsed.success
    ? { data: parsed.data }
    : { response: failure(context, 422, "INVALID_INPUT", "Check the booking line and selected property") };
}

function blocked(context: Context, issues: QuickCfmIssue[]) {
  const payload: QuickCfmResponse = {
    subject: "",
    html: "",
    text: "",
    missingFields: [],
    warnings: [],
    revisions: { template: null, paymentProfile: null, services: [], policies: [] },
    ready: false,
    issues,
  };
  return context.json(quickCfmResponseSchema.parse(payload), 422);
}

async function parseRequest(context: Context): Promise<{ data: QuickCfmGenerateRequest } | { response: Response }> {
  const contentLength = Number(context.req.header("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > maxRequestBytes) {
    return { response: failure(context, 413, "INVALID_INPUT", "Request body is too large") };
  }

  const reader = context.req.raw.body?.getReader();
  if (!reader) return { response: failure(context, 400, "INVALID_INPUT", "Request body must be valid JSON") };
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  while (true) {
    let next: Awaited<ReturnType<typeof reader.read>>;
    try {
      next = await reader.read();
    } catch {
      return { response: failure(context, 400, "INVALID_INPUT", "Request body must be valid JSON") };
    }
    if (next.done) break;
    byteLength += next.value.byteLength;
    if (byteLength > maxRequestBytes) {
      await reader.cancel();
      return { response: failure(context, 413, "INVALID_INPUT", "Request body is too large") };
    }
    chunks.push(next.value);
  }

  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return { response: failure(context, 400, "INVALID_INPUT", "Request body must be valid JSON") };
  }
  const booking = typeof value === "object" && value !== null && "booking" in value
    ? (value as { booking?: unknown }).booking
    : undefined;
  if (typeof booking === "object" && booking !== null && !Object.hasOwn(booking, "roomRateVnd")) {
    return { response: blocked(context, [issue("MISSING_REQUIRED_FIELD", "booking.roomRateVnd", "Enter the room rate confirmed by staff.")]) };
  }
  const parsed = quickCfmGenerateRequestSchema.safeParse(value);
  return parsed.success
    ? { data: parsed.data }
    : { response: failure(context, 422, "INVALID_INPUT", "Check the booking details and try again") };
}

function issue(code: QuickCfmIssue["code"], field: string, message: string): QuickCfmIssue {
  return { code, field, message, blocking: true };
}

function mapPolicyIssue(code: string): QuickCfmIssue["code"] {
  if (code === "MISSING_CONTEXT") return "POLICY_CONTEXT_MISSING";
  if (code === "POLICY_NOT_APPLICABLE") return "POLICY_NOT_APPLICABLE";
  if (code === "POLICY_CONFLICT") return "POLICY_CONFLICT";
  return "POLICY_INVALID";
}

export function createQuickCfmRouter(dependencies: {
  knowledgeBase: KnowledgeBaseService | undefined;
  catalog: CatalogServiceApi | undefined;
  templates: TemplateServiceApi | undefined;
  getActorId: (context: Context) => string;
  onInternalError?: (error: unknown) => void;
}) {
  const router = new Hono();

  router.post("/parse", async (context) => {
    if (!dependencies.catalog) return failure(context, 503, "SERVICE_UNAVAILABLE", "Booking parsing is unavailable");
    const request = await parseBookingLineRequest(context);
    if ("response" in request) return request.response;
    try {
      const dictionaries = await dependencies.catalog.listBookingDictionaries({
        propertyId: request.data.propertyId,
        locale: request.data.locale,
      });
      if (!dictionaries.propertyActive) {
        return context.json(bookingParseResponseSchema.parse({
          parsed: {
            bookingCode: null, guestName: null, adultCount: null, childCountUnder12: null,
            checkIn: null, checkOut: null, nights: null, roomCode: null, roomCount: null,
            roomRateVnd: null, totalAmountManual: null, services: [],
          },
          issues: [{
            code: "PROPERTY_UNAVAILABLE", field: "input",
            message: "Choose an active property before parsing booking details.", blocking: true,
          }],
          readyForReview: false,
        }));
      }
      const result = parseBookingLine(
        request.data.input,
        dictionaries.rooms,
        dictionaries.services,
        request.data.locale,
      );
      return context.json(bookingParseResponseSchema.parse(result));
    } catch (error) {
      dependencies.onInternalError?.(error);
      return failure(context, 503, "SERVICE_UNAVAILABLE", "Booking parsing is unavailable");
    }
  });

  router.post("/generate", async (context) => {
    if (!dependencies.knowledgeBase || !dependencies.catalog || !dependencies.templates) {
      return failure(context, 503, "SERVICE_UNAVAILABLE", "CFM generation is unavailable");
    }
    const parsed = await parseRequest(context);
    if ("response" in parsed) return parsed.response;
    const request = parsed.data;

    try {
      const properties = await dependencies.knowledgeBase.listProperties();
      const property = properties.find(({ id }) => id === request.propertyId);
      if (!property) return blocked(context, [issue("PROPERTY_UNAVAILABLE", "propertyId", "Choose an active property with approved CFM content.")]);

      const rooms = await dependencies.catalog.listRooms({ propertyId: request.propertyId, locale: request.locale });
      const roomResolution = resolveQuickCfmCode(request.booking.roomCode, rooms.items, "roomCode");
      const room = roomResolution.state === "resolved"
        ? rooms.items.find((candidate) => candidate.code === roomResolution.code)
        : undefined;
      const issues: QuickCfmIssue[] = [];
      if (roomResolution.state === "issue") issues.push(roomResolution.issue);
      if (!room && roomResolution.state === "resolved") issues.push(issue("UNKNOWN_ROOM", "roomCode", "Select an active room for this property."));

      const needsServices = request.booking.services.length > 0 || request.context.serviceCode !== undefined;
      const catalogServices = needsServices
        ? await dependencies.catalog.listServices({
          propertyId: request.propertyId,
          locale: request.locale,
          stayFrom: request.booking.checkIn,
          stayTo: request.booking.checkOut,
        })
        : { items: [] };
      const catalogServicesAtDate = needsServices
        ? await dependencies.catalog.listServices({
          propertyId: request.propertyId,
          locale: request.locale,
          asOf: request.asOf,
        })
        : { items: [] };
      const canonicalServices: Array<{
        code: string;
        label: string;
        amountVnd: string;
        unit: "PER_NIGHT" | "PER_PERSON" | "PER_STAY";
        rateId: string;
        revision: number;
        quantity: number | null | undefined;
      }> = [];
      const serviceRevisions: QuickCfmResponse["revisions"]["services"] = [];
      const warnings: QuickCfmWarning[] = [];
      const selectedCodes: string[] = [];

      for (const selected of request.booking.services) {
        const resolution = resolveQuickCfmCode(selected.code, catalogServices.items, "serviceCode");
        if (resolution.state === "issue") {
          issues.push({ ...resolution.issue, field: "services" });
          continue;
        }
        const service = catalogServices.items.find((candidate) => candidate.code === resolution.code);
        if (!service) {
          issues.push(issue("UNKNOWN_SERVICE", "services", "Select an active service for this property."));
          continue;
        }
        selectedCodes.push(service.code);
        if (service.rateState === "conflict") {
          issues.push(issue("SERVICE_RATE_CONFLICT", "services", "A single approved rate does not cover the full stay."));
          continue;
        }
        if (service.rateState !== "effective" || !service.rate) {
          issues.push(issue("SERVICE_RATE_UNAVAILABLE", "services", "No approved service rate covers the full stay."));
          continue;
        }
        const dateService = catalogServicesAtDate.items.find((candidate) => candidate.id === service.id);
        if (dateService?.rateState !== "effective" || !dateService.rate || dateService.rate.id !== service.rate.id) {
          issues.push(issue("SERVICE_RATE_DATE_MISMATCH", "services", "The selected date and entire stay must use the same approved service rate."));
          continue;
        }
        if (service.rate.effectiveTo === request.booking.checkOut) {
          warnings.push({ code: "RATE_ENDS_AT_CHECKOUT", field: "services", message: "This approved rate ends on the checkout date." });
        }
        canonicalServices.push({
          code: service.code,
          label: service.label,
          amountVnd: service.rate.amountVnd,
          unit: service.rate.unit,
          rateId: service.rate.id,
          revision: service.rate.revision,
          quantity: selected.quantity,
        });
        serviceRevisions.push({ code: service.code, id: service.rate.id, revision: service.rate.revision });
      }

      const duplicateCodes = new Set(selectedCodes.filter((code, index) => selectedCodes.indexOf(code) !== index));
      for (const code of duplicateCodes) {
        warnings.push({ code: "DUPLICATE_SERVICE_CODE", field: "services", message: `Service ${code} appears more than once; entries are kept separate.` });
      }

      let contextServiceCode: string | undefined;
      if (request.context.serviceCode) {
        const resolution = resolveQuickCfmCode(request.context.serviceCode, catalogServices.items, "serviceCode");
        if (resolution.state === "issue") issues.push({ ...resolution.issue, field: "context.serviceCode" });
        else {
          contextServiceCode = resolution.code;
          if (!canonicalServices.some((service) => service.code === contextServiceCode)) {
            issues.push(issue("SERVICE_CONTEXT_MISMATCH", "context.serviceCode", "Select a policy service that is included in this booking."));
          }
        }
      } else if (canonicalServices.length === 1) {
        contextServiceCode = canonicalServices[0]!.code;
      }

      const template = await dependencies.templates.getApprovedTemplate({
        propertyId: request.propertyId,
        kind: "CFM",
        locale: request.locale,
        variant: request.variant,
      });
      if (!template) issues.push(issue("TEMPLATE_UNAVAILABLE", "variant", "No approved CFM template is configured for this property and language."));

      const approved = await dependencies.knowledgeBase.listApprovedTopics({
        propertyId: request.propertyId,
        locale: request.locale,
        asOf: request.asOf,
        page: 1,
        limit: 100,
      });
      const approvedTopics = [...approved.items];
      const pageCount = Math.ceil(approved.total / approved.limit);
      for (let page = 2; page <= pageCount; page += 1) {
        const result = await dependencies.knowledgeBase.listApprovedTopics({
          propertyId: request.propertyId,
          locale: request.locale,
          asOf: request.asOf,
          page,
          limit: approved.limit,
        });
        approvedTopics.push(...result.items);
      }
      const approvedPolicies = approvedTopics.filter((topic) => topic.contentType === "POLICY");
      const topics: Array<{
        topicKey: string;
        revisionId: string;
        revision: number;
        label: string;
        contentType: "INFO" | "POLICY";
        body: string;
        conditions: unknown;
      }> = [];
      if (approvedPolicies.length === 0) {
        issues.push(issue("POLICY_UNAVAILABLE", "context.policyTopicKeys", "No approved policy is configured for this property and language."));
      } else if (request.context.policyTopicKeys.length === 0) {
        issues.push(issue("POLICY_UNAVAILABLE", "context.policyTopicKeys", "Select an approved policy that applies to this booking."));
      }
      for (const key of request.context.policyTopicKeys) {
        const topic = approvedPolicies.find((item) => item.topicKey === key);
        if (!topic) issues.push(issue("POLICY_UNAVAILABLE", "context.policyTopicKeys", "A selected approved policy is unavailable for this property and language."));
        else topics.push(topic);
      }

      if (issues.length > 0) return blocked(context, issues);
      const variables = {
        guestCount: request.booking.pax,
        propertyCode: property.code,
        roomCode: room!.code,
        serviceCode: contextServiceCode,
        bookingChannel: request.context.bookingChannel,
        paymentMethod: request.context.paymentMethod,
        childAge: request.context.childAge,
        checkIn: request.booking.checkIn,
        checkOut: request.booking.checkOut,
        serviceItems: canonicalServices.map((service, index) => ({
          serviceCodeId: catalogServices.items.find((candidate) => candidate.code === service.code)!.id,
          quantity: request.booking.services[index]?.quantity ?? undefined,
        })),
      };
      const composerTopics: EmailComposerTopic[] = topics.map(({ topicKey, contentType, body, conditions }) => ({ topicKey, contentType, body, conditions }));
      const policyIssues = validateSelectedPolicies(composerTopics, variables, request.booking.guestName);
      if (policyIssues.length > 0) {
        return blocked(context, policyIssues.map((policyIssue) => issue(
          mapPolicyIssue(policyIssue.code),
          policyIssue.fields[0] ?? "context.policyTopicKeys",
          policyIssue.code === "MISSING_CONTEXT"
            ? "Provide the context required by the selected policy."
            : "The selected policy is invalid, conflicts with another policy, or does not apply to this booking.",
        )));
      }

      const renderedPolicies = topics.map((topic) => `${topic.label}: ${renderTopicBody(topic.body, variables, request.booking.guestName)}`);
      const payment = await dependencies.templates.getApprovedPaymentProfile(request.propertyId, request.locale, request.asOf);
      const signature = await dependencies.templates.getSignature(context.get("authPrincipal")?.userId ?? "");
      if (!signature) warnings.push({ code: "SIGNATURE_NOT_CONFIGURED", field: "signature", message: "Add your signature before sending this CFM." });
      const paymentProfileText = payment
        ? Object.entries(payment.details).map(([key, value]) => `${key}: ${String(value)}`).join(" · ")
        : undefined;
      const signatureText = signature
        ? [signature.displayName, signature.title, signature.phone, signature.email, signature.body].filter((value): value is string => Boolean(value?.trim())).join("\n")
        : undefined;
      const values = buildQuickCfmValues(request, {
        propertyCode: property.code,
        roomLabel: room!.label,
        services: canonicalServices,
        policyText: renderedPolicies.length > 0 ? renderedPolicies.join("\n\n") : undefined,
        paymentProfileText,
        paymentProfileDetails: payment ? {
          ...(typeof payment.details.beneficiaryName === "string" ? { beneficiaryName: payment.details.beneficiaryName } : {}),
          ...(typeof payment.details.accountNo === "string" ? { accountNo: payment.details.accountNo } : {}),
          ...(typeof payment.details.bankName === "string" ? { bankName: payment.details.bankName } : {}),
          ...(typeof payment.details.details === "string" ? { details: payment.details.details } : {}),
        } : undefined,
        signatureText,
      });
      const rendered = renderTemplate({
        subjectTemplate: template!.subjectTemplate,
        bodyTemplate: template!.bodyTemplate,
        requiredFields: template!.requiredFields as TemplateRenderInput["requiredFields"],
        values,
      });
      const result: QuickCfmResponse = {
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        missingFields: [...new Set([...rendered.missingFields, ...rendered.requiredMissingFields])],
        warnings,
        revisions: {
          template: { id: template!.id, revision: template!.revision },
          paymentProfile: payment ? { id: payment.id, revision: payment.revision } : null,
          services: serviceRevisions,
          policies: topics.map((topic) => ({ topicKey: topic.topicKey, id: topic.revisionId, revision: topic.revision })),
        },
        ready: rendered.ready,
        issues: [],
      };
      const checked = quickCfmResponseSchema.parse(result);
      if (checked.ready) {
        await dependencies.templates.recordCfmGeneration(template!.id, template!.revision, dependencies.getActorId(context));
      }
      return context.json(checked);
    } catch (error) {
      if (error instanceof EmailTopicRenderError) {
        return blocked(context, [issue("POLICY_INVALID", "context.policyTopicKeys", "A selected policy could not be safely rendered.")]);
      }
      dependencies.onInternalError?.(error);
      return failure(context, 503, "SERVICE_UNAVAILABLE", "CFM generation is unavailable");
    }
  });

  return router;
}
