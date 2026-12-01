# SPEC-05 Catalog Design

## Intent

Give staff a property-scoped catalog of owner-supplied room types and services, plus an approval workflow for service surcharge rates. This catalog provides an approved unit price and its provenance for later correspondence work; it does not calculate room prices, quantities, nights, fees, taxes, booking totals, or payment amounts.

## Goals

- Let an admin enter canonical room and service codes and bilingual labels for a selected real property.
- Let editors create immutable rate revisions as drafts and admins approve or retire them with an audit reason.
- Return only active codes and approved rates that apply to an explicitly supplied date or stay window.
- Make absent or conflicting rates visible without choosing a fallback.
- Keep new production databases empty; allow synthetic fixtures only in isolated PostgreSQL test databases that teardown automatically.

## Non-goals

- Reservation, booking, room inventory, or room-price lookup.
- Calculation of amounts using quantity, number of nights, tax, VAT, discount, or other fees.
- Guessing service/room codes, prices, inclusions, policies, or default dates.
- A downstream email/CFM integration; that remains with the owning specification.

## Approaches

1. **Dedicated Catalog module (chosen).** Add contracts/domain logic, a database service, catalog API routers, and one role-aware Catalog page. Reuse the existing property, room, service, rate, alias, audit, and authentication foundations. This keeps SPEC-04 Knowledge Base responsibilities clear while giving SPEC-05 a testable boundary.
2. **Extend the Knowledge Base module.** This would reduce route wiring but mix policy knowledge with canonical catalog lifecycle and rate approval, making authorization and later changes harder to isolate.
3. **Generic CRUD layer.** This would add abstraction across a small number of tables without simplifying the distinct room-code and immutable-rate workflows.

## Decisions

- Use the existing Svelte 5, Hono, Bun, PostgreSQL, Drizzle, Zod, Bun Test, and Playwright stack. No database, cache, or pricing engine is added.
- Codes are trimmed and stored uppercase. They are stable identifiers: admins can update labels and deactivate codes; a corrected code is entered as a new row and the old one is deactivated. Catalog deactivation never physically deletes history.
- Locale and property are explicit. No cross-property or cross-locale fallback is permitted.
- Rate input is a base-10 integer string from `0` through `1000000000000` VND; the API returns `amountVnd` as a string. The unit is one of the existing `PER_NIGHT`, `PER_PERSON`, or `PER_STAY` values. Zero is allowed only when an operator explicitly enters it.
- `effectiveFrom` is inclusive and `effectiveTo` is exclusive. Services lookup requires either `asOf` or both `stayFrom`/`stayTo` dates. A stay is represented as `[stayFrom, stayTo)`, with `stayTo` after `stayFrom`. If one approved rate covers the whole window, return that single rate. If the window intersects a partial rate or multiple revisions, return a conflict state with no rate amount. If no approved revision intersects the query, return a missing state with no amount.
- Catalog results expose only the approved rate identifier, revision, integer VND amount, unit, operator-entered inclusions and optional policy reference, and effective dates. Policy references are literal operator-provided references; the app does not invent or resolve them. No result contains a calculated total or accepts quantity/price overrides.
- Editors may create/update draft rates. Only admins may approve or retire. Approved revisions remain immutable except for the database-supported transition to RETIRED. PostgreSQL exclusion constraints remain the final guard against overlapping approved rate windows.
- Room/service DELETE API operations are soft deactivation. Rate revisions are never deleted through the application.
- Existing SPEC-04 service aliases remain attached to their canonical service code. Catalog lookup returns aliases only for the selected property and locale; alias authoring remains in the existing Knowledge Base workflow.
- Production contains no business seed rows. Tests use clearly synthetic records only in a disposable loopback PostgreSQL `_test` database, under test-only code, with automatic cleanup.

## Scope

- Add strict request/response contracts and pure validation for codes, dates, rate amounts, units, and stay-window resolution.
- Add a migration for the optional policy-reference field and the audit changed-field allowlist.
- Add DB operations with transactions, audit records, unique revision numbering, property scoping, and error mapping.
- Add authenticated catalog read routes, admin-only room/service management, editor/admin draft-rate operations, and admin approval/retirement.
- Add a responsive role-aware Catalog page with empty, loading, validation, conflict, and error states.
- Execute TEST-05 using real isolated PostgreSQL, build/typecheck/lint and browser coverage; record only executed outcomes.

## Acceptance boundaries

TEST-05 automated cases may pass with synthetic fixtures in the isolated test environment. Property-owner approval and entry of real codes/rates remain operational gates. Production grants/deployment and later correspondence integrations remain with their owning specifications.
