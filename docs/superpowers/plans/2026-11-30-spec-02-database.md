# SPEC-02 Database Implementation Plan

## Goal

Implement the PostgreSQL schema and versioned schema-only migrations defined by SPEC-02. Production migrations never create business rows; automated tests may use synthetic fixtures only in isolated PostgreSQL test databases with automatic cleanup and no real customer/sensitive data.

## Tasks

## Task 1 — Test contract and schema source

   - Add PostgreSQL Drizzle table definitions for Better Auth and SPEC-02 business entities.
   - Add isolated database integration tests first for migration idempotency, empty business tables, required schema constraints, and forbidden persistence tables/columns.
   - Use isolated synthetic fixtures to test T02-02 duplicate behavior, T02-03 approval concurrency, and T02-05 value round-trip. Record T02-07 N/A for the initial migration because no prior BRT schema exists.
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

- No business seed rows in migrations or production. Synthetic fixtures are allowed in test-only PostgreSQL setup and must be cleaned automatically; never use real customer/sensitive data.
- A fresh database contains only schema/technical migration bookkeeping and zero business records.
- The migration is repeatable and transactional; the migration runner rejects a superuser.
- No bookings, guests, generated email, preview, or derived booking-amount storage.
- Do not mark deferred SPEC-09/13 release gates PASS from synthetic tests. Current-scope SPEC-02 behavior checks can pass with isolated synthetic fixtures.
