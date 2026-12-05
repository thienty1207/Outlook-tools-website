# BRT project handoff — 2026-12-05

This report is the handoff entry point for continuing BRT on another machine or with another AI. Read it together with the linked SPEC/TEST documents and the latest branch source.

## GitHub and checkout

- Repository: `thienty1207/Outlook-tools-website`.
- Handoff branch: `codex/spec09-quick-cfm`. Checkout this branch to get the current source and this report.
- The source baseline before this handoff was `1840bb7716f148e4ecf13628af8dd0e7a94f1abd`; later local implementation and evidence were built on that branch.
- `main` is a separate branch and is not the handoff branch. Do not assume main contains the latest SPEC-11–13 work.
- `node_modules` and other installed dependencies are excluded. No production/test credentials are included.
- Five untracked template documents exist in a separate local checkout under `BRT_Spec_Pack_v1.2/wordBWPtemplates/`; they are not part of this code publication. Treat them as private business source and do not add them to Git or release artifacts without explicit owner classification and approval.

## Project constraints

- Preserve the 42 business functions and the existing Svelte 5, Hono, Bun, PostgreSQL, and Drizzle stack.
- Production has no fabricated business data, business seed rows, demo accounts, guessed rates/policies/templates, or fallback business content. New production databases remain empty; missing approved data yields empty/unconfigured states.
- Synthetic fixtures and test accounts are allowed only in isolated test environments using real PostgreSQL. Never use real customer or sensitive data as fixtures. Test records must be cleaned after runs and must not enter production migrations, UI, images, or releases.

## Client-first workspace update — 2026-12-05

- The authenticated home page is now a staff-first correspondence workspace with two clear actions: Email and Quick CFM. The primary navigation shows Workspace, Email, and Quick CFM; editor/admin roles get a grouped Manage menu for Knowledge Base, Catalog, Templates, and (admin only) User management. Settings stays available from the account bar. Existing API authorization and the 42-function scope are unchanged.
- BRT still does not manage reservations or store booking history. Production shows no booking samples; it remains empty/unconfigured until approved business content is entered.
- Ten `TEST-BOOKING-*` synthetic lines live only in `tests/fixtures/spec08-booking-samples.ts` and are exercised by `tests/unit/booking-parser.test.ts`. They use fields from SPEC-08 and BRT's labelled line format; they were not copied from the private Word templates and do not establish Reservation shorthand/delimiter compatibility. SPEC-08 remains PARTIAL.
- Evidence on 2026-12-05: booking parser unit suite **18 passed, 0 failed**; `bun run typecheck` passed with 0 Svelte errors/warnings; `bun run lint`, `bun run build`, and `git diff --check` passed. The local role=user workspace was opened after sign-in. Its isolated PostgreSQL 16 tmpfs database had **0 business records**. This is targeted evidence, not a full regression run.
- A temporary role=user preview account exists only in the disposable `brt-client-review-db` container. It is not in Git or production. The supplied `ty@123` identifier was not a valid email and `123` was below the password minimum, so the local preview uses a synthetic login; the credential is in the task chat, never add it to project files. Stop the local dev process and container after review; `--rm` plus tmpfs removes its database.

## Current SPEC status

- **SPEC-08 — PARTIAL.** Automated parser tests pass for BRT's labelled `|` format. Reservation shorthand and its delimiter have not been validated. SPEC-11 alias transfer does not verify Reservation input compatibility; real booking operation/release checks remain deferred.
- **SPEC-10 — PARTIAL.** T10-05, paste into the target Windows/Outlook client, has not run. Chromium clipboard tests are not Outlook evidence.
- **SPEC-11 — technical scope PASS.** T11-01–T11-06 and Settings E2E passed. Production business configuration stays owner-controlled.
- **SPEC-12 — PARTIAL.** Local hardening and tests passed. Production-origin/log review and T12-06 remain open; T12-06 depends on T10-05 and owner/proxy/backup review.
- **SPEC-13 — PARTIAL/BLOCKED.** Docker/Compose, image content, local regression, and runbook checks passed. No live host, proxy, public route, tunnel, backup/restore, performance, or owner-release sign-off was exercised. T13-09 remains blocked; T12-06/T13-09 are affected by the SPEC-10 Outlook gate.

## Latest verified execution

Run on 2026-12-04 with an isolated loopback PostgreSQL 16.16 test container and Playwright Chromium:

- Full regression: **259 passed, 0 failed** — 139 unit, 17 database/migration, 66 PostgreSQL/API integration, 1 built-server HTTP smoke, and 36 Playwright tests.
- `bun run typecheck`, `bun run lint`, `bun run build`, `bun audit` (296 packages, no vulnerabilities), Docker build, Docker runtime-content check, Compose config validation, and `git diff --check`: PASS.
- PostgreSQL verified the app role cannot `DELETE` rows from `user`, `signatures`, or `payment_profiles`; re-running the grant utility revokes stale direct `DELETE` grants on `user` and `signatures`.
- After tests, all 21 checked business/auth/audit tables were empty. The temporary test container, credentials, and generated test summary were removed.
- A code review found the excess DELETE grants; the grant utility and regression test were corrected, and the reviewer confirmed the reported issue was resolved.

Execution details: [SPEC-11](docs/execution/SPEC-11-2026-12-04.md), [SPEC-12](docs/execution/SPEC-12-2026-12-04.md), [SPEC-13](docs/execution/SPEC-13-2026-12-04.md), [TEST-02](BRT_Spec_Pack_v1.2/tests/TEST-02-database.md), [TEST-08](BRT_Spec_Pack_v1.2/tests/TEST-08-booking-parser.md), and [TEST-10](BRT_Spec_Pack_v1.2/tests/TEST-10-workspace-clipboard.md).

## Continue from here

1. Keep SPEC-08 and SPEC-10 marked partial until their actual acceptance gates are run.
2. Obtain a complete synthetic Reservation example and delimiter decision, then execute the SPEC-08 compatibility gate.
3. Run T10-05 on the intended Windows/Outlook client and record client/version, paste mode, table/formatting/signature results.
4. Complete SPEC-12/13 live gates only in the owner-approved host/network/backup environment. Do not invent business data to get past missing approvals.
5. For local regression, configure the required `BRT_TEST_DATABASE_URL`, `BRT_TEST_APP_DATABASE_URL`, `BRT_TEST_CLEANUP_DATABASE_URL`, and test-only auth secret for an isolated loopback `_test` database; set `BRT_REQUIRE_SETTINGS_TRANSFER_TEST_DB=1` so TEST-11 cannot silently skip. Do not reuse production credentials.
