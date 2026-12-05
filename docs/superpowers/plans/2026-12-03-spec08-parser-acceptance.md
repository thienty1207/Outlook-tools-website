# SPEC-08 / TEST-08 completion plan and checkpoint

## Goal

Implement deterministic booking-line parsing and authenticated property-scoped `/api/cfm/parse` so SPEC-09 can consume reviewed data. Keep the owner-provided field order, EN/VI date forms, VND/room/night unit, separate adult/child counts, and booking-code/CFM-confirmation distinction. Since no full owner line or delimiter was supplied, define the input syntax explicitly as a BRT product format; do not claim it matches existing Reservation shorthand. Do not add business data to production.

## Implementation and verification

- [x] Define the bounded labelled format: `label: value | label: value`; document supported VI/EN field labels, explicit room/service quantities, accepted rate/total formats and unsupported surcharge shorthand.
- [x] Add unit coverage for full/partial parsing, Unicode, dates, amount formats, unknown/ambiguous tokens, quantities, duplicates and security bounds. Test values are synthetic and are not the owner-provided amount.
- [x] Add PostgreSQL-backed active property/locale dictionaries containing only room/service codes and aliases, without prices.
- [x] Add protected `POST /api/cfm/parse`, verify authentication, Origin, property scope, malformed and oversized requests, and no persistence/audit side effects.
- [x] Add the Quick CFM parse/review/apply UI. Keep booking code separate from the staff-entered CFM confirmation number.
- [x] Add browser coverage for parse → review → apply → generate; update TEST-08 and close the SPEC-09 parser integration gate.
- [x] Run full regression on a fresh disposable PostgreSQL 16 container; run parser date tests under default TZ, UTC and America/Los_Angeles; run typecheck, lint, build, audit and whitespace checks.
- [x] Record current status, exact results, fixture rules, remaining operational gates and cleanup evidence in SPEC/TEST/README/execution docs.

## Final checkpoint

- Full `bun run test`: **231 passed, 0 failed** — 125 unit / 592 assertions; 15 database/migration / 147 assertions; 56 PostgreSQL/API integration / 580 assertions; 1 built-server smoke / 11 assertions; 34 Playwright.
- Focused parser unit suite: **17 passed / 81 assertions** in default timezone, UTC and America/Los_Angeles.
- Parser-to-CFM browser acceptance: **1 passed**; full flow generated a preview from reviewed synthetic fields and kept the confirmation-number field separate.
- Typecheck passed; `svelte-check` 0 errors/0 warnings; lint passed; web/API builds passed; dependency audit found 0 vulnerabilities across 296 packages; `git diff --check` passed before final documentation edits and will be rerun.
- Tests use synthetic fixtures/accounts in disposable PostgreSQL only and clean them up. Production migrations, UI, seeds and release artifacts receive no test records or booking data.

## Remaining operational boundaries

- The labelled `|` syntax is BRT-defined. If Reservation wants BRT to accept an existing shorthand, test a fully synthetic example before extending grammar. No real booking line was used.
- Booking code stays separate from CFM `confirmationNo` until an owner-defined mapping is provided.
- Extra bed/surcharges are parsed only as an active Catalog service code with explicit quantity; free-form surcharge descriptions or prices are not inferred.
- Production business data remains empty until an administrator configures approved property/catalog/policy/template/payment content.
- SPEC-10 T10-05 still requires real Windows/Outlook paste verification; it is not a software dependency for the parser integration.
