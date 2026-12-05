# BRT project handoff — 2026-12-05

This report is the handoff entry point for continuing BRT on another machine or with another AI. Read it together with the linked SPEC/TEST documents and the latest branch source.

## GitHub and checkout

- Repository: `thienty1207/Outlook-tools-website`.
- Handoff branch: `codex/spec09-quick-cfm`. Checkout this branch to get the current source and this report.
- Self-check checkout on 2026-12-05: HEAD `cfe76480f27f616020865283ba354a1e87745c13`, same commit as `origin/main`. This was the baseline before the follow-up changes recorded below.
- The source baseline before this handoff was `1840bb7716f148e4ecf13628af8dd0e7a94f1abd`; later local implementation and evidence were built on that branch.
- `main` is the publication branch; verify its latest commit and CI status when resuming.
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
- **SPEC-10 — PARTIAL.** A supplementary Outlook Web paste check on Linux passed on 2026-12-05 (see `docs/execution/SPEC-10-2026-12-05-outlook-web-linux.md`): the copied subject and CFM body rendered with the table, Vietnamese accents and signature. T10-05 against the target Windows Outlook client remains NOT RUN; this does not close the gate.
- **SPEC-11 — automated technical scope PASS.** T11-01–T11-06 and Settings E2E pass on the 2026-12-05 full regression. Production business configuration stays owner-controlled.
- **SPEC-12 — PARTIAL.** Local hardening passes, and the current dependency audit passes after the minimatch update. Production-origin/log review, full history secret scan and T12-06 remain open; T12-06 depends on T10-05 and owner/proxy/backup review.
- **SPEC-13 — PARTIAL/BLOCKED.** Local Docker/Compose/image-content and regression checks pass. GitHub CI for the published baseline is still red; its test-order defect is fixed in this source; a successful remote rerun remains to be verified. No live host, proxy, public route, tunnel, backup/restore, performance, or owner-release sign-off was exercised. T13-09 remains blocked; T12-06/T13-09 are affected by the SPEC-10 Outlook gate.

## Latest verified execution

### Follow-up — 2026-12-05

- Further restore check: streamed `pg_dump -Fc` of the isolated `brt_client_review_test` database into a separate `brt_restore_check_test` database; restore completed with 21 public tables, 0 properties and 0 templates. The restore database was dropped. This check used the existing synthetic preview database; it did not verify nonempty BRT revision preservation, Restic on that dump, RTO, or an approved off-host destination, so T13-05 remains incomplete.

- `minimatch` was updated from 11.0.9 to 11.0.10 in `bun.lock`; `bun audit` now reports 0 vulnerabilities across 296 packages. Lint and typecheck passed. Check the latest Git commit and remote CI for publication status.
- An isolated PostgreSQL 16 container successfully dumped and restored a synthetic two-row revision table (restored count 2, revision sum 10). A separate temporary Restic repository successfully backed up and restored a synthetic file; both temporary environments were removed. This is a technical smoke check, not the full T13-05 BRT backup/restore, production backup destination, or RTO acceptance.
- Production ingress/TLS, live host, tunnel/4G, full Git-history secret scan, load test and Windows Outlook gate remain open. SPEC-12 and SPEC-13 remain PARTIAL; SPEC-11 automated scope remains PASS.

Rechecked on 2026-12-05 with a new isolated loopback PostgreSQL 16 test database and Playwright Chromium:

- Full regression: **260 passed, 0 failed** — 140 unit, 17 database/migration, 66 PostgreSQL/API integration, 1 built-server HTTP smoke, and 36 Playwright tests. TEST-11's 9 PostgreSQL/API cases and Settings E2E passed.
- `bun run typecheck`, `bun run lint`, `bun run build`, Docker build/runtime-content check, Compose config validation with temporary synthetic secrets and reserved `.invalid`/loopback values, and `git diff --check`: PASS. No deployment was run.
- Earlier `bun audit` before the update: **FAIL — one low finding**, `GHSA-3924-r96c-gp9w`, resolved `minimatch@11.0.9`; GitHub lists `11.0.10` as patched. The lockfile traces it to root development lint/typecheck tooling, and a read-only check found `minimatch` absent from the production runtime image. The lockfile was not changed during this verification-only task. See the [GitHub advisory](https://github.com/advisories/GHSA-3924-r96c-gp9w).
- PostgreSQL verified the app role cannot `DELETE` rows from `user`, `signatures`, or `payment_profiles`; re-running the grant utility revokes stale direct `DELETE` grants on `user` and `signatures`.
- After tests, all 21 business/auth/audit tables in the isolated DB had **0 rows**. The test fixtures/accounts cleaned themselves up. The temporary DB container is stopped after evidence capture; no production DB was used.
- The GitHub Actions run for published commit `cfe7648` had failed because the static-shell unit test expected `apps/web/dist/index.html` before CI's build step. The test now creates and cleans an isolated temporary SPA shell. Local full regression passes; remote CI must be checked on the commit containing the fix.
- Browser regression also exposed a real mobile layout defect: the open Manage menu could cover the logout action. The topbar now uses a two-row grid on narrow screens; Catalog, Settings and Templates checks pass after the change.

Execution details: [SPEC-11](docs/execution/SPEC-11-2026-12-04.md), [SPEC-12](docs/execution/SPEC-12-2026-12-04.md), [SPEC-13](docs/execution/SPEC-13-2026-12-04.md), [TEST-02](BRT_Spec_Pack_v1.2/tests/TEST-02-database.md), [TEST-08](BRT_Spec_Pack_v1.2/tests/TEST-08-booking-parser.md), and [TEST-10](BRT_Spec_Pack_v1.2/tests/TEST-10-workspace-clipboard.md).

## Continue from here

1. Keep SPEC-08 and SPEC-10 marked partial until their actual acceptance gates are run.
2. Obtain a complete synthetic Reservation example and delimiter decision, then execute the SPEC-08 compatibility gate.
3. Run T10-05 on the intended Windows/Outlook client and record client/version, paste mode, table/formatting/signature results.
4. Complete SPEC-12/13 live gates only in the owner-approved host/network/backup environment. Do not invent business data to get past missing approvals.
5. For local regression, configure the required `BRT_TEST_DATABASE_URL`, `BRT_TEST_APP_DATABASE_URL`, `BRT_TEST_CLEANUP_DATABASE_URL`, and test-only auth secret for an isolated loopback `_test` database; set `BRT_REQUIRE_SETTINGS_TRANSFER_TEST_DB=1` so TEST-11 cannot silently skip. Do not reuse production credentials.
