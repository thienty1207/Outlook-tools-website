# BRT project handoff — 2026-12-06

This report is the handoff entry point for continuing BRT on another machine or with another AI. Read it together with the linked SPEC/TEST documents and the latest branch source.

## GitHub and checkout

- Repository: `thienty1207/Outlook-tools-website`.
- Work branch: `codex/spec09-quick-cfm`, based on `origin/main` at `47c888bc333b90a6281c6eaebc8afbe7a75b885c` before the 2026-12-06 UI and handoff update. The UI and Windows checklist are published on `main` in commit `ebc262f`; on another machine, fetch and use the latest `origin/main`, then verify its commit before testing.
- `main` is the publication branch. GitHub Actions run `47623885969` passed for `ebc262f` on 2026-12-06, including browser tests and the production image checks. Check CI again if a newer commit appears.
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

## UI refresh and Windows handoff — 2026-12-06

- Applied the Taste Skill visual direction across the existing Svelte frontend: quieter neutral surfaces, consistent blue accent, restrained borders, clearer form controls, reduced empty-state height, and preserved light/dark styling. The client home still leads with Email and Quick CFM. Changes are visual only; business behavior, approved-data rules, 42 functions, and the tech stack are unchanged.
- Evidence from the Linux checkout on 2026-12-05/06: visually opened Workspace, Email, Quick CFM, Knowledge Base, Catalog, and Settings. `bun run typecheck`, `bun run lint`, `bun run build`, and `git diff --check` passed. GitHub Actions run `47623885969` passed its published commit checks. On Windows, T10-05 rich HTML paste passed in New Outlook; the test draft is absent, BRT/PostgreSQL processes are stopped, session credentials are cleared, and all temporary PostgreSQL test artifacts were removed and verified absent. See the Windows evidence file below. Production/business data remains empty.
- The Windows line-ending assertions are fixed and the full browser suite passed 36/36.

### Windows Outlook Desktop smoke test procedure

Use this checklist for future Windows Outlook runs on the owner's machine:

1. Confirm Bun `1.4.5`, PostgreSQL `16`, and the Outlook Desktop client the owner actually uses. Record Windows build, Outlook edition (classic or new), Outlook version/build, browser version, and BRT commit. If PostgreSQL is absent, install PostgreSQL 16 with the official Windows installer. If Docker Desktop is already working, a loopback-only disposable PostgreSQL 16 container with a temporary storage mount is also acceptable. Keep PostgreSQL bound to `127.0.0.1`; do not expose it to the LAN or connect to a shared/production database.
2. Create one disposable database named `brt_windows_outlook_test` and separate PostgreSQL roles: a migration/fixture role (with `CREATEDB` for temporary databases made by the tests), a least-privilege application role, and the local `postgres` administrator for test cleanup. Grant the app role `CONNECT` to the test database; `tests/e2e/prepare-test-db.ts` grants the application table privileges. The app and migration URLs must use different roles on the same loopback `_test` database. The cleanup URL must use the local `postgres` role and connect to the `postgres` database. Use generated local-only URL-safe passwords.

   Example SQL to run as the local PostgreSQL administrator (replace the two password placeholders with freshly generated local-only values):

   ```sql
   CREATE ROLE brt_test_migrator LOGIN CREATEDB PASSWORD '<local-migrator-password>';
   CREATE ROLE brt_test_app LOGIN PASSWORD '<local-app-password>';
   CREATE DATABASE brt_windows_outlook_test OWNER brt_test_migrator;
   GRANT CONNECT ON DATABASE brt_windows_outlook_test TO brt_test_app;
   ```
3. In a PowerShell session, set these process-only variables. Do not put test credentials in Git or a shared `.env`:

   ```powershell
   $env:BRT_TEST_DATABASE_URL = "postgres://brt_test_migrator:<local-password>@127.0.0.1:5432/brt_windows_outlook_test"
   $env:BRT_TEST_APP_DATABASE_URL = "postgres://brt_test_app:<local-password>@127.0.0.1:5432/brt_windows_outlook_test"
   $env:BRT_TEST_CLEANUP_DATABASE_URL = "postgres://postgres:<local-admin-password>@127.0.0.1:5432/postgres"
   $env:BRT_TEST_AUTH_SECRET = "<fresh random secret, at least 32 characters>"
   $env:BRT_REQUIRE_SETTINGS_TRANSFER_TEST_DB = "1"
   ```

