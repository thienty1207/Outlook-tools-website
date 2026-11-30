# SPEC-01 Foundation Implementation Plan

> **For agentic workers:** Use the `superpowers:executing-plans` workflow and preserve this task's TDD order.

**Goal:** Implement the SPEC-01 Bun workspace and pass the applicable TEST-01 gates without starting SPEC-02.

**Architecture:** Svelte 5/Vite SPA, Hono API on Bun, Zod contracts, pure domain package, and Drizzle PostgreSQL access through Bun SQL. Hono owns health routes and production static serving; the browser uses a compact accessible shell with finalized design tokens.

**Tech stack:** Bun, TypeScript strict, Svelte 5, Vite, Tailwind CSS, shadcn-svelte conventions, Lucide, Hono, Zod, PostgreSQL, Drizzle ORM, Better Auth's Drizzle adapter, and Bun Test.

**Spec:** `BRT_Spec_Pack_v1.2/specs/SPEC-01-foundation.md`; tests: `BRT_Spec_Pack_v1.2/tests/TEST-01-foundation.md`.

## Global constraints

- Preserve the 42 business functions and all locked technology choices.
- BRT drafts email/CFM only. Room prices are staff-entered; surcharge prices come from the approved catalog.
- Do not calculate room/booking/surcharge totals, tax, VAT, discount, or debt. Do not infer missing data.
- No cloud deployment, public exposure, OS configuration changes, or unrelated feature work.
- Use Inter, Lucide, navy `#1E3A5F`, neutral light/dark tokens, compact keyboard-accessible layout, and no unnecessary dashboard metrics.

## Review focus

- Production startup with missing or malformed secrets fails without echoing values.
- Database outage leaves liveness healthy but readiness unavailable and generic.
- Unknown `/api/*` routes stay JSON 404; missing assets never return the SPA shell.
- SPA fallback serves only GET HTML navigation requests.
- Theme control and split pane remain keyboard reachable, labeled, and usable at narrow widths.

## Execution checklist

- [x] Create workspace manifests and install locked project dependencies only.
- [x] Write and run failing TEST-01 unit tests for startup environment validation; implement the minimum parser and confirm green.
- [x] Write and run failing health route tests; implement liveness/readiness and Drizzle Bun SQL probe; confirm green. The PostgreSQL-down path is exercised by Bun SQL tests; a live PostgreSQL check returned liveness 200 / readiness 200 on 30/11/2026.
- [x] Write and run failing production routing tests; implement API 404, static assets, SPA fallback and cache policy; confirm green.
- [x] Build the Svelte shell, theme tokens, dev proxy, strict TypeScript configuration, scripts, and README; verify layout semantics and keyboard behavior in Chromium.
- [x] Run all available final gates and record evidence; T01-02 is now verified with PostgreSQL active. Git checkout behavior remains blocked by missing project Git metadata/remote.
- [x] Re-read SPEC-01 and map every acceptance item. Stop before SPEC-02; the acceptance gate remains incomplete only at T01-04.

## Rulings

- Ruling: The workspace has no `.git` metadata, so no Git worktree or commit will be created. A fresh source export excluding ignored build/dependency artifacts is used to check frozen install, typecheck, and build; this does not establish Git checkout behavior.
- Ruling (29/11/2026 baseline): PostgreSQL was inactive and the current user was denied access to the active Docker socket. No sudo, Docker group, OS package, service, or system configuration change was attempted; the PostgreSQL-active readiness scenario remained blocked at that time.
- Ruling: Database schema, migration contents, auth flows, and demo records remain owned by SPEC-02/03; SPEC-01 includes only a database client/health probe and fail-closed guards for the future migration/seed commands.
- Ruling: Production `AUTH_SECRET` must be non-placeholder and at least 32 characters — the committed example must never pass production validation; callers must provide a real generated secret before production use.
- Ruling: Unknown API JSON errors include a generated UUID `requestId` and matching response header — this follows the specification pack's shared error contract and does not add a business endpoint.

## Acceptance follow-up — 30/11/2026

- Docker socket access now works for the current user. A temporary, loopback-only PostgreSQL 16 container verified the real Bun SQL readiness path: liveness 200 and readiness 200. The container was stopped and removed; no OS or permission settings changed.
- Re-ran `bun run test`: unit 10/10, integration 8/8, built-server HTTP 1/1, Playwright 4/4. Typecheck, lint, and production build passed.
- T01-02 is now PASS. T01-04 remains BLOCKED because this source export has no `.git` metadata or canonical Git remote; a clean Git checkout cannot be verified from the current directory. SPEC-01 is still not accepted, and SPEC-02 remains out of scope.
