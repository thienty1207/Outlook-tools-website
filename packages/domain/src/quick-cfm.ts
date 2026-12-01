import type { QuickCfmGenerateRequest } from "@brt/contracts";
import type { TemplateField } from "@brt/contracts";
import { normalizeAlias } from "./knowledge-base";
import { deriveNights } from "./templates";

export interface QuickCfmCodeCandidate {
  code: string;
  aliases: string[];
}

export type QuickCfmCodeResolution =
  | { state: "resolved"; code: string }
  | {
    state: "issue";
    issue: {
      code: "UNKNOWN_ROOM" | "AMBIGUOUS_ROOM" | "UNKNOWN_SERVICE" | "AMBIGUOUS_SERVICE";
      field: "roomCode" | "serviceCode";
      message: string;
      blocking: true;
    };
  };

export interface QuickCfmResolvedService {
  code: string;
  label: string;
  amountVnd: string;
  unit: "PER_NIGHT" | "PER_PERSON" | "PER_STAY";
  rateId: string;
  revision: number;
  quantity: number | null | undefined;
}

export interface QuickCfmCanonicalData {
  propertyCode: string;
  roomLabel: string;
  services: QuickCfmResolvedService[];
  policyText?: string;
  paymentProfileText?: string;
  signatureText?: string;
}

export function resolveQuickCfmCode(
  token: string,
  candidates: QuickCfmCodeCandidate[],
  field: "roomCode" | "serviceCode",
): QuickCfmCodeResolution {
  const normalized = normalizeAlias(token);
  const matches = candidates.filter((candidate) =>
    normalizeAlias(candidate.code) === normalized
    || candidate.aliases.some((alias) => normalizeAlias(alias) === normalized),
  );
  if (matches.length === 0) {
    return {
      state: "issue",
      issue: {
        code: field === "roomCode" ? "UNKNOWN_ROOM" : "UNKNOWN_SERVICE",
        field,
        message: field === "roomCode" ? "Select an active room for this property." : "Select an active service for this property.",
        blocking: true,
      },
    };
  }
  if (matches.length > 1) {
    return {
      state: "issue",
      issue: {
        code: field === "roomCode" ? "AMBIGUOUS_ROOM" : "AMBIGUOUS_SERVICE",
        field,
        message: field === "roomCode" ? "The room code matches more than one active room." : "The service code matches more than one active service.",
        blocking: true,
      },
    };
  }
  return { state: "resolved", code: matches[0]!.code };
}

export function buildQuickCfmValues(
  request: QuickCfmGenerateRequest,
  canonical: QuickCfmCanonicalData,
): Partial<Record<TemplateField, string>> {
  const { booking } = request;
  const values: Partial<Record<TemplateField, string>> = {
    guestName: booking.guestName,
    checkIn: booking.checkIn,
    checkOut: booking.checkOut,
    nights: String(deriveNights(booking.checkIn, booking.checkOut)),
    roomLabel: canonical.roomLabel,
    roomRateVnd: booking.roomRateVnd,
  };

  if (booking.confirmationNo !== undefined) values.confirmationNo = booking.confirmationNo;
  if (booking.pax !== undefined) values.pax = String(booking.pax);
  if (booking.roomCount !== undefined && booking.roomCount !== null) values.roomCount = String(booking.roomCount);
  if (booking.totalAmountManual !== undefined) values.totalAmountManual = booking.totalAmountManual;
  if (booking.invoiceInfo !== undefined) values.invoiceInfo = booking.invoiceInfo;
  if (canonical.services.length > 0) {
    values.services = canonical.services.map((service) => {
      const quantity = service.quantity === undefined || service.quantity === null
        ? ""
        : ` · quantity ${service.quantity}`;
      return `${service.label} — ${service.amountVnd} VND / ${service.unit}${quantity}`;
    }).join("; ");
  }
  if (canonical.policyText !== undefined) values.bookingPolicy = canonical.policyText;
  if (canonical.paymentProfileText !== undefined) values.paymentProfile = canonical.paymentProfileText;
  if (canonical.signatureText !== undefined) values.signature = canonical.signatureText;
  return values;
}
