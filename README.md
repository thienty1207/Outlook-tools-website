# Baron Reservation Toolkit (BRT)

BRT is an internal tool for preparing reservation emails and CFM letters. Staff review and send correspondence through Outlook.

## Business boundary

BRT is not a booking engine, pricing engine, or reservation management system. Room prices are entered and confirmed by staff. Surcharge prices come from an approved catalog. The application may recognize values, validate them, normalize their display format, and insert supplied values into an approved template.

The application must not calculate room prices, booking totals, surcharge totals, tax, VAT, discounts, or debt. It must not infer a price or fill in missing information. Preserve the existing 42 business functions; infrastructure work does not add business features.

## Current CFM template source

The project has selected `BRT_Spec_Pack_v1.2/wordBWPtemplates/Final Confirmation Templates.docx` as the current reference for four forms: Resort/Villa in Vietnamese/English. It supersedes the four earlier separate Word forms. Keep the source DOCX local: it contains fixed business/payment details and is excluded from Git, tests, production migrations, UI bundles, and release artifacts. This reference does not seed a new database; approved templates must be configured explicitly, and an unconfigured database stays empty.

## Project-wide data policy

Production:

- Do not use fabricated business data, seed business rows, demo accounts, guessed hotel prices/policies/templates, or fallback business content. Never put a fabricated record into production migrations, production seed commands, the production UI, or release artifacts.
- A fresh database has no business rows. Upgrades preserve existing approved values and do not add fabricated rows. When approved data is missing, show an empty/unconfigured state and block workflows that require it.
- No real customer, personal, payment, or other sensitive data may be committed to Git or copied into tests, logs, screenshots, traces, reports, or build artifacts.

Testing:

- Synthetic test fixtures and test accounts are allowed only in isolated test environments. Database integration tests use real PostgreSQL, never SQLite or an in-memory substitute.
- Fixtures may cover property, room/service codes, dates, rates, revisions, authentication, RBAC, and other behavior under test. Use clearly synthetic values; never use actual customer or sensitive real data as a test substitute.
- Create test rows only in the test database and automatically clean them after each test/run using transactions, teardown, or disposable databases/containers. Keep fixture builders under test-only paths; do not import them into production code.
- Test fixtures do not belong in production migrations, production seeds, production UI, or release artifacts. Production build verification must confirm they are excluded.
- Browser tests may disable trace/screenshot/video and page snapshots where output could expose entered values; keep logs and failure messages free of private data. Synthetic test values may be present only in isolated test outputs that are not shipped.

## Locked stack

- Bun workspace and TypeScript strict
- Svelte 5, Vite, Tailwind CSS, and shadcn-svelte conventions
- Hono API, Zod contracts, PostgreSQL, Drizzle ORM with Bun SQL
- Better Auth's PostgreSQL Drizzle adapter for identity
- Bun Test and Playwright Test under Bun
- Modular monolith; the API serves the built SPA in production

Exact package versions are pinned in workspace manifests and `bun.lock`. Use Bun 1.4.5, matching `packageManager`.

## Design system

Professional internal productivity tool, with compact information density and a split-pane draft/preview workspace. Use Inter, Lucide icons, restrained blue `#245675`, neutral surfaces, light/dark themes, responsive layouts, keyboard-friendly controls, minimal motion, and shared design tokens. Target WCAG 2.2 AA. Do not add KPI dashboards or decorative charts.

SPEC-01 creates the app shell only. Email and CFM business workflows are implemented by their owning specifications; this foundation does not generate or store correspondence.

## Workspace

```text
apps/web/             Svelte SPA and design tokens
apps/api/             Hono app, health routes, static serving
packages/contracts/   shared Zod contracts
packages/domain/      pure business functions (added by owning specs)
packages/db/          Bun SQL, Drizzle and auth adapter wiring
tests/                unit, integration and built-server tests
BRT_Spec_Pack_v1.2/   specifications and test contracts
```

## Local development

Requirements: Bun 1.4.5. PostgreSQL is needed for a healthy readiness check. SPEC-02 defines schema and migrations only; a fresh database has no business records, and upgrades add no fabricated records.

