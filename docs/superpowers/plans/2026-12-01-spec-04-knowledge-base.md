# SPEC-04 Knowledge Base Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the approved-content Knowledge Base, revision workflow, policy condition validation, and SPEC-04 user/editor/admin integration.

**Architecture:** Extend the accepted SPEC-02 schema additively, implement pure search/condition logic in the domain package, expose authenticated Hono API routes backed by PostgreSQL, and add the Knowledge Base workspace to the existing Svelte SPA. Only approved, effective content is available to ordinary users.

**Tech Stack:** TypeScript strict, Bun, Svelte 5, Hono, Zod, Drizzle, PostgreSQL, Fuse.js, Bun Test, Playwright.

**Spec:** `BRT_Spec_Pack_v1.2/specs/SPEC-04-knowledge-base.md`; design: `docs/superpowers/specs/2026-12-01-spec-04-knowledge-base-design.md`.

## Global Constraints

- Production has no mock business data, business seeds, demo accounts, guessed hotel content, or fallback business copy.
- Fresh production databases contain no business rows; missing approved data yields an empty/unconfigured state.
- Synthetic fixtures and accounts are allowed only in isolated real-PostgreSQL test environments and must be automatically cleaned.
- Keep all 42 business functions and the approved Svelte 5 + Hono + Bun + PostgreSQL + Drizzle stack.
- Never expose drafts to ordinary users; only admins approve or retire; denied writes leave revision and audit state unchanged.
- Use exact property, locale, and requested `asOf` date; do not substitute booking date or current date silently.
- Search query length is at most 200 characters; page size is at most 100.

## Review Focus

1. **Overlapping approved date windows** — PostgreSQL integration test proves 409 and no approval/audit write.
2. **Concurrent revision creation** — integration test proves stable unique revision numbers and no partial audit rows.
3. **Aliases differing only by Unicode composition, case, or Vietnamese diacritics** — unit test proves exact normalization and folded lookup; service-code alias lookups share the result set.
4. **Missing or malformed effective date, unknown property, or locale** — API tests prove explicit date selection is required, validation is bounded, and no cross-property leakage occurs.
5. **User/editor attempts to approve, retire, or read drafts** — PostgreSQL API test checks status and unchanged revision/audit counts; admins can inspect approval/retirement actor, time, and reason.

---

### Task 1: Contracts and pure Knowledge Base behavior

**Files:**
- Create: `packages/contracts/src/knowledge-base.ts`
- Modify: `packages/contracts/src/index.ts`, `packages/domain/package.json`, `packages/domain/src/index.ts`
- Create: `packages/domain/src/knowledge-base.ts`, `tests/unit/knowledge-base.test.ts`

**Interfaces:**
- Produces Zod query/write schemas and inferred types for properties, revisions, approval/retirement reasons, pagination, aliases, and policy conditions.
- Produces `normalizeAlias(value: string): string`, `foldSearchText(value: string): string`, `searchKnowledgeBase(query: string, candidates: KnowledgeSearchCandidate[]): KnowledgeSearchResult[]`, and `evaluatePolicyConditions(conditions: PolicyConditions, context: PolicyContext): PolicyConditionResult`.

- [x] Write failing tests for T04-01 exact-code/alias priority, duplicate aliases returning all candidates, NFC/whitespace normalization, and Vietnamese diacritic folding.
- [x] Write failing tests for T04-05 missing child-age context and declarative range/match outcomes.
- [x] Run `bun test tests/unit/knowledge-base.test.ts` and confirm failures are due to missing behavior.
- [x] Implement schemas and pure logic with no production fixtures or API/database mocks.
- [x] Run the focused tests and existing unit suite.

### Task 2: PostgreSQL revision service and additive migration

**Files:**
- Create: `packages/db/migrations/0003_spec04_knowledge_base.sql` and journal entry.
- Modify: `packages/db/src/schema/business.ts`, `packages/db/src/schema/index.ts`, `packages/db/src/index.ts`.
- Create: `packages/db/src/knowledge-base.ts`, `tests/integration/knowledge-base.test.ts`.

**Interfaces:**
- Produces `createKnowledgeBaseService(db: AppDatabase)` with `listProperties`, `createProperty`, `listApprovedTopics`, `searchApprovedTopics`, `listRevisions`, `listServiceCodesWithAliases`, `replaceServiceCodeAliases`, `createDraft`, `updateDraft`, `approveDraft`, and `retireRevision` operations.
- All mutations transactionally write allowlisted audit events; reason is required for approval/retirement. Overlap uses the existing exclusion constraint.

