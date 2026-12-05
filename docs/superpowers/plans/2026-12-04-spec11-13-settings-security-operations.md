# SPEC-11 to SPEC-13 Settings, Security, and Operations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement SPEC-11 configuration transfer/audit, SPEC-12 application privacy/security hardening, and SPEC-13 reproducible deployment/operations artifacts while preserving truthful acceptance gates.

**Architecture:** Follow the existing Hono/Svelte/Bun/Drizzle/PostgreSQL stack and add a versioned, strict transfer contract. Apply imports atomically, never overwrite existing records, force revisioned imported content to DRAFT, omit payment/signature/auth/guest/audit payloads from exports, and store only a content fingerprint plus counts for idempotence. Add security headers and privacy checks to the existing API/static server. Package BRT as an isolated Compose project attached only to pre-existing ingress/database networks, with a separate migrator and runbook; do not change host firewall, shared services, Cloudflare, DNS, or production data.

**Tech Stack:** Bun 1.4.5, TypeScript, Hono 4.13.23, Svelte 5, Drizzle 0.45.4, PostgreSQL 16, Docker Compose, GitHub Actions.

**Spec:** `BRT_Spec_Pack_v1.2/specs/SPEC-11-settings-transfer.md`, `SPEC-12-privacy-security.md`, `SPEC-13-deployment-operations.md`; tests `BRT_Spec_Pack_v1.2/tests/TEST-11-settings-transfer.md` through `TEST-13-deployment-operations.md`.

## Global Constraints

- Production has no fabricated business data, seed rows, demo accounts, guessed rates/policies/templates, or fallback business records.
- Synthetic test fixtures/accounts exist only in isolated test environments with real PostgreSQL and automatic cleanup; no actual customer or sensitive data is used.
- Production migrations create schema only; test rows stay out of production UI, migrations, images, and release artifacts.
- Preserve all 42 business functions and the locked Svelte 5 + Hono + Bun + PostgreSQL + Drizzle stack; add no runtime dependency unless the current stack cannot satisfy a required contract.
- Never export payment profiles, signatures, favorites, user/session/auth data, guest/input history, audit payloads, or secrets by default; never store import payloads in the idempotency ledger.
- Revisioned content/rates/templates imported through SPEC-11 remain DRAFT with no approval actor/time. Existing records are never overwritten.
- Do not configure or expose host ports, change firewall/permissions, restart shared services, create Cloudflare resources, or deploy real data.
- SPEC-08 automation is accepted for BRT's displayed labelled format; Reservation shorthand compatibility remains NOT RUN. SPEC-10 T10-05 real Windows/Outlook paste remains NOT RUN.
- Tests of parser-linked data use only BRT's documented parser format. T12-06 clipboard acceptance and SPEC-13 production/release checks dependent on SPEC-08/10 remain deferred until the actual input and Outlook gates are run.

## Review Focus

- Malformed or hostile imports must fail before writes; T11-03 exercises unknown fields, invalid references/windows and no partial writes.
- Imported approval state must not bypass review; T11-04 submits `APPROVED`/overwrite attempts and verifies existing approved rows are unchanged.
- Reapplying an identical transfer must not create duplicate rows; T11-05 uses the same payload twice and asserts one committed batch.
- Guest/input data must not persist through API responses, logs, database, browser storage, cache, or URLs; T12-01/T12-02 use synthetic sentinel values and inspect each available layer.
- Deployment configuration must not expose host ports, secrets, database, proxy admin endpoints, or test records; T13-01/T13-03/T13-06 inspect Compose/build/CI artifacts and keep live-host checks deferred.

## Implementation Decisions

- Transfer schema version 1 uses strict JSON objects with source record UUIDs and natural property/catalog keys. `exportedAt` is informational and excluded from the canonical payload fingerprint.
- Exact repeated payloads return the prior metadata-only batch result; new payloads add missing configuration or new DRAFT revisions, and conflicting existing non-revisioned records reject atomically.
- A confirmed admin apply is the only import write path. Export, validate, apply, and audit responses use `Cache-Control: no-store`; failed validation never echoes submitted content.
- Unavailable host, tunnel, Outlook, owner, or second-app acceptance is recorded as NOT RUN/BLOCKED/DEFERRED, never inferred from local tests.

