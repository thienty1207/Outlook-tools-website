# SPEC-03 identity completion implementation plan

**Base:** `ee611528d25f5b5df0df48abd27563158ca3b9b2` (`origin/main`)
**Design:** `docs/superpowers/specs/2026-12-01-spec-03-identity-completion-design.md`
**Specification:** `BRT_Spec_Pack_v1.2/specs/SPEC-03-identity.md`

## Global constraints

- Do not change accepted SPEC-01 behavior or SPEC-02 tables/migration; add an ordered SPEC-03 migration only.
- Keep the 42 business functions and current stack; add no runtime dependency or external service.
- Do not create production business endpoints to satisfy tests for later features.
- Use isolated PostgreSQL synthetic fixtures only in tests and clean all records automatically.
- TDD every behavior change and test failure before implementation.
- Finish and accept SPEC-03; do not start SPEC-04.

## Task 1 — identity schema and login guard

**Files:** `packages/db/src/schema/auth.ts`, `packages/db/migrations/0002_spec03_identity.sql`, migration journal, `apps/api/src/auth.ts`, integration tests, migration tests.

- [x] Write tests for disabled account sign-in rejection, role schema, rate-limit row behavior, and upgrade row preservation; observe expected failures.
- [x] Add disabled status and hashed login-limit table in migration 0002; include Drizzle schema and narrow app-role grants.
- [x] Implement PostgreSQL-backed failed-login throttling, generic login failures, and disabled-account rejection.
- [x] Run focused isolated PostgreSQL tests, including migration 0001-to-0002 row preservation and repeatability.

## Task 2 — shared authentication, RBAC, ownership, CSRF

**Files:** `apps/api/src/auth-middleware.ts`, `apps/api/src/app.ts`, `apps/api/src/index.ts`, `tests/integration/identity.test.ts`.

- [x] Write test-only Hono harness tests for anonymous, user/editor/admin role matrix, ownership match/mismatch/admin override, and error fail-closed behavior.
- [x] Add one validated session context, reusable role/ownership middleware, direct peer-address handoff from Bun, exact Origin checks on mutations, and no-store/security headers.
- [x] Verify anonymous 401, forbidden 403, unavailable 503, cross-origin 403, same-origin pass, and forged role/owner headers ignored.

## Task 3 — initial administrator and account lifecycle

**Files:** initial-admin command, admin API handlers, identity service, integration tests, workspace scripts.

- [x] Write tests for empty-database-only bootstrap, duplicate/concurrent bootstrap, no default credentials, admin-only provisioning, and session revocation after role change/disable/password reset.
- [x] Implement a one-time, advisory-lock-protected CLI bootstrap that takes operator-supplied credentials and never logs secrets.
- [x] Implement admin user create/list/role/disable/enable/password-reset API; validate payloads, reject self-lockout, hash passwords through Better Auth, and revoke sessions in the same transaction.
- [x] Test role changes, disable/enable, password reset, and app-role least privilege on isolated PostgreSQL; cleanup all synthetic records.

## Task 4 — login/logout and role-protected UI

**Files:** `apps/web/src/App.svelte`, `apps/web/src/app.css`, login/admin components and Playwright tests.

- [x] Write Playwright cases first for login, wrong-password error, loading, logout, protected workspace, non-admin `/admin` denial, admin navigation/user management, and empty/error states.
- [x] Implement responsive login and admin screens using the approved Inter/navy design system; no fabricated hotel/business content.
- [x] Implement session-aware loading, navigation, route guards, API-backed user management, and logout.
- [x] Run Playwright on real API + isolated PostgreSQL and confirm browser artifacts contain no test secrets or fixture rows.

## Task 5 — gates, documentation, review, acceptance

**Files:** SPEC-03/TEST-03, owner SPEC/TEST integration gates, README, execution evidence, project memory note.

- [x] Add T03-02/T03-03 API-independent middleware coverage and defer actual approval/payment/signature/favorite endpoint integration to SPEC-04/06/07.
- [x] Update SPEC-03/TEST-03 with executed statuses, commands, database cleanup proof, cookie/secret checks, and operator instructions for first admin + localhost UI.
- [x] Run migration/database, identity, full regression, typecheck, lint, audit, build; keep SPEC-01/02 evidence and acceptance unchanged except a new T02-07 upgrade preservation result.
- [x] Complete independent code review and final current-worktree Codex Security diff scan; fix Critical/Important findings test-first.
- [x] Record Baron memory and SDD checkpoint, accept SPEC-03, verify clean Git state, and push only as an ordinary fast-forward to `origin/main` under the existing upload authorization.

## Review focus

- No authentication bypass through wrong route ordering, forged client role/owner fields, or disabled-account session.
- Password hashes, reset values, rate-limit identifiers, secrets, and test-only database URLs never enter logs/builds/repository.
- CSRF checks do not permit missing/wildcard/mismatched Origin on state-changing requests.
- Session revocation and account changes are atomic; concurrent bootstrap cannot create multiple initial administrators.
- Rate limit is bounded, persistent, non-enumerating, and keyed without storing raw email/IP.
- UI guards never replace server authorization and handle loading, empty, forbidden, and API errors accessibly.
