# BRT Test Fixtures, SPEC-02 Acceptance, and SPEC-03 Start Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Correct BRT's production/test data policy, complete current SPEC-02 PostgreSQL behavior checks, accept SPEC-02 on verified in-scope evidence, and implement the first authenticated API slice of SPEC-03.

**Architecture:** Keep one complete production-versus-testing policy in the two project READMEs and concise applicable guidance in every SPEC/TEST. Add synthetic rows only in executable test code against isolated PostgreSQL and guarantee cleanup. Reuse the existing Better Auth Drizzle adapter and mount it in Hono; server-side identity middleware protects the already specified KB/CFM paths.

**Tech Stack:** Bun 1.4.5, TypeScript, Hono 4.13.23, Better Auth 1.7.29, Drizzle 0.45.4 with Bun SQL, PostgreSQL 16, Bun Test.

**Spec:** `docs/superpowers/specs/2026-11-30-test-fixtures-spec-02-spec-03-design.md`, `BRT_Spec_Pack_v1.2/specs/SPEC-02-database.md`, `BRT_Spec_Pack_v1.2/specs/SPEC-03-identity.md`.

## Global Constraints

- Production must not use fabricated business data, seed data, demo accounts, guessed hotel content, or fallback records; a new database's business tables remain empty.
- Synthetic fixtures and accounts may exist only for isolated tests using PostgreSQL; do not use real customer or sensitive data; automatically clean fixtures after tests.
- Do not put test rows in production migrations, production seed commands, production UI, or release artifacts.
- Preserve the 42 business functions, business boundary, locked tech stack, and approved empty/unconfigured production states.
- Do not mark deferred or unrun tests PASS; SPEC-09 CFM-audit and SPEC-13 operations gates remain deferred to those phases.
- SPEC-01 is accepted; SPEC-02's first migration has no prior BRT schema, so T02-07 is N/A for this initial schema and must not be reported as PASS.

## Review Focus

- A test failing midway must not leave fixture rows in the isolated test DB.
- Two overlapping approvals must not both commit under concurrent PostgreSQL transactions.
- Constraint failure must roll back only the attempted write and leave no partial test state.
- PostgreSQL `bigint` and `date` must round-trip through the real Drizzle schema without precision or timezone changes.
- Auth routes must reject anonymous KB/CFM requests, keep public registration disabled, and never trust client-supplied roles.

### Task 1: Reconcile production and test-fixture policy

**Files:**
- Modify: `README.md`
- Modify: `BRT_Spec_Pack_v1.2/README.md`
- Modify: `BRT_Spec_Pack_v1.2/specs/SPEC-01-foundation.md` through `SPEC-13-deployment-operations.md`
- Modify: `BRT_Spec_Pack_v1.2/tests/TEST-01-foundation.md` through `TEST-13-deployment-operations.md`
- Modify: `docs/execution/no-mock-business-data-2026-11-30.md`
- Modify: `docs/superpowers/plans/2026-11-29-spec-01-foundation.md`, `docs/superpowers/plans/2026-11-30-no-mock-business-data.md`, `docs/superpowers/plans/2026-11-30-spec-02-database.md`
- Create: `/home/ty/.codex/memories_v2/extensions/ad_hoc/notes/brt-no-mock-test-fixtures-policy.md`

- [x] Write separate production and testing rules in the root README and specification-pack README, including isolated real PostgreSQL, fixture cleanup, no real PII, and no fixture rows in production/release.
- [x] Update all SPEC/TEST instructions that prohibit synthetic tests; retain production empty/unconfigured behavior and scope any release-data requirements to production acceptance.
- [x] Mark prior policy/execution plans as superseded without erasing their historical results.
- [x] Append the policy correction to project memory as a small ad-hoc note; do not edit generated memory files or restore Baron integration.
- [x] Scan all active markdown policy text for contradictions and confirm the 42-function count and locked stack sections are unchanged.

### Task 2: Complete in-scope SPEC-02 behavior checks

