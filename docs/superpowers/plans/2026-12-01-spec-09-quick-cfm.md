# SPEC-09 Quick CFM Generator Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Generate a transient, reviewable CFM from a structured staff-confirmed booking and current approved BRT content without inventing data or calculating amounts.

**Architecture:** Add a strict SPEC-09 contract and pure domain helpers, a dedicated authenticated Hono endpoint that resolves all canonical data through existing PostgreSQL services, and a responsive Svelte CFM review page. Use the existing SPEC-06 allowlisted template renderer; write metadata-only generation audit events and keep booking/preview values in memory.

**Tech Stack:** Bun, TypeScript, Zod, Hono, Svelte 5, PostgreSQL, Drizzle, Bun Test, Playwright.

**Spec:** `BRT_Spec_Pack_v1.2/specs/SPEC-09-quick-cfm.md` and `docs/superpowers/specs/2026-12-01-spec-09-quick-cfm-design.md`.

## Global Constraints

- Preserve the existing stack and 42 business functions.
- No fabricated production business records, demo content, guessed prices/policies/payment details, or fallback preview.
- Synthetic records/accounts only in an isolated real PostgreSQL test database; clean all fixtures and databases after tests.
- Never persist or log guest input, booking, amounts, bank values, or generated preview content.
- Never calculate or multiply any price or amount; preserve staff-entered room rate and manual total values.
- Keep request size at or below 32 KiB and reject unknown request fields.
- No Outlook copy/send or DOCX/PDF export in SPEC-09.
- SPEC-08 booking-line parsing and owner-approved rate notation remain deferred until Reservation supplies the input format and approves the rate grammar.
- Resume evidence note: Task 1 RED/GREEN is recorded. Task 2 and Task 3 focused tests now pass, but their pre-implementation RED output was not retained in the ledger available when finalizing this work; this report does not claim that evidence.

## Review Focus

1. Client attempts to override room labels, service rates/units/revisions, policies, payment data, or template revisions — strict schema rejection and server resolution.
2. Property/locale/variant mismatch or cross-property room/service code — block with no fallback.
3. Expired service rate, overlapping rates, or stay crossing a revision boundary — block and expose no substitute amount.
4. Missing/contradictory policy context or required template input — return blocking issues or `ready:false`; never infer values.
5. Guest or preview leakage through database, audit, logs, local/session storage, errors, or test artifacts — store metadata only and prove cleanup.

---

### Task 1: Define the strict CFM request/result contract and pure resolver

**Files:**
- Create: `packages/contracts/src/quick-cfm.ts`
- Modify: `packages/contracts/src/index.ts`
- Create: `packages/domain/src/quick-cfm.ts`
- Modify: `packages/domain/src/index.ts`
- Test: `tests/unit/quick-cfm.test.ts`

**Interfaces:**
- `quickCfmGenerateRequestSchema` validates the explicit property, locale, Resort/Villa variant, as-of date, structured booking fields, and allowlisted policy context; all objects are strict.
- `resolveQuickCfmCode(token, candidates, field)` returns one exact canonical code or a typed unknown/ambiguous issue; matching uses the existing NFC/whitespace/case normalization only.
- `buildQuickCfmValues(request, canonicalData)` produces template placeholder strings without monetary arithmetic and preserves quantities as entered.
- `quickCfmResponseSchema` describes preview fields, missing fields, warnings, revision provenance, readiness, and blocking issues.

- [x] Write UNIT tests first for strict unknown-field rejection, positive integer VND bounds, date order, exact/ambiguous codes, service display with unit and entered quantity, omitted quantities staying omitted, and no calculated totals.
- [x] Run `bun test tests/unit/quick-cfm.test.ts` and confirm the expected RED failure (missing new contract module after workspace-relative imports were corrected to match established test convention).
- [x] Implement the contract, exact resolver, issue codes, and template-value assembly using integer/string values only.
- [x] Run the focused tests GREEN; add cases for duplicate service preservation, Unicode normalization, maximum sizes, and optional fields.
- [x] Commit Task 1 contract/domain implementation and tests (`810791f`).

### Task 2: Implement server-side CFM generation and metadata-only audit

**Files:**
- Create: `apps/api/src/quick-cfm.ts`
- Modify: `apps/api/src/app.ts`
- Modify: `apps/api/src/index.ts`
- Modify: `packages/db/src/templates.ts`
- Modify: `packages/db/src/index.ts` only if an exported audit type is needed
- Test: `tests/integration/quick-cfm.test.ts`

