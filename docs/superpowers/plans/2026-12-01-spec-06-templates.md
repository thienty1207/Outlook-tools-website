# SPEC-06 Templates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Implement the SPEC-06 template lifecycle and safe preview, approved payment-profile workflow, and owner-only signature management without introducing business defaults or storing render inputs.

**Architecture:** Add strict contracts and bounded token rendering, an allowlist sanitizer, one migration for the explicit CFM variant, PostgreSQL services, authenticated Hono routes, and a role-aware Svelte page. Keep actual business content empty until admin enters owner-approved sources.

**Tech Stack:** Existing Bun 1.4.5, TypeScript, Svelte 5, Hono, PostgreSQL, Drizzle, Zod, Bun Test and Playwright. Add server-side `sanitize-html` for output sanitization. Do not add or execute dynamic Nunjucks source; it is absent from the current lockfile and the spec prohibits untrusted source execution.

**Spec:** `BRT_Spec_Pack_v1.2/specs/SPEC-06-templates.md`; design: `docs/superpowers/specs/2026-12-01-spec-06-templates-design.md`.

## Global Constraints

- Production templates and payment profiles start empty; missing approved content returns unconfigured/missing state with no fallback.
- Never invent official Word text, payment values, guest data, or signatures.
- Template placeholders are an exact allowlist; expressions, statements, includes/imports, arbitrary filters/loaders, and raw template source are rejected.
- Sanitize HTML on the server with a fixed allowlist. Do not use Svelte `{@html}` for preview.
- Render inputs and outputs are transient, use POST, are not logged or persisted, and must not enter URLs, storage, analytics or release artifacts.
- Only admins manage template/payment-profile revisions. Signatures are current-user-owned; admin cannot bypass ownership.
- No calculation of money. Never multiply/add rates, quantities, nights, tax or fees. Only derive nights from valid dates.
- Isolated real PostgreSQL `_test` databases may use synthetic fixtures and test accounts; teardown must clean them. No test fixture enters production migrations or UI.
- Preserve accepted SPEC-01 through SPEC-05, all 42 functions and the established stack. Do not implement SPEC-07 favorites.

## Review Focus

- Variant/property/locale filtering is exact; no Resort/Villa, locale or property fallback.
- SQL row locks allocate monotone revisions and approval mutations/audit events are transactional.
- Payment data stays admin-only in management endpoints and never enters audit payloads or logs.
- Signature ownership uses the authenticated principal and explicitly disables admin bypass.
- Every request body schema is strict and size bounded; client cannot override canonical service name/rate/revision.
- Missing required fields make `ready=false`; dates/rates/quantities are validated, and no monetary calculation occurs.
- Sanitizer removes scripts, event attributes, iframe, remote image, CSS/style, unsafe links, and disallowed markup; malicious placeholders are rejected before render.
- Fresh database remains empty, migration preserves prior records, and test fixtures are cleaned.

---

### Task 1: contracts and bounded renderer

**Files:**
- Create `packages/contracts/src/templates.ts` and `tests/unit/templates.test.ts`.
- Modify `packages/contracts/src/index.ts`, `packages/domain/src/index.ts`, and the appropriate package manifests.
- Create `packages/domain/src/templates.ts` with typed render and safe markup functions.
- Add `sanitize-html` to `apps/api` and its TypeScript declarations to the workspace if required by package resolution.

- [x] Write failing T06-01/T06-02/T06-03/T06-04 unit tests for all four variant keys, exact placeholder allowlist, XSS sanitization/escaping, missing fields, date-derived nights, strict amount/quantity validation, and rejected Nunjucks expression/include syntax.
- [x] Run `bun test tests/unit/templates.test.ts`; initial RED showed missing contract/renderer modules. A follow-up schema regression test caught malformed manual amounts throwing from `BigInt`; fixed it using guarded parsing.
- [x] Implement Zod request/record schemas and bounded token renderer; render subject/text/html with server-side sanitizer and no expression evaluator.
- [x] Focused GREEN: 7 tests, 0 failures, 35 assertions; `bun run typecheck` passed (`tsc --noEmit`, Svelte check 0 errors/0 warnings). Added no business-valued production template or payment fixture.

### Task 2: migration and PostgreSQL services

**Files:**
- Create `packages/db/migrations/0005_spec06_templates.sql` and update migration journal/schema.
- Modify `packages/db/src/schema/business.ts`, `packages/db/src/schema/index.ts`, and `packages/db/src/index.ts`.
- Create `packages/db/src/templates.ts` for template/payment revisions and signatures.
- Create `packages/db/tests/spec06-migration.test.ts` and `tests/integration/templates.test.ts`.
- Update isolated test grant/setup helpers where required.

