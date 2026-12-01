import type { CatalogRateListQuery, CatalogServiceListQuery } from "@brt/contracts";

export interface CatalogRateCandidate {
  id: string;
  revision: number;
  amountVnd: string;
  unit: "PER_NIGHT" | "PER_PERSON" | "PER_STAY";
  includedText: string | null;
  policyReference: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  approvedAt?: string | null;
}

export type RateWindowResult =
  | { state: "effective"; rate: CatalogRateCandidate }
  | { state: "missing"; rate: null }
  | { state: "conflict"; rate: null };

export type RateWindowQuery = Pick<CatalogServiceListQuery, "asOf" | "stayFrom" | "stayTo">;

export function resolveRateWindow(
  rates: CatalogRateCandidate[],
  query: RateWindowQuery,
): RateWindowResult {
  if (query.asOf) {
    const effective = rates.filter((rate) =>
      rate.effectiveFrom <= query.asOf!
      && (rate.effectiveTo === null || rate.effectiveTo > query.asOf!),
    );
    if (effective.length === 0) return { state: "missing", rate: null };
    if (effective.length > 1) return { state: "conflict", rate: null };
    return { state: "effective", rate: effective[0]! };
  }

  if (!query.stayFrom || !query.stayTo || query.stayTo <= query.stayFrom) {
    return { state: "conflict", rate: null };
  }

  const intersecting = rates.filter((rate) =>
    rate.effectiveFrom < query.stayTo!
    && (rate.effectiveTo === null || rate.effectiveTo > query.stayFrom!),
  );
  if (intersecting.length === 0) return { state: "missing", rate: null };
  const coversStay = intersecting.length === 1
    && intersecting[0]!.effectiveFrom <= query.stayFrom
    && (intersecting[0]!.effectiveTo === null || intersecting[0]!.effectiveTo >= query.stayTo);
  if (!coversStay) return { state: "conflict", rate: null };
  return { state: "effective", rate: intersecting[0]! };
}

export function catalogRateWindowParams(query: RateWindowQuery): RateWindowQuery {
  if (query.asOf) return { asOf: query.asOf };
  return { stayFrom: query.stayFrom, stayTo: query.stayTo };
}

export type CatalogRateListFilters = Pick<CatalogRateListQuery, "propertyId" | "serviceCodeId" | "status" | "page" | "limit">;
