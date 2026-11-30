# No Mock Business Data Policy Update Plan

> **For agentic workers:** Use the native in-session workflow. Keep changes scoped to the specification pack, project data policy, and existing test infrastructure described below.

**Goal:** Remove every authorization to use fabricated business records from the BRT project and make tests depend on owner-approved source data or report `BLOCKED`.

**Architecture:** Define one mandatory policy in the specification-pack README and link it from every SPEC and TEST. Remove demo/seeding paths and fake app-shell fixtures; tests that need the frontend use the actual built app. Preserve only technical configuration sentinels that are not domain records.

**Tech Stack:** Existing Bun workspace, Svelte/Vite, Hono, PostgreSQL, Drizzle, Bun Test, and Playwright.

**Spec:** `BRT_Spec_Pack_v1.2/README.md`; affected files are `BRT_Spec_Pack_v1.2/specs/SPEC-01` through `SPEC-13`, `BRT_Spec_Pack_v1.2/tests/TEST-01` through `TEST-13`, root `README.md`, and the v1.2 PDF.

## Global Constraints

- No fabricated, mock, sample, demo, synthetic, or fallback business records anywhere in source, docs, databases, UI, environments, tests, or releases.
- Fresh-install migrations create schema only and leave business tables empty; upgrades preserve approved rows and insert no fabricated business rows. No seed/demo command exists.
- Business-data tests require actual owner-approved source records held outside Git in an isolated environment; without that source and authorization, report `BLOCKED`/`NOT RUN`.
- Do not use guest data without explicit authorization or copy real guest/business records into the repository.
- An empty or incomplete database must display a clear empty/unconfigured state and block generation; it must not fill in invented defaults.
- Technical config sentinels and non-business validation/security payloads may be used only for their specific test purpose; they are not business records and must never be persisted or presented as application content.
- Browser tests that handle real records disable traces, screenshots, video, and automatic page snapshots; diagnostics must not include raw business values.
- Preserve the 42-function scope, approved stack, and prohibition on calculating booking totals or inferring missing business values.

## Review Focus

- Migration on a new database inserts no business records; tested by querying business tables after migration.
- Upgrade migrations preserve approved business rows and add no new business rows.
- Missing approved catalog/template/policy data remains visibly unconfigured and blocks generation.
- Playwright failure artifacts contain no business page snapshots or captured media.
- Parser grammar retains date, quantity, and rate-format rules symbolically; test inputs still require approved sources.
- Test cases with no approved source dataset become blocked rather than gaining substitute examples.
- No public demo, default demo mode, seed script, or mock app-shell asset remains.
- The historical PDF cannot override the current no-mock-data policy.

---

### Task 1: Establish the project-wide data policy

**Files:**
- Modify `BRT_Spec_Pack_v1.2/README.md`
- Modify root `README.md`
- Modify all 13 SPEC and 13 TEST files
- Modify `docs/execution/SPEC-01-2026-11-29.md` and the SPEC-01 plan ledger

- [x] Add the canonical rule: no fabricated business records anywhere; owner-approved source data only; missing data blocks the workflow.
- [x] Add a one-line reference to the canonical rule to every SPEC and TEST.
- [x] Replace demo, seed, synthetic fixture/user, and fixed business-value examples with approved-source requirements or blocked outcomes.
- [x] Update project ideas and release gates to remove public demo and default demo-mode proposals.
- [x] Withdraw the old v1.2 PDF pages containing fabricated examples; replace the PDF with a notice pointing to the active Markdown pack.

### Task 2: Remove seed/demo and mock app-shell paths

**Files:**
- Modify root `package.json`
- Modify `packages/db/package.json`
- Delete `packages/db/src/seed-demo.ts`
- Modify `tests/integration/routing.test.ts`
- Delete `tests/fixtures/web-dist/**`

- [x] Remove `db:seed:demo` from manifests and current command docs.
- [x] Repoint routing tests at `apps/web/dist` and assert the actual built index/assets; ensure `test:integration` builds the web artifact first.
- [x] Delete the synthetic static HTML/JS fixture.
- [x] Verify no migration or test command creates business data.

### Task 3: Validate the policy and publish evidence

**Checks:**
- [x] `rg` the complete repo for mock/demo/seed/synthetic/sample/fixture business-data allowances; classify only explicit policy statements and technical sentinels as permitted.
- [x] Run `bun run test`, `bun run typecheck`, `bun run lint`, `bun run build`, and `bun audit`.
- [x] Review all 13 tests for real-data authorization and correct `BLOCKED` handling.
- [x] Inspect the final diff, update acceptance notes, commit, and push to the already authorized GitHub `main` branch.
