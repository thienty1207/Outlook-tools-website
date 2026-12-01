# SPEC-05 Catalog Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the property-scoped room/service catalog and approved service-rate lifecycle from SPEC-05 without price calculations or production fixtures.

**Architecture:** Build a dedicated Catalog module across contracts/domain, PostgreSQL service, Hono routes, and a role-aware Svelte page. Reuse the existing database tables and auth/audit patterns; add one forward migration for policy reference and audit allowlisting.

**Tech Stack:** Existing Bun 1.4.5 workspace, TypeScript strict, Svelte 5, Hono, Zod, PostgreSQL, Drizzle, Bun Test, Playwright.

**Spec:** `BRT_Spec_Pack_v1.2/specs/SPEC-05-catalog.md`; design: `docs/superpowers/specs/2026-12-01-spec-05-catalog-design.md`.

## Global Constraints

- Catalog production starts empty; no production seed or fallback business values.
- Codes, labels, amounts, units, inclusions, policy references, and effective dates come from staff-entered owner-approved source data.
- Rate amounts are strict integer VND; no negative values; no quantity, nightly, tax, surcharge, or total calculation.
- Locale and property are explicit; never fall back across either boundary.
- Synthetic fixtures exist only in isolated PostgreSQL `_test` environments and are cleaned automatically.
- Preserve all 42 business functions and the approved technology stack.

## Review Focus

- Effective windows that end exactly on a boundary use `[from,to)` semantics; verify a stay fully covered to its exclusive checkout date returns one rate.
- A stay partially covered or crossing two revisions returns a conflict and no amount; pin this in `tests/unit/catalog.test.ts` and PostgreSQL API tests.
- `1e3`, `1.5`, negative values, empty strings, leading-zero encodings, and values above `10^12` must be rejected; pin exact boundaries in the contract/domain unit tests.
- Inactive codes and foreign-property aliases must never appear in public lookup; pin this with multi-property PostgreSQL fixtures.
- A denied approval or overlap conflict must leave rate status and audit rows unchanged; pin side effects in integration tests.

---

### Task 1: Catalog contracts and domain rules

**Files:**
- Create: `packages/contracts/src/catalog.ts`
- Modify: `packages/contracts/src/index.ts`
- Create: `packages/domain/src/catalog.ts`
- Modify: `packages/domain/src/index.ts`
- Create: `tests/unit/catalog.test.ts`

**Interfaces:**
- `catalogRoomListQuerySchema`, `catalogServiceListQuerySchema`, room/service create and patch schemas, `catalogRateCreateSchema`, `catalogRatePatchSchema`, `catalogRateListQuerySchema`, and `catalogReasonSchema`.
- `resolveRateWindow(rates, query)` returns `effective` with one complete approved rate, `missing` with no amount, or `conflict` with no amount.

- [x] **Step 1: Write failing contract/domain tests** for uppercase trimmed codes; explicit locale/property/date; integer VND `0` and `10^12` boundaries; rejection of decimals, exponent form, negative and over-limit values; exact-date and stay-window resolution; no rate amount on missing/conflict.
- [x] **Step 2: Run** `bun test tests/unit/catalog.test.ts`; confirm the expected missing-module or behavior failures.
- [x] **Step 3: Implement the minimal schemas and pure date-window logic** without price calculations or implicit dates.
- [x] **Step 4: Run** `bun test tests/unit/catalog.test.ts`; confirm all catalog unit assertions pass.

### Task 2: Migration and PostgreSQL catalog service

**Files:**
- Create: `packages/db/migrations/0004_spec05_catalog.sql`
- Modify: `packages/db/migrations/meta/_journal.json`
- Modify: `packages/db/src/schema/business.ts`
- Create: `packages/db/src/catalog.ts`
- Modify: `packages/db/src/index.ts`
- Create: `packages/db/tests/spec05-migration.test.ts`
- Create: `tests/integration/catalog.test.ts`
- Modify: `package.json` database test script and isolated test grant scripts.

**Interfaces:**
- `createCatalogService(db)` provides `listRooms`, `createRoom`, `updateRoom`, `deactivateRoom`, `replaceRoomAliases`, `listServices`, `createService`, `updateService`, `deactivateService`, `listRateRevisions`, `createRateDraft`, `updateRateDraft`, `approveRateDraft`, and `retireRateRevision`.
- Public service results include only active codes and a single approved effective rate or a `missing`/`conflict` state; amounts serialize as decimal strings.