- [x] Write PostgreSQL integration tests for T04-02 effective/property/locale filtering, T04-03 immutable approved revision plus copied draft, and T04-04 invalid/overlap rejection.
- [x] Add tests for a fresh migration leaving all business tables empty and for migration upgrade preserving an existing synthetic property/revision.
- [x] Run focused tests against a disposable loopback PostgreSQL `_test` database before implementation; observe expected failures.
- [x] Implement additive schema change and transactional service; do not add production seed data.
- [x] Verify every fixture is deleted in `afterAll` even when test setup fails.

### Task 3: Protected Knowledge Base API and endpoint authorization

**Files:**
- Modify: `apps/api/src/app.ts`, `apps/api/src/index.ts`, API dependency registration.
- Create: `apps/api/src/knowledge-base.ts`, `apps/api/tests/knowledge-base.test.ts`.

**Interfaces:**
- Implements approved-only `GET /api/kb/properties`, `GET /api/kb/topics`, and `GET /api/kb/search`.
- Implements editor/admin `GET /api/admin/kb/revisions`, `POST /api/admin/kb/properties`, `POST /api/admin/kb/revisions`, and `PATCH /api/admin/kb/revisions/:id`.
- Implements editor/admin `GET /api/admin/kb/service-codes` and `PUT /api/admin/kb/service-codes/:id/aliases`; this phase maintains aliases only for service-code rows already created by SPEC-05.
- Implements admin-only `POST /api/admin/kb/revisions/:id/approve` and `/retire`.
- Requires a selected `asOf` date on user topic/search routes; topic search results include active configured service-code aliases and ambiguous matches without auto-selection.
- Malformed JSON returns 400, schema/business validation returns 422, overlap/stale-state returns 409, denied role returns 403, and generic service failure returns 503.

- [x] Write Hono tests for validation, query bounds, approved-only user routes, role matrix, Origin validation, and missing property behavior.
- [x] Extend the PostgreSQL integration case T04-06 for real user/editor/admin sessions; assert denied writes change neither revisions nor audit rows.
- [x] Run red tests, implement routes with existing auth/origin middleware, then run the full focused integration/API tests.

### Task 4: Knowledge Base user and management UI

**Files:**
- Modify: `apps/web/src/App.svelte`, `apps/web/src/app.css`.
- Create: `tests/e2e/knowledge-base.spec.ts` and test-only fixture helpers as needed.

- [x] Write a failing Playwright scenario for an empty production-style Knowledge Base, editor draft management, admin approval/retirement, and ordinary-user draft isolation.
- [x] Implement role-aware Knowledge Base navigation and protected route handling.
- [x] Implement property/locale/status and explicit “Effective on” filters, search with explicit candidate selection, draft create/edit, approved-to-draft copy, current/draft comparison, approval/retirement metadata and reason forms, and loading/empty/error states.
- [x] Expose approval/retirement actor, timestamp, and reason in the admin/editor revision history; allow alias editing for service-code records that exist, with an empty/unconfigured state when SPEC-05 has not populated any.
- [x] Exercise T04-06 through real PostgreSQL sessions and API endpoints; auto-clean synthetic rows and disable browser traces/screenshots containing input.
- [x] Run Playwright and verify keyboard navigation and narrow viewport behavior.

### Task 5: Acceptance docs, review, and regression verification

**Files:**
- Modify: `BRT_Spec_Pack_v1.2/specs/SPEC-04-knowledge-base.md`, `BRT_Spec_Pack_v1.2/tests/TEST-04-knowledge-base.md`, root `README.md` if local run instructions change.
- Create: `docs/execution/SPEC-04-2026-12-01.md` and this plan's SDD ledger/checkpoint.

- [x] Record each T04-01 through T04-06 result, actual command/database/build, fixture cleanup, and all deferred manual/production gates.
- [x] Record that canonical service-code/rate lifecycle remains SPEC-05-owned while this phase's service alias mapping and search integration pass against existing `service_codes` records.
- [x] Review the diff against SPEC-04, accepted SPEC-01/02/03, and the no-mock production policy.
- [x] Run `bun run test`, `bun run typecheck`, `bun run lint`, `bun run build`, and the isolated PostgreSQL migration/upgrade and Knowledge Base integration commands.
- [x] Run independent code/security review and resolve any material findings with red-green regression tests.
- [x] Mark SPEC-04 accepted only if every current-scope automated criterion passes; keep production policy approval and later-spec gates deferred.