**Files:**
- Modify: `packages/db/tests/schema-migration.test.ts`
- Create if needed: `packages/db/tests/fixtures.ts` (test-only fixture builders and cleanup)
- Modify: `BRT_Spec_Pack_v1.2/tests/TEST-02-database.md`
- Modify: `BRT_Spec_Pack_v1.2/specs/SPEC-02-database.md`
- Modify: `docs/execution/SPEC-02-2026-11-30.md`

- [x] Add a failing T02-02 PostgreSQL test: same property and duplicate room code rejects; another property with the same code succeeds.
- [x] Add a failing T02-03 concurrency test: two overlapping approvals race, one commits and one is rejected; prove the second transaction waited on the first.
- [x] Add a failing T02-04 behavior test for invalid amount, invalid effective window, and nonexistent FK; assert no failed row or partial write remains.
- [x] Add a failing T02-05 Drizzle/PostgreSQL round-trip test for a synthetic `bigint` VND value and `date` that is timezone-independent.
- [x] Implement only test-scoped fixtures/transaction cleanup needed by those tests; do not change production schema unless a failing test proves a schema defect.
- [x] Run the new tests against a temporary PostgreSQL 16 database with separate non-superuser migration/app roles, no volume, and automatic container removal.
- [x] Keep T02-01 and existing role/schema checks intact. Split T02-06: SPEC-02 schema/app-role checks pass; CFM audit is deferred to SPEC-09; production grants and backup/restore are deferred to SPEC-13. Record T02-07 N/A because there is no prior BRT schema revision to upgrade.
- [x] Rerun `bun run test:database`, project tests, typecheck, lint, builds, and repository scans; update evidence with actual outputs and cleanup proof.
- [x] Mark SPEC-02 accepted only if every applicable criterion passes and all later-phase gates remain explicitly deferred, never PASS.

### Task 3: Start SPEC-03 with authenticated API foundation

**Files:**
- Create: `apps/api/src/auth.ts`
- Modify: `apps/api/src/app.ts`
- Modify: `apps/api/src/index.ts`
- Create: `tests/integration/identity.test.ts`
- Modify: `BRT_Spec_Pack_v1.2/specs/SPEC-03-identity.md`
- Modify: `BRT_Spec_Pack_v1.2/tests/TEST-03-identity.md`
- Create: `docs/execution/SPEC-03-2026-11-30.md`

- [x] Write failing tests for anonymous `GET /api/kb`, anonymous `POST /api/cfm/generate`, and `GET /api/me` returning 401 without a valid session.
- [x] Configure Better Auth with the existing PostgreSQL Drizzle adapter, email/password enabled for sign-in, public sign-up disabled, explicit trusted origin and secure cookie defaults.
- [x] Mount Better Auth's handler at `/api/auth/*`; implement `/api/me` from the server-validated session; protect the specified KB/CFM paths before their owning feature endpoints exist.
- [x] Run focused identity tests against the isolated PostgreSQL test database, then run existing project tests, typecheck, lint, and build.
- [x] Mark SPEC-03 `In progress`; record only executed T03 cases as PASS and leave role-management/session revocation/rate-limit/CSRF/UI cases NOT RUN until implemented.

### Task 4: Review and delivery evidence

- [x] Inspect `git diff --check`, complete source/doc policy scan, fixture paths, migration files, and production build artifacts for test rows/seeds/secrets.
- [x] Complete a fresh read-only review of the complete change; no Critical/Important findings remained.
- [x] Record final SPEC-02 acceptance, SPEC-03 progress, test results, deferred gates, and cleanup proof in the execution evidence.
- [x] Commit the verified changes and push by ordinary fast-forward to the authorized `origin/main`; verify the remote hash after push.

### Follow-up review correction

- [x] Fix the Playwright web-server environment inheritance finding by starting the test API with an explicit child-process environment allowlist.
- [x] Verify the allowlist with a spawned-process unit test and rerun the full suite against disposable loopback PostgreSQL; preserve zero-row and container-cleanup evidence.
- [x] Complete a fresh read-only review; no actionable findings remained.
- [x] Commit and push this correction by ordinary fast-forward; `origin/main` verified at `2d44cc5ce720f3dd26e98f144500071e172f6dfc`.
