# BRT test-fixture policy, SPEC-02 acceptance, and SPEC-03 start

## Intent

Correct the project policy so production stays free of fabricated business records while isolated tests can use synthetic fixtures. Use those fixtures to complete the behavior checks that belong to SPEC-02, record genuinely later-phase gates at SPEC-09/SPEC-13, then begin SPEC-03 using the existing Better Auth, Hono, Bun, Drizzle, and PostgreSQL stack.

## Goals

- State separate, unambiguous production and testing rules in both project READMEs and every relevant SPEC/TEST.
- Permit synthetic test accounts and business-shaped records only in isolated test environments backed by real PostgreSQL, with automatic cleanup and no real customer or sensitive data.
- Run the missing SPEC-02 database behavior tests and record actual evidence for each T02 ID.
- Accept SPEC-02 only for verified in-scope criteria; keep SPEC-09 CFM-audit and SPEC-13 production-role/backup-restore gates deferred and visibly not PASS.
- Start a first vertical slice of SPEC-03 without changing the 42 business functions or the locked tech stack.
- Record the revised policy in Baron project memory without restoring Baron Engine integration.

## Non-goals

- No fabricated rows in production migrations, production seed commands, production UI, or release artifacts; no demo accounts or demo mode.
- No customer or sensitive data in tests, logs, screenshots, traces, reports, or build artifacts.
- No changes to the business boundary, the 42 functions, dependency stack, or operating-system configuration.
- No claim that all of SPEC-03 is complete; this change starts its authentication/session foundation and records remaining TEST-03 work accurately.

## Approaches considered

1. **Rewrite each document independently.** This directly removes contradictions but invites drift. Rejected as the governing approach.
2. **Keep one project-wide policy and add concise phase-specific rules to each SPEC/TEST.** The README owns the full policy; individual documents clarify only production behavior, fixture scope, and later-phase gates. This is the chosen approach because it gives one source of truth while keeping every spec usable on its own.
3. **Allow fixtures only in external local scripts.** This would weaken reproducibility and leave database behavior untested. Rejected.

## Design decisions

- Production rules remain strict: no fabricated business data, seed rows, demo accounts, or guessed hotel content; new databases have empty business tables; absent approved data yields an empty/unconfigured state.
- Automated tests may use synthetic property, room/service code, date, rate, revision, and authentication records only in isolated PostgreSQL test databases. Fixture builders live under test-only paths; test rows are wrapped in rollback-safe transactions or removed by an ephemeral database/container. Synthetic fixtures contain no actual customer or sensitive data and never enter migrations, production UI, or release artifacts.
- T02-02 through T02-05 will assert database behavior against the PostgreSQL schema, not just catalog definitions. T02-06 is split: SPEC-02 schema and isolated-role checks can pass; CFM audit integration is deferred to SPEC-09 and production grants/backup/restore to SPEC-13. T02-07 is not applicable to the first application migration because SPEC-01 created no prior business schema; preservation becomes a gate when a real schema-upgrade migration exists. It must not be represented as PASS.
- SPEC-03 begins with Better Auth wired to the existing Drizzle schema, disabled public registration, server-side session lookup, `/api/me`, and authentication guards for the already named KB/CFM API paths. No default/bootstrap credentials are committed. Remaining role-management, account provisioning, throttling, CSRF, revocation, and UI cases stay NOT RUN until implemented and tested.
- Every fixture test uses isolated PostgreSQL. A failed test must still clean its rows; concurrent-approval tests use a disposable test database and deterministic teardown.

## Constraints

- Keep the current Bun 1.4.5, TypeScript, Svelte 5, Hono, PostgreSQL, Drizzle Bun SQL, Better Auth, Bun Test, and Playwright stack.
- Preserve all 42 business functions and the existing business boundary: no price, booking-total, surcharge-total, tax/VAT, discount, or debt calculations.
- Do not install OS packages or alter host permissions/network/system configuration.
- Do not mark an unexecuted/deferred case PASS; store actual commands, environment, outcomes, and cleanup evidence.

## Acceptance

- Repository scan shows no remaining rule that prohibits all synthetic test fixtures, and all production prohibitions remain explicit.
- SPEC-02 in-scope tests pass against isolated PostgreSQL, leave no fixtures behind, and the evidence table distinguishes PASS, N/A, and deferred gates.
- SPEC-02 is marked accepted only after those in-scope checks pass.
- SPEC-03 is marked in progress with real tests and evidence for the implemented slice; unfinished TEST-03 cases are not marked PASS.