- [x] **Step 1: Add failing PostgreSQL tests** for fresh emptiness, property/locale isolation, room soft deactivation, rate approval visibility, no-rate state, boundary conflict, alias scoping, integer persistence, immutable revisions, overlap rejection, and audit side effects. Add an upgrade test proving SPEC-02/03/04 data survives migration 0004.
- [x] **Step 2: Run** the focused isolated PostgreSQL suite and migration test; confirm failures occur because catalog service/migration is absent.
- [x] **Step 3: Add the migration and minimal DB service**. Use transaction-scoped locking for revision numbering and approval/audit changes. Keep the existing PostgreSQL overlap exclusion authoritative.
- [x] **Step 4: Run** the focused PostgreSQL tests; verify each test database is force-dropped in teardown.

### Task 3: Authenticated catalog API and RBAC

**Files:**
- Create: `apps/api/src/catalog.ts`
- Modify: `apps/api/src/app.ts`
- Modify: `apps/api/src/index.ts`
- Extend: `tests/integration/catalog.test.ts`

**Interfaces:**
- Public authenticated reads: `GET /api/catalog/rooms?propertyId&locale` and `GET /api/catalog/services?propertyId&locale&asOf` or `?propertyId&locale&stayFrom&stayTo`.
- Admin room/service CRUD: `/api/admin/rooms` and `/api/admin/services`; DELETE performs soft deactivation.
- Editor/admin rate draft CRUD: `/api/admin/service-rates`; only admin can approve or retire revisions. Approval and retirement require a reason.

- [x] **Step 1: Add failing Hono request tests** for user/editor/admin access, Origin validation, strict schemas (including quantity/price override rejection), property isolation, no draft exposure, overlap handling, and unchanged DB/audit state after denied or conflicting requests.
- [x] **Step 2: Run** the focused integration test; confirm the routes are missing or return the expected pre-feature failures.
- [x] **Step 3: Implement API routes** using existing auth middleware and generic error responses; never expose bank or internal auth data.
- [x] **Step 4: Run** the API integration tests and existing SPEC-04 API suite.

### Task 4: Catalog user interface

**Files:**
- Create: `apps/web/src/lib/Catalog.svelte`
- Modify: `apps/web/src/App.svelte`
- Modify: `apps/web/src/app.css`
- Modify: `README.md` local database grants and catalog instructions.
- Create: `tests/e2e/catalog.spec.ts`

**Interfaces:**
- `Catalog` receives the authenticated role and calls the catalog APIs; user views lookup, editor/admin can draft rates, admin manages codes and approvals.
- The page requires explicit property, locale, and rate date/window. It displays configured data, empty/missing states, boundary conflict, and rejected-change errors.

- [x] **Step 1: Add failing browser tests** for the empty catalog, localized property selection, editor draft hidden from user, admin approval, deactivation, keyboard operation, and narrow viewport.
- [x] **Step 2: Run** the focused Playwright tests and confirm the Catalog route/UI is absent.
- [x] **Step 3: Implement the page and navigation** with existing design tokens, no guessed examples, no totals, and role-specific actions.
- [x] **Step 4: Run** the focused browser tests and inspect built assets for test fixtures. Follow-up T05-07 verifies that staff can load history older than the first 100 revisions.

### Task 5: Acceptance evidence and regression

**Files:**
- Modify: `BRT_Spec_Pack_v1.2/specs/SPEC-05-catalog.md`
- Modify: `BRT_Spec_Pack_v1.2/tests/TEST-05-catalog.md`
- Create: `docs/execution/SPEC-05-2026-12-01.md`
- Modify: `.superpowers/sdd/2026-12-01-spec-05-catalog/progress.md` (local checkpoint if present).

- [x] **Step 1: Run TEST-05** against disposable loopback PostgreSQL and Playwright; record per-case evidence and deferred owner/production gates.
- [x] **Step 2: Run** `bun run typecheck`, `bun run lint`, `bun run build`, the full `bun run test` suite and `bun run test:database` through the isolated test wrapper; record exact outcomes.
- [x] **Step 3: Run** `git diff --check`, dependency audit, independent review and a security diff scan; resolve the 100-revision UI limitation with a failing/passing E2E. The alias uniqueness suggestion was declined because it conflicts with the accepted SPEC-04 explicit-candidate-selection contract.
- [x] **Step 4: Mark SPEC-05 accepted only for executed current scope**, keep production owner approval and SPEC-09/13 gates deferred, and confirm no SPEC-06 work was started.

## Plan self-review

- Every SPEC-05 requirement maps to Tasks 1–4; test and production evidence maps to Task 5.
- DB schema already contains empty room/service/rate tables, the approved-window exclusion constraint, and immutable revision trigger. Migration 0004 adds only the missing policy reference and audit allowlist support.
- No pricing engine, booking endpoint, production seed, external database, or new dependency is included.