---

### Task 1: Define the strict settings-transfer contract

**Files:**
- Create: `packages/contracts/src/settings-transfer.ts`
- Modify: `packages/contracts/src/index.ts`
- Create: `tests/unit/settings-transfer.test.ts`

**Interfaces:**
- Produces: `settingsTransferPayloadSchema`, `settingsImportRequestSchema`, `settingsImportPreviewSchema`, and inferred payload types for Tasks 2–3.

- [x] **Step 1: Write failing contract tests** for supported schema version, property/catalog/policy/template/rate fields, bounded payload shape, rejection of unknown keys and approval fields, and exclusion of payment/signature/auth fields.
- [x] **Step 2: Run RED** with `bun test tests/unit/settings-transfer.test.ts`; expected failure is missing contract exports/behavior.
- [x] **Step 3: Implement the minimal strict Zod schemas** with bounded record counts/string sizes and decimal-string VND amounts.
- [x] **Step 4: Run GREEN** with the same command; expected all contract cases pass.
- [x] Run full suite, typecheck, lint, and whitespace checks after the contract change.

### Task 2: Implement atomic PostgreSQL transfer and metadata-only audit APIs

**Files:**
- Create: `packages/db/src/schema/settings-transfer.ts`
- Modify: `packages/db/src/schema/index.ts`
- Create: `packages/db/migrations/0007_spec11_settings_transfer.sql`
- Modify: `packages/db/migrations/meta/_journal.json`
- Create: `packages/db/src/settings-transfer.ts`
- Modify: `packages/db/src/index.ts`
- Create: `apps/api/src/settings-transfer.ts`
- Modify: `apps/api/src/app.ts`, `apps/api/src/index.ts`
- Create: `tests/integration/settings-transfer.test.ts`
- Modify: `package.json`

**Interfaces:**
- Consumes: Task 1's strict versioned payload schema.
- Produces: `SettingsTransferService` methods `exportSnapshot(actorId)`, `validateImport(payload)`, `applyImport(payload, actorId, confirmed)`, and `listAudit(query)`.

- [x] **Step 1: Write PostgreSQL-backed failing tests** for T11-01 through T11-06, including real DB row counts, draft statuses, rollback, idempotence, RBAC, and audit payload exclusion.
- [x] **Step 2: Run RED** with `BRT_REQUIRE_SETTINGS_TRANSFER_TEST_DB=1 bun test tests/integration/settings-transfer.test.ts`; expected failure is absent service/routes.
- [x] **Step 3: Add a schema-only migration** for a unique payload-fingerprint batch ledger; no business/auth fixture rows or imported JSON payload column.
- [x] **Step 4: Implement a single-transaction importer** that maps stable property/catalog keys, rejects conflicts and orphan references, creates revisioned rows only as DRAFT, and inserts metadata-only audit rows.
- [x] **Step 5: Implement admin-only export, validate, apply, and bounded audit-list routes** with a 5 MiB body cap, strict validation, explicit confirmation, generic errors, and no-store responses.
- [x] **Step 6: Run GREEN** on disposable loopback PostgreSQL; expected T11-01–T11-06 pass and repeat import leaves counts unchanged.

### Task 3: Implement Settings UI for preferences, transfer, and audit

**Files:**
- Create: `apps/web/src/lib/Settings.svelte`
- Modify: `apps/web/src/App.svelte`, `apps/web/src/app.css`
- Create: `tests/e2e/settings-transfer.spec.ts`

**Interfaces:**
- Consumes: Task 2 admin endpoints and Task 1 transfer schema.
- Produces: `/settings` property/locale preferences containing no guest data, plus admin-only export, validate-preview, explicit-confirm apply, and audit view.

- [x] **Step 1: Write failing Playwright cases** for empty/unconfigured property state, non-PII locale/property preference persistence, editor denial, export download, validation preview, confirmation-required import, and audit metadata display.
- [x] **Step 2: Run RED** with `bunx --bun playwright test tests/e2e/settings-transfer.spec.ts`; expected failure is missing Settings behavior.
- [x] **Step 3: Implement the page** using same-origin fetch, in-memory import text, no local/session storage of transfer payloads, and generic status/error copy.
- [x] **Step 4: Run GREEN** on disposable PostgreSQL; expected UI tests pass without fixtures entering production build artifacts.