**Interfaces:**
- `createQuickCfmRouter({knowledgeBase, catalog, templates})` exposes `POST /generate`; existing app middleware provides authentication and Origin enforcement.
- `TemplateServiceApi.recordCfmGeneration(templateId, revision, actorId)` writes only a `ready:true` generation as `CFM_GENERATED`, template ID/revision, actor, timestamp and empty changed fields to `audit_events`; audit failure returns no preview.
- The handler resolves current property, exact active room/service code or alias, entire-stay approved service rates, selected approved policies/payment profile, exact CFM template variant, and current-user signature; then calls `renderTemplate`.
- The handler never stores request/preview values and never trusts client labels, rate amounts, units, revisions, bank fields or template source.

- [x] INT tests cover successful current-template rendering, all four variants, exact current revision provenance, metadata-only audit, no guest/preview persistence, empty property/catalog/template state, and automatic database/fixture cleanup.
- [x] Cases cover unauthenticated, malformed/oversized/tampered request, invalid stay, unknown/ambiguous room/service, expired and conflicting service rates, missing policy context, missing required values, and cross-property access.
- [ ] Pre-implementation RED output for the focused PostgreSQL test was not retained in the resumed worktree ledger.
- [x] Implemented the dedicated route with a 32 KiB raw body limit and 400/413/422/503 responses; missing required template data returns `ready:false` and unsafe semantic states block.
- [x] Focused PostgreSQL/API tests passed; audit assertions and isolated database cleanup verified no guest name, booking input, monetary amount, policy/payment value, or preview is stored.
- [x] Commit Task 2 API/database implementation and integration tests (`0324da4`).

### Task 3: Build the protected CFM review UI

**Files:**
- Create: `apps/web/src/lib/QuickCfm.svelte`
- Modify: `apps/web/src/App.svelte`
- Modify: `apps/web/src/app.css`
- Test: `tests/e2e/quick-cfm.spec.ts`

**Interfaces:**
- Add protected `/cfm` page, role-neutral navigation, explicit property, locale, Resort/Villa, as-of date, room/service, and reviewed booking fields.
- Load only real active property/catalog/approved policy/template choices from existing endpoints; no defaults or seeded values.
- Submit only the strict structured request to `/api/cfm/generate`; display revisions, source rate unit, warnings, missing fields, and blocking states.
- Keep form, editable subject/body preview and modified flag only in component memory. Property/locale/variant or booking edits invalidate the preview. Copy remains unavailable pending SPEC-10.

- [x] Playwright coverage exists for empty/unconfigured database, synthetic preview, variants, stale preview invalidation, manual preview edits, disabled copy, no local/session storage writes, reload clearing guest/preview content, and a narrow 390 px viewport.
- [ ] Pre-implementation RED output for the focused Playwright file was not retained in the resumed worktree ledger.
- [x] Implemented the page using the existing Design System and loading/empty/error/retry states.
- [x] Focused browser suite passed at desktop and narrow viewport; trace, screenshot, video, and automatic snapshots are off.
- [x] Commit Task 3 UI implementation and browser tests (`423df48`).

### Task 4: Close executable TEST-09 scope and record exact gates

**Files:**
- Modify: `BRT_Spec_Pack_v1.2/specs/SPEC-09-quick-cfm.md`
- Modify: `BRT_Spec_Pack_v1.2/tests/TEST-09-quick-cfm.md`
- Modify: `BRT_Spec_Pack_v1.2/tests/TEST-02-database.md`
- Modify: `BRT_Spec_Pack_v1.2/README.md`
- Modify: `README.md`
- Create: `docs/execution/SPEC-09-2026-12-01.md`

- [x] Record each T09 ID as PASS/FAIL/BLOCKED/NOT RUN with commands and actual results; leave T09-01 parsing integration deferred on SPEC-08 owner-approved grammar.
- [x] Close the T02-06 CFM audit subcase after isolated PostgreSQL audit/no-PII assertions passed; keep T13 production operations deferred.
- [x] Run `bun run test`, `bun run typecheck`, `bun run lint`, `bun run build`, `bun audit`, and `git diff --check` against the SPEC-09 worktree and record every result.
- [ ] Finish read-only whole-branch code/security review; fix any concrete findings with regression tests.
- [x] Keep SPEC-09 and TEST-09 partial/open while parser/content/production gates remain pending.
- [ ] Commit Task 4 evidence, spec status, and final verified source snapshot.
