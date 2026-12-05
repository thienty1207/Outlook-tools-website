# TEST-08 — Parser booking một dòng

**Linked spec:** [SPEC-08](../specs/SPEC-08-booking-parser.md)

**Execution evidence:** [SPEC-08 execution evidence](../../docs/execution/SPEC-08-2026-12-03.md)

**Status:** **PARTIAL** — automated T08-01–T08-11 **PASS** for BRT's labelled `|` format; Reservation shorthand/delimiter compatibility is **NOT RUN**, therefore SPEC-08 is not fully accepted.

**Dependencies:** 03, 04, 05
**Test fixtures:** Synthetic business fixtures and test accounts exist only in isolated PostgreSQL/browser tests and are automatically cleaned. No real booking, guest, payment, hotel price or sensitive information is used as fixture data. Production database and UI receive no parser examples or seed records.

## Test cases

| ID | Level | Result | Evidence |
|---|---|---|---|
| T08-01 | UNIT/INT/E2E | PASS | Parses a synthetic labelled line and carries booking code, guest, separate adult/child counts, dates, room, staff-entered rate, service quantities and manual total through API and UI review. It preserves booking code separately from CFM confirmation number. |
| T08-02 | UNIT/E2E | PASS | Preserves Vietnamese Unicode names and exact Vietnamese room aliases; optional services/total remain optional and missing quantity stays null. |
| T08-03 | UNIT | PASS | Parses the English ordinal examples and Vietnamese full-year example provided by Văn. Re-run under the default timezone, UTC and America/Los_Angeles. |
| T08-04 | UNIT | PASS | Rejects invalid Gregorian dates, wrong English ordinal suffixes, yearless/unsupported forms and reversed or equal stays without rollover. |
| T08-05 | UNIT | PASS | Accepts only grouped integer VND with `/room/night`; tests use synthetic amounts. Rejects shorthand, malformed grouping and unsupported units. |
| T08-06 | UNIT | PASS | Unknown/ambiguous exact dictionary values, duplicate services and multiple room types produce explicit issues; duplicates are not merged or dropped. |
| T08-07 | UNIT/INT | PASS | Enforces the 500-code-point line limit, one-line input, 4 KiB request-body cap, code/quantity limits and the 20-service cap. Over-limit input is rejected or blocks apply; values are not truncated silently. |
| T08-08 | INT | PASS | PostgreSQL/API test confirms only the selected active property's room/service dictionary is used; a code from another property remains unknown. The response contains no service rate or audit write. |
| T08-09 | UNIT/E2E | PASS | Parses only explicit room/service quantities; otherwise leaves quantity null for staff review. |
| T08-10 | UNIT | PASS | Derives calendar nights across a year boundary independent of timezone and blocks a typed night count that disagrees with the dates. |
| T08-11 | UNIT/INT | PASS | Preserves the staff-entered room-rate notation and optional manual total independently; no arithmetic or service-price lookup occurs. Unsupported amount notation is rejected. |

## Actual execution

- `bun test tests/unit/booking-parser.test.ts`: **17 passed, 0 failed, 81 assertions**. Repeated under `TZ=UTC` and `TZ=America/Los_Angeles`: **17 passed, 0 failed, 81 assertions each**.
- `tests/integration/quick-cfm.test.ts` in the full suite: authenticated parse, Origin validation, property-scoped active dictionaries, cross-property rejection, malformed/oversized requests, no audit mutation and no price lookup passed against disposable PostgreSQL 16.
- `tests/e2e/quick-cfm.spec.ts`: parse, review, apply, and generate were verified in Chromium using synthetic account/catalog/template fixtures. Booking code stayed out of the CFM confirmation-number field.
- Full regression command:

  ```sh
  BRT_REQUIRE_IDENTITY_TEST_DB=1 BRT_REQUIRE_CATALOG_TEST_DB=1 BRT_REQUIRE_EMAIL_COMPOSER_TEST_DB=1 BRT_REQUIRE_EMAIL_FAVORITES_TEST_DB=1 BRT_REQUIRE_QUICK_CFM_TEST_DB=1 BRT_REQUIRE_SPEC06_MIGRATION_TEST_DB=1 BRT_REQUIRE_SPEC07_MIGRATION_TEST_DB=1 ./.superpowers/sdd/2026-12-01-spec-04-knowledge-base/run-test.sh bun run test
  ```

  Result on a freshly prepared disposable PostgreSQL 16 database: **231 passed, 0 failed** — 125 unit, 15 migration/database, 56 PostgreSQL/API integration, 1 built-server HTTP smoke, and 34 Playwright tests. The parser-to-generation browser case is included in the 34 Playwright tests.
- `bun run typecheck`, `bun run lint`, `bun audit`, and `git diff --check`: PASS. Full suite built the web and API bundles. `svelte-check` reported 0 errors/0 warnings; dependency audit found no vulnerabilities in 296 packages.
- The test database/container is disposable and is removed after evidence capture. Browser/API fixtures clean up their synthetic rows and accounts. No production migration or seed was added for SPEC-08.

## Scope boundary

The delimiter and labelled syntax are BRT-defined because Văn supplied field order and value formats but no complete line or separator. Parser technical acceptance therefore does not claim compatibility with Reservation's current shorthand. Before staff use this on real bookings, either follow the displayed BRT format or validate a fully synthetic Reservation example and extend the contract with tests. Extra bed is represented only through an active Catalog service code with explicit quantity; arbitrary surcharge descriptions and prices are not parsed.

**Downstream gate:** SPEC-11 can round-trip approved room/service codes and aliases but cannot prove the Reservation line format. SPEC-13 booking-operation/release checks remain deferred until the real format is validated with a synthetic example.
