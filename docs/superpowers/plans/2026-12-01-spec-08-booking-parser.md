# SPEC-08 Booking Parser Implementation Plan

> **For agentic workers:** Use this plan task by task. Keep each task testable and preserve the existing SPEC-01–07 implementation.

**Goal:** Parse one staff-entered booking line into editable, transient booking fields without guessing missing or ambiguous business data.

**Architecture:** Add a deterministic TypeScript domain parser, shared Zod request/response contracts, and an authenticated `POST /api/cfm/parse` route. Resolve rooms and services only against the selected property's active catalog codes and exact aliases in both supported locales; expose a small Svelte review form that lets staff correct the returned fields without persisting the input or parse result. No database migration is expected.

**Tech Stack:** Existing Bun 1.4.5 workspace, TypeScript, Zod, Hono, PostgreSQL/Drizzle services, Svelte 5, Bun Test and Playwright.

**Spec:** `BRT_Spec_Pack_v1.2/specs/SPEC-08-booking-parser.md` and `BRT_Spec_Pack_v1.2/tests/TEST-08-booking-parser.md`.

## Global Constraints

- Keep all 42 business functions and the current stack unchanged.
- Production must contain no mock booking data, fabricated business values, demo accounts, fallback parser output, or test fixtures.
- Synthetic parser fixtures and accounts may exist only in isolated tests backed by real PostgreSQL and must be cleaned automatically.
- The parser does not persist booking input/results, log raw input, look up service prices, generate correspondence, or calculate money.
- Input is bounded to 500 characters, normalized to Unicode NFC, and dates must be valid full-year Gregorian dates; nights use calendar-date arithmetic independent of local timezone/DST.
- Room/service resolution is exact against active, property-scoped codes and approved aliases; never fuzzy-match, cross properties, silently drop unknown tokens, or merge duplicate services.
- No price grammar or normalization is implemented until the owner-approved grammar is recorded. No line tokenizer is implemented until the representative staff input format is agreed.
- Parsing returns partial fields and explicit issues for correction; it does not approve or send booking data.

## Review Focus

1. Ambiguous field boundaries or separators must produce an issue rather than reassigning a value to a different field.
2. Same code/alias mapped more than once, including across locales, must remain ambiguous and must not resolve by result order.
3. Invalid, shorthand-year, timezone-sensitive, rollover, and reversed dates must not produce a stay or nights value.
4. Missing room/service quantity stays `null`; duplicate services are reported and never summed or discarded.
5. Price tokens must not be interpreted, rounded, converted with floating-point arithmetic, or surfaced as accepted VND until the rate grammar owner gate is closed.

## File Map

- `packages/contracts/src/booking-parser.ts` — strict bounded request, parsed output, and issue contracts.
- `packages/contracts/src/index.ts` — export the shared booking-parser contracts and types.
- `packages/domain/src/booking-parser.ts` — pure date, quantity, exact-token, and one-line grammar functions.
- `packages/domain/src/index.ts` — export parser functions and types.
- `apps/api/src/booking-parser.ts` — authentication-protected HTTP route, exact property dictionaries, safe errors.
- `apps/api/src/app.ts` and `apps/api/src/index.ts` — register the route with existing Knowledge Base/Catalog services.
- `apps/web/src/lib/BookingParser.svelte`, `apps/web/src/App.svelte`, `apps/web/src/app.css` — authenticated input/review UI and role-neutral navigation.
- `tests/unit/booking-parser.test.ts` — T08 unit coverage with synthetic values only.
- `tests/integration/booking-parser.test.ts` — authenticated API and property-isolation checks on disposable PostgreSQL.
- `tests/e2e/booking-parser.spec.ts` — input, issue review, manual correction and empty/error UI checks.
- `BRT_Spec_Pack_v1.2/tests/TEST-08-booking-parser.md` and `docs/execution/SPEC-08-2026-12-01.md` — per-case outcomes and evidence.

## Tasks

### Task 1 — Shared contracts and unit-test harness

- [x] Write failing tests for exact request shape, required property UUID, input bounds, output issue shape, and no permissive unknown fields.
- [x] Run the focused test and record RED before adding implementation.
- [x] Add strict Zod contracts and public exports; focused tests and typecheck pass.

### Task 2 — Gregorian date and stay arithmetic

- [x] Add failing tests for each specified full-year date-range form, calendar validity, reversed/equal dates, cross-year stays, and timezone-independent nights (T08-03, T08-04, T08-10).
- [x] Implement a bounded parser using integer/calendar validation and UTC calendar-day difference; return explicit issues on invalid or ambiguous input.
- [x] Run unit tests under multiple `TZ` values; the helper only computes date differences and contains no monetary calculation.

### Task 3 — Booking-line grammar and exact room/service parsing

- [ ] Record the owner-approved one-line field order, separators, and representative synthetic sample before implementing token boundaries.
- [x] Add failing unit tests for explicit room/service quantity syntax, missing quantity as `null`, exact aliases/codes, unknown/ambiguous codes, and duplicate services without merging (T08-02, T08-06, T08-09).
- [x] Implement pure exact code/alias and quantity helpers; they perform no fuzzy matching.
- [ ] Add Unicode guest extraction, multiple-room detection, and real PostgreSQL property-scoped alias/dictionary tests after the line format is confirmed.
- [ ] Implement deterministic full-line tokenization; merge dictionary aliases from Vietnamese and English and report collisions as ambiguous.
- [ ] Verify unknown and cross-property values never resolve and no input is persisted or logged.

### Task 4 — Staff-entered rate grammar (owner gate)

- [ ] Obtain and record owner approval for suffixes, decimal separator semantics, optional unit text, bare VND digits, bounds, and ambiguous grouped-number rejection.
- [ ] Only after approval, write failing unit cases for every approved exact/ambiguous form (T08-05, T08-11).
- [ ] Implement exact integer VND conversion without floating point; reject non-integer results, zero/negative, overflow, and unapproved suffixes. Never calculate room or booking totals.

### Task 5 — Authenticated parse endpoint and isolated PostgreSQL integration

- [ ] Add failing Hono/API tests for 401, malformed/oversize request, exact property dictionaries, partial output with issues, no rate catalog lookup, and generic service failures.
- [ ] Register `POST /api/cfm/parse` under shared auth, Origin protection, `no-store`, and the request ID envelope. Return 200 for parse results with issues; do not add a fake SPEC-09 generation endpoint.
- [ ] Add disposable PostgreSQL fixtures for accounts, properties, room/service codes and aliases; prove cross-property rejection and automatic teardown (T08-08).

### Task 6 — Staff review UI

- [ ] Add Playwright tests first for empty dictionary, input length, parsing, blocking issue display, editable corrections, loading/retry/error states, and keyboard/accessibility behavior.
- [ ] Add authenticated `/cfm` navigation and a one-line input plus editable parsed fields. Keep raw input/output in component memory only; never localStorage, sessionStorage, analytics, or URLs.
- [ ] Display `readyForReview` distinctly from downstream generation/approval; leave SPEC-09 behavior to SPEC-09.

### Task 7 — Acceptance, regression and evidence

- [ ] Run T08-01–T08-11 against isolated real PostgreSQL for applicable integration cases; mark any approval-dependent case BLOCKED until its gate is satisfied.
- [ ] Run full regression, typecheck, lint, build, audit, and `git diff --check`; review the complete SPEC-08 diff for security and unintended SPEC-01–07 changes.
- [ ] Update README/SPEC/TEST/execution evidence and checkpoint with exact commands, results, environment, and owner gates. Do not commit or push without a current-turn request.