Initial host preflight on 29/11/2026 found PostgreSQL inactive and Docker API access denied for the current user. On 30/11/2026, Docker access worked and a temporary PostgreSQL container passed the readiness check; no system settings were changed. See [the host inventory](BRT_Spec_Pack_v1.2/README.md#3a-host-environment-inventory--source-of-truth) and [TEST-01 evidence](BRT_Spec_Pack_v1.2/tests/TEST-01-foundation.md).

```bash
bun install --frozen-lockfile
cp .env.example .env
```

The example environment intentionally has blank database/auth values and no default account or password. The steps below create a local-only PostgreSQL database and first admin. Do not use this local database or its credentials in production.

### Local SPEC-03 login setup

Start an isolated local PostgreSQL container. Choose a local-only password; the terminal prompt does not echo it:

```bash
read -rsp "Local PostgreSQL admin password: " BRT_LOCAL_PG_PASSWORD; printf '\n'
docker run --name brt-dev-db --publish 127.0.0.1:55432:5432 \
  --env POSTGRES_PASSWORD="$BRT_LOCAL_PG_PASSWORD" --detach postgres:16-alpine
unset BRT_LOCAL_PG_PASSWORD
docker exec -it brt-dev-db psql -U postgres -d postgres
```

At the `psql` prompt, create separate migration and application roles, then set their passwords through psql's hidden prompts:

```sql
CREATE ROLE brt_migrator LOGIN CREATEDB;
CREATE ROLE brt_app LOGIN;
CREATE DATABASE brt_dev OWNER brt_migrator;
GRANT CONNECT ON DATABASE brt_dev TO brt_app;
\password brt_migrator
\password brt_app
\q
```

In the same terminal, enter the two passwords you just set, configure a fresh auth secret, migrate, then grant only the application table access needed by the current SPECs:

```bash
read -rsp "brt_app password: " BRT_APP_PASSWORD; printf '\n'
read -rsp "brt_migrator password: " BRT_MIGRATOR_PASSWORD; printf '\n'
export APP_ENV=development
export APP_ORIGIN=http://127.0.0.1:5173
export HOST=127.0.0.1
export PORT=3000
export DATABASE_URL="postgres://brt_app:${BRT_APP_PASSWORD}@127.0.0.1:55432/brt_dev"
export AUTH_SECRET="$(openssl rand -hex 32)"
MIGRATION_DATABASE_URL="postgres://brt_migrator:${BRT_MIGRATOR_PASSWORD}@127.0.0.1:55432/brt_dev" bun run db:migrate
unset BRT_MIGRATOR_PASSWORD
docker exec -it brt-dev-db psql -U postgres -d brt_dev
```

At the second `psql` prompt, grant the app role authentication, audit, Knowledge Base, Catalog, Templates, and Settings transfer API access, then exit:

```sql
GRANT USAGE ON SCHEMA public TO brt_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public."user", public.session, public.account, public.verification, public.auth_login_limits
TO brt_app;
GRANT SELECT, INSERT ON TABLE public.audit_events TO brt_app;
GRANT SELECT, INSERT ON TABLE public.settings_import_batches TO brt_app;
GRANT SELECT ON TABLE
  public.properties, public.knowledge_topics, public.content_revisions,
  public.content_revision_aliases
TO brt_app;
GRANT SELECT, INSERT, UPDATE ON TABLE public.room_types, public.service_codes TO brt_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.aliases TO brt_app;
GRANT SELECT, INSERT, UPDATE ON TABLE public.service_rate_revisions TO brt_app;
GRANT INSERT ON TABLE public.properties, public.knowledge_topics TO brt_app;
GRANT INSERT, UPDATE ON TABLE public.content_revisions TO brt_app;
GRANT INSERT, DELETE ON TABLE public.content_revision_aliases, public.aliases TO brt_app;
GRANT SELECT, INSERT, UPDATE ON TABLE public.templates, public.payment_profiles, public.signatures TO brt_app;
\q
```

Back in the same terminal, run the hidden-password bootstrap and start the website:

```bash
bun run auth:provision-initial-admin
bun run dev
```

The bootstrap asks for a display name, email, and a 16+ character password twice without echo. It refuses if any user row exists and has no default credential. Open [http://127.0.0.1:5173/login](http://127.0.0.1:5173/login) and enter the email/password you supplied. Only admins see **User management**. **Knowledge Base** is at [http://127.0.0.1:5173/knowledge-base](http://127.0.0.1:5173/knowledge-base); **Catalog** is at [http://127.0.0.1:5173/catalog](http://127.0.0.1:5173/catalog). Enter only owner-approved property codes, labels, service rates, inclusions, policy references and aliases. Catalog lookup requires an explicit property, locale and date or stay window. Fresh databases stay empty until an operator adds real information. Vite listens on `127.0.0.1:5173` and proxies `/api` to Hono on `127.0.0.1:3000`. Keep the terminal with exported variables open while using `bun run dev`. Stop the local DB later with `docker stop brt-dev-db`; `docker start brt-dev-db` preserves its local container data. Never use a production or shared database for tests. Production role grants and deployment provisioning remain with SPEC-13.

### Production proxy identity for login rate limits

Production startup requires `TRUSTED_PROXY_ADDRESSES`: a comma-separated list of exact, stable IP addresses that the API sees as the socket peer for the ingress proxy. Only a request from one of those peers may supply a single valid `CF-Connecting-IP` address. A missing or invalid client address from a trusted peer returns generic 503 before rate limiting; it never falls back to the shared proxy address. The API ignores `X-Forwarded-For` and ignores `CF-Connecting-IP` from every other peer. Set these values only after inspecting the deployed network, confirming the app is reachable only through the ingress proxy, and confirming that proxy overwrites or validates the client-IP header. Do not guess the addresses; verify the production path and spoof rejection under [T13-03](BRT_Spec_Pack_v1.2/tests/TEST-13-deployment-operations.md). Local development leaves this setting blank and uses the direct socket peer.

Install the pinned Playwright Chromium binary once before browser tests:

```bash
bunx --bun playwright install chromium
```

This downloads browser binaries to the user cache; it does not install operating-system packages.

For a local production build:

```bash
bun run build
bun run start
```

Set `DATABASE_URL` to the application role on a local or isolated PostgreSQL instance before starting the API. Startup fails safely if it is absent. `HOST` defaults to loopback; do not set it to `0.0.0.0` for this local workflow. Production credentials, public routing, and deployment are outside SPEC-01/02.

Apply schema migrations as a separate one-off step using the migration role. Set both `DATABASE_URL` (application role) and `MIGRATION_DATABASE_URL` (migration role) for the same database, then run `bun run db:migrate`. The command rejects identical roles, a superuser, or an application role with database/schema `CREATE` privileges. Never run migrations against production as part of app startup.

## Commands

| Command | Purpose |
|---|---|
| `bun run dev` | Start loopback Vite and Hono development servers |
| `bun run build` | Build the SPA and Bun API bundle |
| `bun run typecheck` | Run TypeScript and Svelte diagnostics |
| `bun run lint` | Lint workspace source |
| `bun run test:unit` | Run pure unit tests |
| `bun run test:integration` | Build the real web artifact, then run API and adapter integration tests; provide both database URLs to include identity cases |
| `bun run test:identity` | Run SPEC-03 auth tests; requires separate `BRT_TEST_DATABASE_URL` and `BRT_TEST_APP_DATABASE_URL` role URLs for one isolated loopback PostgreSQL `_test` database |
| `bun run test:database` | Run PostgreSQL migration/schema checks; requires a pristine isolated loopback `_test` database and separate role URLs in `BRT_TEST_DATABASE_URL` and `BRT_TEST_APP_DATABASE_URL` |
| `bun run test:e2e` | Build and test login/protected routes; requires separate role URLs in `BRT_TEST_DATABASE_URL` and `BRT_TEST_APP_DATABASE_URL`, plus test-only `BRT_TEST_AUTH_SECRET` |
| `bun run test` | Run unit, migration, PostgreSQL/API, smoke, and browser suites; the browser-test database is migrated after the pristine migration suite |
| `bun run db:migrate` | Apply versioned schema-only migrations using separate application and migration roles |
| `bun run auth:provision-initial-admin` | Create the first admin from an interactive hidden-password prompt; only succeeds while the user table is empty |

## Quick CFM

The protected `/cfm` page is available after sign-in. Select the property, language, Resort/Villa variant and applicable date, then parse a line in BRT's labelled `|` format or enter details explicitly. Review the parsed fields, enter the CFM confirmation number separately, and select an approved policy before generating. The parser does not claim to understand arbitrary Reservation shorthand; SPEC-08 documents the supported labels and syntax. The generator uses current approved catalog and template data; blank/unconfigured sources block generation. Preview stays in page memory. Copy/send is tested in SPEC-10. See [SPEC-08](BRT_Spec_Pack_v1.2/specs/SPEC-08-booking-parser.md), [SPEC-09](BRT_Spec_Pack_v1.2/specs/SPEC-09-quick-cfm.md), and [TEST-09](BRT_Spec_Pack_v1.2/tests/TEST-09-quick-cfm.md).

## Configuration and data safety

`.env.example` has blank database/auth values and no password or default account. API startup requires a database URL and `AUTH_SECRET`; login throttling and per-user generation throttling require a secret of at least 32 characters, and production rejects the example placeholder and any shorter secret. Auth attempts are keyed by HMAC digests; CFM and email generation are limited to 60 requests per user per minute by default. Keep `.env`, database dumps, private hotel templates, and actual guest/payment/sensitive data out of Git. Synthetic fixtures may live under test-only paths and run only in isolated PostgreSQL tests with automatic cleanup; never use real customer data. Production migrations/UI/releases contain no test rows or fabricated business content. The API validates configuration at startup and does not return secrets or connection details from health endpoints. Server process time is UTC; business dates use `Asia/Ho_Chi_Minh` in the owning business specifications.

The application is not deployed or publicly served by SPEC-01. Source control hosting does not enable the application; production release requires the separate release gates in the specification pack.

## Current implementation phase

SPEC-01 through SPEC-07 are accepted for their implemented scope. SPEC-06 T06-07 closes with the user's selection of `Final Confirmation Templates.docx`, source layout inspection and isolated runtime field-mapping tests; actual production rows stay empty until configured by an administrator. **SPEC-08 remains PARTIAL:** automated T08-01–T08-11 pass for BRT's labelled format, but Reservation shorthand and its delimiter have not been verified. **SPEC-10 remains PARTIAL:** T10-05 real Windows/Outlook paste is NOT RUN. SPEC-09 T09-01P passes parse → staff review → generation in the documented BRT format; this does not close either operational gate. SPEC-11 transfer/audit and SPEC-12 local hardening are implemented and tested; production content, origin, proxy, log review and Outlook-dependent acceptance remain owner/release gates. SPEC-13 now has a pinned multi-stage Docker image, isolated Compose services, a separate migrator, CI workflow and runbook; it has not been deployed to the shared host or public ingress. Latest full isolated PostgreSQL/browser regression: **260 passed, 0 failed** (140 unit, 17 database/migration, 66 integration, 1 built-server smoke, 36 Playwright). The scope remains the same 42 business functions and locked stack. See [SPEC-08](BRT_Spec_Pack_v1.2/specs/SPEC-08-booking-parser.md), [TEST-08](BRT_Spec_Pack_v1.2/tests/TEST-08-booking-parser.md), [SPEC-09](BRT_Spec_Pack_v1.2/specs/SPEC-09-quick-cfm.md), [SPEC-10](BRT_Spec_Pack_v1.2/specs/SPEC-10-workspace-clipboard.md), [TEST-10](BRT_Spec_Pack_v1.2/tests/TEST-10-workspace-clipboard.md), [SPEC-11](BRT_Spec_Pack_v1.2/specs/SPEC-11-settings-transfer.md), [SPEC-12](BRT_Spec_Pack_v1.2/specs/SPEC-12-privacy-security.md), [SPEC-13](BRT_Spec_Pack_v1.2/specs/SPEC-13-deployment-operations.md), [operations runbook](ops/runbook.md), [SPEC-11 evidence](docs/execution/SPEC-11-2026-12-04.md), [SPEC-12 evidence](docs/execution/SPEC-12-2026-12-04.md), and [SPEC-13 evidence](docs/execution/SPEC-13-2026-12-04.md).

For the Windows PostgreSQL setup and the required Outlook Desktop T10-05 smoke test, follow the [Windows handoff checklist](HANDOFF.md#windows-outlook-desktop-smoke-test-next-task). Do not mark T10-05 PASS until it is run on the intended Outlook client.

Current SPEC-08 parser and test results are tracked in [SPEC-08 execution evidence](docs/execution/SPEC-08-2026-12-03.md).

SPEC-10 final-review follow-up: fixed stale Email generation responses, template text decoding/signature line breaks, workspace entry links, Settings empty state, and page-level property/language scope. T10-04 verifies actual Tab navigation. The current full regression passed **260 automated tests** on isolated PostgreSQL (140 unit, 17 database/migration, 66 integration, 1 built-server smoke, 36 Playwright). T10-05 still requires a real Windows/Outlook paste check.
