# Baron Reservation Toolkit (BRT)

BRT is an internal tool for preparing reservation emails and CFM letters. Staff review and send correspondence through Outlook.

## Business boundary

BRT is not a booking engine, pricing engine, or reservation management system. Room prices are entered and confirmed by staff. Surcharge prices come from an approved catalog. The application may recognize values, validate them, normalize their display format, and insert supplied values into an approved template.

The application must not calculate room prices, booking totals, surcharge totals, tax, VAT, discounts, or debt. It must not infer a price or fill in missing information. Preserve the existing 42 business functions; infrastructure work does not add business features.

## Project-wide data policy

The project must not create, commit, seed, hard-code, display, or ship fabricated business records. This includes guest names, bookings, dates, room/service codes, prices, policies, template content, payment details, and test accounts. Use business records only when they come from a real source approved by the owner. Schema-only migrations on a fresh database leave business tables empty; upgrades preserve existing approved records and never insert fabricated business rows. There is no demo mode or seed-data command. When approved source records are unavailable, show an empty or unconfigured state and block workflows that require them. Tests that need business records must read the approved source from outside Git in an isolated environment; without it, report `BLOCKED`/`NOT RUN` instead of inventing substitutes. Never commit guest, payment, or other private business records. Do not put private records in logs, browser screenshots/traces/page snapshots, test error context or reports, or build artifacts. For Playwright business-data tests, disable trace/screenshot/video and automatic page snapshots, avoid screenshot/page-snapshot matchers, and keep failure messages generic without raw business values. The runner is pinned to Playwright 1.65.0; verify snapshot suppression when upgrading. Technical sentinels and non-business validation/security payloads may appear only in tests for their specific technical purpose; they are not business records, must not be persisted or presented as application content, and must not be used to fabricate valid business examples.

## Locked stack

- Bun workspace and TypeScript strict
- Svelte 5, Vite, Tailwind CSS, and shadcn-svelte conventions
- Hono API, Zod contracts, PostgreSQL, Drizzle ORM with Bun SQL
- Better Auth's PostgreSQL Drizzle adapter for the later identity phase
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
| `bun run test:integration` | Build the real web artifact, then run API and adapter integration tests |
| `bun run test:database` | Run PostgreSQL migration/schema checks; requires a pristine isolated loopback `_test` database and separate role URLs in `BRT_TEST_DATABASE_URL` and `BRT_TEST_APP_DATABASE_URL` |
| `bun run test:e2e` | Build and test HTTP routing against the production bundle |
| `bun run test` | Run unit, integration, and e2e suites |
| `bun run db:migrate` | Apply versioned schema-only migrations using separate application and migration roles |

## Configuration and data safety

`.env.example` contains technical configuration placeholders only. Production startup rejects the placeholder auth secret and any auth secret shorter than 32 characters. Keep `.env`, database dumps, private hotel templates, guest data, and approved test-source files out of Git. Do not create fake business data for source code, documentation, tests, demo, or release. The API validates configuration at startup and does not return secrets or connection details from health endpoints. Server process time is UTC; business dates use `Asia/Ho_Chi_Minh` in the owning business specifications.

The application is not deployed or publicly served by SPEC-01. Source control hosting does not enable the application; production release requires the separate release gates in the specification pack.

## Current implementation phase

SPEC-01 is implemented and accepted; SPEC-02 schema/migrations are implemented with automated PostgreSQL evidence, while source-data-dependent acceptance remains blocked. Authentication flows, the 42 business functions, and deployment are not implemented. See [SPEC-01](BRT_Spec_Pack_v1.2/specs/SPEC-01-foundation.md), [SPEC-02](BRT_Spec_Pack_v1.2/specs/SPEC-02-database.md), and [TEST-02 evidence](BRT_Spec_Pack_v1.2/tests/TEST-02-database.md).
