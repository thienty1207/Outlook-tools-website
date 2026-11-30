# SPEC-02 Database Implementation Plan

## Goal

Implement the PostgreSQL schema and versioned schema-only migrations defined by SPEC-02. Preserve the project-wide ban on fabricated business records: migrations and tests create no business rows, and cases that need approved source records remain explicitly blocked.

## Tasks

## Task 1 — Test contract and schema source

   - Add PostgreSQL Drizzle table definitions for Better Auth and SPEC-02 business entities.
   - Add isolated database integration tests first for migration idempotency, empty business tables, required schema constraints, and forbidden persistence tables/columns.
   - Keep T02-02 duplicate behavior, T02-03 concurrency, source-based T02-05, and T02-07 preservation blocked where approved business records are required.
## Task 2 — Versioned migration and safe runner

   - Add a schema-only PostgreSQL migration with uniqueness, foreign keys, checks, immutable-approved-row triggers, and effective-window exclusion constraints.
   - Implement an idempotent Bun SQL/Drizzle migration command that refuses superuser execution and does not log connection credentials.
   - Run migration tests on a newly created isolated PostgreSQL test database; do not touch shared or production services.
## Task 3 — Documentation and evidence

   - Update SPEC-02 status, TEST-02 case-by-case results, local database setup/commands, and execution evidence.
   - Record host preflight and unrun release gates without inventing business data or claiming unsupported acceptance.
## Task 4 — Final review and delivery

   - Run focused database integration and required project verification, inspect the complete branch diff for mock data/seeds/secrets, and obtain a read-only whole-branch review.
   - Fix material findings, commit, push to `origin/main`, and verify the remote commit.

## Acceptance boundaries

- No SQL seed/fixture statements or valid fabricated business examples.
- A fresh database contains only schema/technical migration bookkeeping and zero business records.
- The migration is repeatable and transactional; the migration runner rejects a superuser.
- No bookings, guests, generated email, preview, or derived booking-amount storage.
- Do not mark the whole SPEC accepted while required approved-source, concurrency, production-role, backup/restore, or later-phase gates remain blocked.
