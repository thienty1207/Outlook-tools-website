# Baron Reservation Toolkit (BRT)

BRT is an internal tool for preparing reservation emails and CFM letters. Staff review and send correspondence through Outlook.

## Business boundary

BRT is not a booking engine, pricing engine, or reservation management system. Room prices are entered and confirmed by staff. Surcharge prices come from an approved catalog. The application may recognize values, validate them, normalize their display format, and insert supplied values into an approved template.

The application must not calculate room prices, booking totals, surcharge totals, tax, VAT, discounts, or debt. It must not infer a price or fill in missing information. Preserve the existing 42 business functions; infrastructure work does not add business features.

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

Professional internal productivity tool, with compact information density and a split-pane draft/preview workspace. Use Inter, Lucide icons, primary navy `#1E3A5F`, neutral surfaces, light/dark themes, desktop-first responsive layout, keyboard-friendly controls, minimal motion, and shared design tokens. Target WCAG 2.2 AA. Do not add KPI dashboards or decorative charts.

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
bun run dev
```

The development servers bind to loopback: Vite at `127.0.0.1:5173` and Hono at `127.0.0.1:3000`. The Vite server proxies `/api` to Hono. The app can start without a live PostgreSQL service, but `/api/health/ready` will return `503` until the configured database accepts the health query. Do not use a production database for tests.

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
| `bun run test:e2e` | Build and test HTTP routing; requires isolated PostgreSQL `BRT_TEST_APP_DATABASE_URL` and test-only `BRT_TEST_AUTH_SECRET` |
| `bun run test` | Run unit, integration, and e2e suites; identity cases require both role URLs and e2e requires the app URL plus test-only auth secret |
| `bun run db:migrate` | Apply versioned schema-only migrations using separate application and migration roles |

## Configuration and data safety

`.env.example` contains technical configuration placeholders only. API startup requires `AUTH_SECRET`; production also rejects the placeholder and any secret shorter than 32 characters. Keep `.env`, database dumps, private hotel templates, and actual guest/payment/sensitive data out of Git. Synthetic fixtures may live under test-only paths and run only in isolated PostgreSQL tests with automatic cleanup; never use real customer data. Production migrations/UI/releases contain no test rows or fabricated business content. The API validates configuration at startup and does not return secrets or connection details from health endpoints. Server process time is UTC; business dates use `Asia/Ho_Chi_Minh` in the owning business specifications.

The application is not deployed or publicly served by SPEC-01. Source control hosting does not enable the application; production release requires the separate release gates in the specification pack.

## Current implementation phase

SPEC-01 is implemented and accepted; SPEC-02 is accepted for its schema/migration scope using isolated PostgreSQL evidence. The SPEC-09 CFM-audit and SPEC-13 production-operations subcases remain deferred to those phases. SPEC-03's first auth/session/API-guard slice is in progress; the remaining identity scope, 42 business functions, and deployment are not implemented. See [SPEC-01](BRT_Spec_Pack_v1.2/specs/SPEC-01-foundation.md), [SPEC-02](BRT_Spec_Pack_v1.2/specs/SPEC-02-database.md), [TEST-02 evidence](BRT_Spec_Pack_v1.2/tests/TEST-02-database.md), and [TEST-03](BRT_Spec_Pack_v1.2/tests/TEST-03-identity.md).
