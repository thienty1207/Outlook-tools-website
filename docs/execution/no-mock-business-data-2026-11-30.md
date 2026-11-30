# No-mock business data policy update

**Date:** 30/11/2026
**Scope:** Whole BRT project, including source, database, UI, specifications, test plans, CI, documentation, screenshots, and releases.

> **Historical policy record.** This report records the blanket test-data prohibition that was in force when it was written. The project owner superseded that test restriction on 30/11/2026: production remains no-mock, while synthetic fixtures/test accounts are allowed only in isolated PostgreSQL test environments with automatic cleanup and no real customer/sensitive data. See the current policy in the root and specification-pack READMEs.

## Policy at the time of the original report

- Do not create, seed, hard-code, display, commit, or release fabricated business records.
- Use business records only from a real source explicitly approved by the owner, outside Git and in an isolated test environment. Do not put private records in the repository, logs, screenshots, browser traces/page snapshots, test error context/reports, or build artifacts.
- Database migrations create or update schema only. A fresh database has no business rows; upgrades preserve approved rows and add no fabricated business records. There is no seed command, demo mode, or fabricated fallback data.
- When approved source data is unavailable, leave the feature empty/unconfigured and block workflows that require it. Tests needing business records are `BLOCKED`/`NOT RUN`; do not invent replacement records.
- Browser tests that can process business data disable trace, screenshot, video, and automatic page snapshots; diagnostics stay generic and do not contain raw business values.
- Configuration sentinels and non-business security/validation payloads are allowed only for technical tests. They are not business records, must not be persisted, and must not appear as application content.

## Repository changes

- Added the canonical policy to the specification-pack README and linked all 13 SPEC and 13 TEST documents to it. Replaced booking, price, room/service-code, test-user, and demo examples with owner-approved-source requirements or blocked outcomes.
- Removed the root and database-package demo-seed commands and their no-op source file. Migrations remain schema-only.
- Removed the fake static HTML/JavaScript routing fixture. The integration test now reads the real `apps/web/dist` artifact; `test:integration` builds it before running.
- Replaced the withdrawn v1.2 PDF contents with a one-page notice that points to the Markdown pack as the complete active specification; the old pages containing fabricated examples are no longer distributed.

## Verification

- `bun run test` — passed: 10 unit, 8 integration, 1 built-server, and 4 Playwright E2E tests. Playwright trace/screenshot/video and automatic page snapshots are disabled.
- `bun run typecheck` — passed; Svelte check reported 0 errors and 0 warnings.
- `bun run lint` — passed.
- `bun run build` — passed for web and API.
- `bun audit` — no advisories across 283 locked packages.
- A temporary Playwright failure-path canary with a non-business technical sentinel produced no trace, screenshot, video, or page snapshot; only generic error context was written. The canary and generated output were removed.
- The existing theme E2E now waits for actual `MediaQueryList` change events before checking OS-theme fallback; targeted and full E2E runs passed.
- Repository and hidden-worktree scan found no retired guest/date/rate/room/service examples. No active seed command/source or fake routing asset remains. Remaining `synthetic` strings are configuration-only technical sentinels; the PDF is now a one-page withdrawal notice.

## State recorded at the time of the original report

SPEC-02 remains not implemented. It defines PostgreSQL schema and versioned migrations for the existing data model; a fresh database starts empty, while upgrades preserve already approved rows and add no business records. It adds no seed data, guest/booking storage, generated correspondence storage, or financial calculations. The current `packages/db/src/migrate.ts` is deliberately blocked and opens no connection, so database query/migration acceptance is a future SPEC-02 gate with status `NOT RUN`, not verified behavior. Tests requiring business records stay blocked until approved real sources are available.