4. From the repository root, run `bun install --frozen-lockfile`. If Playwright Chromium is not installed, run `bunx --bun playwright install chromium`. Run `bun run test` only with the three local URLs above. This runs unit, PostgreSQL migration, API integration, built-server, and browser tests. Capture the command summary and confirm teardown/cleanup succeeds; never mark a skipped database-dependent case as PASS.
5. For the manual Outlook paste, use the same disposable `_test` database as the local BRT app. In PowerShell, set the app variables and start BRT:

   ```powershell
   $env:APP_ENV = "development"
   $env:APP_ORIGIN = "http://127.0.0.1:5173"
   $env:HOST = "127.0.0.1"
   $env:PORT = "3000"
   $env:DATABASE_URL = $env:BRT_TEST_APP_DATABASE_URL
   $env:AUTH_SECRET = $env:BRT_TEST_AUTH_SECRET
   bun run dev
   ```

   Create a disposable synthetic account with `role=user` using the test-only fixture helper in `tests/e2e/identity-fixtures.ts`, then open the Quick CFM route directly at `http://127.0.0.1:5173/cfm`. Exercise the regular user workspace rather than the admin UI.
6. Configure only clearly labeled synthetic test property, room/service/rate, policy, CFM template, and signature records inside this disposable test database. The parser input format is documented in SPEC-08 and `tests/fixtures/spec08-booking-samples.ts`; do not claim support for unverified Reservation shorthand. Do not copy the private Word templates or any customer, payment, or sensitive real data into the fixture. These values exist solely to make a test preview and must never be committed or used in production.
7. In the browser, generate a Quick CFM that visibly contains a table, Vietnamese diacritics, policy text, and the synthetic signature. Click **Copy body to Outlook**; copy the subject separately. Paste into a new, unsent message in the installed Outlook Desktop app. Check table rows/columns, Vietnamese text, line breaks/policy text, signature, and whether Outlook pasted HTML or plain text. Do not send the message. Record the client/build, browser, paste mode, observed result, and any formatting differences. Discard the unsent draft after checking.
8. Write the evidence to `docs/execution/SPEC-10-2026-12-06-windows-outlook.md`; update T10-05 in `BRT_Spec_Pack_v1.2/tests/TEST-10-workspace-clipboard.md` and this handoff with the actual result. Mark T10-05 PASS only if the specified Outlook Desktop paste was observed and recorded; otherwise record FAIL/BLOCKED/NOT RUN with the reason. Leave SPEC-10 partial on failure or if unrun, and leave dependent T12-06/T13-09 deferred until their separate gates pass.
9. Cleanup: discard the draft, stop the local BRT processes, close PostgreSQL connections, drop only `brt_windows_outlook_test`, and remove the temporary roles only if this run created them. If a disposable container was used, stop and remove it and its temporary storage. Verify the test database is gone, and remove temporary credentials from the PowerShell session. Preserve the sanitized test summary/evidence, not screenshots or traces containing passwords or personal data.

## Current SPEC status

- **SPEC-08 — PARTIAL.** Automated parser tests pass for BRT's labelled `|` format. Reservation shorthand and its delimiter have not been validated. SPEC-11 alias transfer does not verify Reservation input compatibility; real booking operation/release checks remain deferred.
- **SPEC-10 — PASS.** T10-01–06 passed for the tested scope. Windows T10-05 passed in New Outlook 1.2026.1026.100 with an isolated PostgreSQL 16.16 database and synthetic `role=user` fixture. The draft is absent, all test services are stopped, and temporary test artifacts were removed and verified absent. CRLF/LF assertions are normalized in Quick CFM and Email composer tests; the full browser suite passed 36/36. Evidence: `docs/execution/SPEC-10-2026-12-06-windows-outlook.md`.
- **SPEC-11 — automated technical scope PASS.** T11-01–T11-06 and Settings E2E pass on the 2026-12-05 full regression. Production business configuration stays owner-controlled.
- **SPEC-12 — PARTIAL.** Local hardening passes, and the current dependency audit passes after the minimatch update. Production-origin/log review, full history secret scan, and T12-06 owner/proxy/backup review remain open. Windows Outlook T10-05 passed.
- **SPEC-13 — PARTIAL/BLOCKED.** Local Docker/Compose/image-content and regression checks pass. GitHub Actions run `47623885969` passed for commit `ebc262f`, including production-image checks. No live host, proxy, public route, tunnel, backup/restore, performance, or owner-release sign-off was exercised. T13-09 remains blocked by those separate live release gates.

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

1. Keep SPEC-08 partial; SPEC-10 is complete for its stated test scope.
2. Continue with the SPEC-08 Reservation input compatibility gate, then the separate SPEC-12/13 production and owner-review gates.
3. Separately obtain a complete synthetic Reservation example and delimiter decision, then execute the SPEC-08 compatibility gate.
4. Complete SPEC-12/13 live gates only in the owner-approved host/network/backup environment. Do not invent business data to get past missing approvals.
5. For local regression, configure the required `BRT_TEST_DATABASE_URL`, `BRT_TEST_APP_DATABASE_URL`, `BRT_TEST_CLEANUP_DATABASE_URL`, and test-only auth secret for an isolated loopback `_test` database; set `BRT_REQUIRE_SETTINGS_TRANSFER_TEST_DB=1` so TEST-11 cannot silently skip. Do not reuse production credentials.