### Task 4: Close executable SPEC-12 privacy/security checks

**Files:**
- Modify: `apps/api/src/app.ts`, `apps/api/src/http-server.ts`, `apps/api/src/config/env.ts`
- Modify: `apps/api/tests/app-security.test.ts`, `tests/e2e/foundation.spec.ts`
- Create: `tests/e2e/privacy-security.spec.ts`
- Modify: `BRT_Spec_Pack_v1.2/specs/SPEC-12-privacy-security.md`, `tests/TEST-12-privacy-security.md`

- [x] **Step 1: Add failing assertions** for `no-referrer`, CSP, frame denial, no-store on business/static shell responses, HTTPS-only production HSTS, and synthetic guest/input sentinels absent from browser storage/URLs.
- [x] **Step 2: Run RED** on the focused Bun/Playwright tests; expected failures identify absent headers/storage assertions.
- [x] **Step 3: Implement only missing hardening**; keep generic errors, exact Origin guard, existing rate limits, and parameterized Drizzle paths intact.
- [x] **Step 4: Run GREEN** and inspect response headers; real origin exposure, owner approvals, and T12-06 remain deferred by SPEC-08/10 gates.

### Task 5: Add safe deploy/CI/operations artifacts for SPEC-13

**Files:**
- Create: `Dockerfile`, `.dockerignore`, `compose.yaml`, `.env.example`
- Create: `.github/workflows/ci.yml`, `ops/runbook.md`
- Create: `tests/unit/deployment-artifacts.test.ts`
- Modify: `BRT_Spec_Pack_v1.2/specs/SPEC-13-deployment-operations.md`, `tests/TEST-13-deployment-operations.md`

- [x] **Step 1: Write failing artifact checks** for non-root runtime, no published ports, required external networks/secrets/trusted-proxy list, separate one-off migrator, schema-only deploy, and CI test gates.
- [x] **Step 2: Run RED** with `bun test tests/unit/deployment-artifacts.test.ts`; expected failure is missing artifacts.
- [x] **Step 3: Add multi-stage pinned-version images, BRT-only Compose services, isolated external-network bindings, CI workflow, and runbook** without hostnames, tokens, credentials, or firewall changes.
- [x] **Step 4: Run GREEN** with artifact tests, `docker compose config`, and Docker build. `actionlint`/a YAML parser are not installed, so the GitHub Actions workflow remains unparsed and has not run remotely.
- [x] **Step 5: Keep T13-01–05 and T13-07–09 NOT RUN/BLOCKED where they require live host, approved second app, Cloudflare, approved backup destination, Windows/Outlook, or owner sign-off; mark only actually executed CI/config checks PASS.**

### Task 6: Record evidence, review, and preserve the pre-existing workspace changes

**Files:**
- Modify: `BRT_Spec_Pack_v1.2/specs/SPEC-08-booking-parser.md`, `BRT_Spec_Pack_v1.2/tests/TEST-08-booking-parser.md`
- Modify: `BRT_Spec_Pack_v1.2/specs/SPEC-11-settings-transfer.md` through `SPEC-13-deployment-operations.md`
- Modify: `BRT_Spec_Pack_v1.2/tests/TEST-11-settings-transfer.md` through `TEST-13-deployment-operations.md`
- Create: `docs/execution/SPEC-11-2026-12-04.md`, `SPEC-12-2026-12-04.md`, `SPEC-13-2026-12-04.md`

- [x] Add explicit partial status to SPEC-08's real Reservation-format compatibility gate and preserve SPEC-10 T10-05 as NOT RUN.
- [x] Record exact per-case results, commands, database cleanup, builds/typecheck/lint/audit, and which SPEC-08/10-dependent gates remain deferred.
- [x] Run the full project test suite on isolated PostgreSQL, `bun run typecheck`, `bun run lint`, `bun audit`, production builds, `git diff --check`, and image/artifact secret checks. Task-only test credentials, logs, and the disposable PostgreSQL container were removed after evidence capture.
- [x] Review only after implementation and evidence are complete; the reviewer confirmed the stale user/signature DELETE grant issue is resolved. Do not stage or overwrite the pre-existing SPEC-06–10 work without authorization.