- [x] Write PostgreSQL tests for fresh empty template/payment/signature tables, migration preservation and variant uniqueness, revision workflows, overlap prevention, and signature ownership.
- [x] Focused migration RED reproduced before adding migration 0005: the schema query failed because column variant did not exist. PostgreSQL migration tests then passed against a disposable loopback cluster.
- [x] Add additive migration for variant/index/audit allowlists; it inserts no business template/payment rows.
- [x] Implement transactional DB services with property/locale/variant/effective scoping, admin workflow, exact approved-profile resolution, session-derived signature owner, and safe audit metadata.
- [x] Run migration regression: 13 tests, 129 assertions. SPEC-06 API/DB integration: 5 tests, 66 assertions within the 42-test/311-assertion integration suite. Disposable test databases and final PostgreSQL container were removed.

### Task 3: authenticated API and authorization

**Files:**
- Create `apps/api/src/templates.ts`.
- Modify `apps/api/src/app.ts`, `apps/api/src/index.ts`, `tests/integration/templates.test.ts`, and API test environment helpers.

- [x] Add Hono integration tests for authenticated template reads/render, admin-only template/payment management, user/editor payment denials with unchanged DB, exact approved-profile resolution, transient no-store render, and owner-only signatures including admin cross-account denial.
- [x] During implementation, PostgreSQL integration exposed a JSONB update encoding issue; the DB service now uses explicit JSONB construction and the test suite verifies the update path.
- [x] Implement `GET /api/templates`, `POST /api/templates/render`, `/api/admin/templates`, `/api/admin/payment-profiles`, and `/api/me/signature` using shared authentication, RBAC, exact Origin checks, strict payloads and generic errors.
- [x] Run TEST-06 T06-04/T06-05/T06-06 against isolated PostgreSQL-backed endpoints; denied requests have no DB/audit side effects, transient render values are not persisted, and owner checks use the session user.

### Task 4: role-aware Templates UI

**Files:**
- Create `apps/web/src/lib/Templates.svelte`.
- Modify `apps/web/src/App.svelte`, `apps/web/src/app.css`, `tests/e2e/templates.spec.ts`, README local database grants.

- [x] Add Playwright coverage for the unconfigured state, protected navigation, template/payment admin workflow, sanitized preview, personal signature, logout and narrow viewport.
- [x] E2E implementation fixes were driven by actual browser failures (test-only database grants, duplicate signature label ID, strict duplicate locators, and option selection); each was corrected and rerun.
- [x] Implement approved preview, admin template/payment editors and personal signature form with existing design tokens. Inputs remain in component memory only; preview uses a sandboxed frame, never raw `{@html}`.
- [x] Build the app and run the full Playwright suite against the rebuilt bundle: 11 passed, including SPEC-06; browser fixture cleanup is asserted.

### Task 5: acceptance evidence and regression

**Files:**
- Update `BRT_Spec_Pack_v1.2/specs/SPEC-06-templates.md`, `BRT_Spec_Pack_v1.2/tests/TEST-06-templates.md`, and README current-phase status.
- Create `docs/execution/SPEC-06-2026-12-01.md` and `.superpowers/sdd/2026-12-01-spec-06-templates/progress.md`.

- [x] Execute T06-01 through T06-06 with real test code and PostgreSQL `_test` fixtures; record per-case results and fixture cleanup evidence. T06-07 remains blocked.
- [x] Run fresh-database `bun run test:database`, full `bun run test`, `bun run typecheck`, `bun run lint`, `bun run build`, `bun audit`, and `git diff --check`; record actual results in execution evidence.
- [x] Complete independent code review, implement verified findings test-first, and obtain a clean re-review.
- [x] Complete Codex Security diff scan on the 69-file current worktree snapshot: 69/69 review items closed, 0 reportable findings (scan `ed3db43f-d762-4698-aba4-c9bb45d9e802`).
- [x] Accept SPEC-06 for the automated current scope T06-01–T06-06; keep official template approval/preview (T06-07), SPEC-09 render integration, SPEC-11 import/export, and SPEC-13 production operations with their owning gates. Confirm SPEC-07 has not started.

## Plan self-review

- Task 1 contracts and render types feed the DB/API tasks; Task 2 provides real revision and ownership persistence; Task 3 is the interface used by Task 4. Each dependency has focused failing tests before implementation.
- The existing schema already contains templates, payment profiles, signatures, approval immutability and payment overlap exclusion; the migration adds only the missing CFM variant and corresponding index/audit support.
- Official Word templates are absent. No default templates/payment values will be added to migrations, source fixtures in production, or UI copy.
