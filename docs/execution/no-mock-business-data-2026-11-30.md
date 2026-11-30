# No-mock business data policy update

**Date:** 30/11/2026
**Scope:** Whole BRT project, including source, database, UI, specifications, test plans, CI, documentation, screenshots, and releases.

## Policy

- Do not create, seed, hard-code, display, commit, or release fabricated business records.
- Use business records only from a real source explicitly approved by the owner, outside Git and in an isolated test environment. Do not put private records in the repository, logs, screenshots, browser traces, or build artifacts.
- Database migrations create schema only. A newly migrated database has no business rows; there is no seed command, demo mode, or fabricated fallback data.
- When approved source data is unavailable, leave the feature empty/unconfigured and block workflows that require it. Tests needing business records are `BLOCKED`/`NOT RUN`; do not invent replacement records.
- Configuration sentinels and non-business security/validation payloads are allowed only for technical tests. They are not business records, must not be persisted, and must not appear as application content.

## Repository changes

- Added the canonical policy to the specification-pack README and linked all 13 SPEC and 13 TEST documents to it. Replaced booking, price, room/service-code, test-user, and demo examples with owner-approved-source requirements or blocked outcomes.
- Removed the root and database-package demo-seed commands and their no-op source file. Migrations remain schema-only.
- Removed the fake static HTML/JavaScript routing fixture. The integration test now reads the real `apps/web/dist` artifact; `test:integration` builds it before running.
- Added a first-page erratum to the v1.2 PDF. It withdraws the examples and demo/seed instructions on the historical pages; the updated Markdown pack is the active source of truth.

## Verification

- `bun run test` — passed: 10 unit, 8 integration, 1 built-server, and 4 Playwright E2E tests.
- `bun run typecheck` — passed; Svelte check reported 0 errors and 0 warnings.
- `bun run lint` — passed.
- `bun run build` — passed for web and API.
- `bun audit` — no advisories across 283 locked packages.
- Repository scan found no active business-data examples, seed command/source, or fake routing asset. Remaining `synthetic` strings are configuration-only test sentinels; the PDF's historical pages are explicitly superseded by its first-page erratum.

## Next specification

SPEC-02 remains not implemented. It defines PostgreSQL schema and versioned migrations for the existing data model; its database starts empty. It adds no seed data, guest/booking storage, generated correspondence storage, or financial calculations. Database tests verify schema constraints and empty-after-migration behavior; tests requiring business records stay blocked until approved real sources are available.
