# SPEC-09 Quick CFM Generator — Design

## Intent

Let Reservation staff generate and review a transient CFM preview from explicitly selected property, language and Resort/Villa variant, a structured booking they have reviewed, current approved catalog and policy revisions, and an approved SPEC-06 template. The initial design used structured fields while the full booking-line format was pending; a later implementation adds the BRT-defined labelled parser and covers its integration in TEST-09 T09-01P.

**Owner input update — 2026-12-02:** Booking code, adult count and child-under-12 count are distinct input fields. Structured CFM/templates now render adult and child counts separately. Do not assume booking code equals CFM `confirmationNo`; that mapping, full-line delimiters, and extra-bed/service/surcharge syntax remain pending.

## Goals

- Add an authenticated `POST /api/cfm/generate` contract with strict server-side validation independent of SPEC-08 output.
- Resolve active property, exact room/service codes or approved aliases, service-rate coverage for the entire stay, approved policies/payment profile, the exact CFM template variant, and the signed-in user's signature on the server.
- Render through the existing SPEC-06 allowlisted template engine and return missing fields, rate warnings, and source revision IDs/revisions.
- Provide a responsive CFM review form with empty/loading/error states, in-memory preview, edit tracking, and invalidation after booking/scope changes.
- Persist no guest input, booking, rendered CFM, amount, or preview. Audit successful generation with actor and template revision metadata only.
- Use synthetic fixtures only in isolated PostgreSQL/browser tests and automatically clean them.

## Non-goals

- Guessing or implementing the unapproved booking-line grammar or price notation.
- Creating guessed hotel content, catalog values, policies, payment details, demo accounts, or production fallback data.
- Calculating any room price, service total, booking total, tax, discount, debt, or multiplying an amount by nights/quantity.
- Copying to Outlook, sending mail, exporting DOCX/PDF, or changing SPEC-10 behavior.
- Saving booking inputs or generated preview text in a database, browser storage, logs, or audit rows.

## Constraints

- Preserve the existing 42-function scope and Svelte 5 + Hono + Bun + PostgreSQL + Drizzle stack.
- The generation request is strict JSON and at most 32 KiB; reject client-supplied labels, rates, bank details, and revision data.
- `roomRateVnd` is a positive integer VND amount supplied by staff and is never read from or replaced by the room catalog.
- Resolve service prices from approved catalog revisions that cover the full stay. A gap, expired rate, overlap, or revision boundary within the stay blocks generation; each rendered service amount includes its unit and the response exposes its revision.
- Re-resolve current approved content at generate time. A prior parser result is not trusted.
- Do not mark parser integration, owner content approval, production audit/role review, or deployment checks PASS before they run.

## Approaches considered

1. Extend `/api/templates/render`. This endpoint accepts SPEC-06 template selections and database IDs; adding booking-code parsing and CFM policy validation there would couple two contracts and preserve ambiguous behavior.
2. Add a dedicated CFM generation contract, domain composition function, and `/api/cfm/generate` endpoint; retain the SPEC-06 renderer as the final rendering boundary. **Selected** because SPEC-09 defines a different trust boundary and needs independent validation of booking codes and service rates.
3. Wait for SPEC-08 before building any CFM generation. Rejected for this iteration because the user directed SPEC-09 to proceed now. Only the line-parser integration is deferred; the structured request and server-side validation can be completed independently.

## Design decisions

- Add a strict SPEC-09 request with explicit `propertyId`, `locale`, `variant`, `asOf`, structured `booking`, and bounded `context`. `context` contains selected policy topic keys and only the optional values used by the existing policy-condition vocabulary (child age, booking channel, payment method, and service code); property and room values are derived from server records. The current structured contract accepts optional `adultCount` and `childCountUnder12` separately; parser integration must preserve them and must not derive `pax` by summing them.
- Return `{subject, html, text, missingFields, warnings, revisions, ready, issues}`. Missing template fields may return a partial in-memory preview with `ready:false`; invalid dates, unknown/ambiguous room or service codes, unresolved/overlapping rates, invalid policy conditions, or missing policy context return a blocking response with `ready:false` and no ready preview.
- Keep `/api/cfm/generate` authenticated by the existing `/api/cfm/*` middleware and check Origin through the existing app middleware.
- Add one audit row only after a CFM generation is `ready:true`. Store only actor, action, template revision reference, and timestamp; leave `changedFields` empty. If the audit write fails, return no preview. Do not audit blocked attempts or store guest, booking, service labels/rates, policy/payment values, or rendered text.
- The UI accepts structured review fields directly and also shows the bounded BRT-labelled input format documented in SPEC-08. No example business data is populated.
- All editable state and preview remain in Svelte component memory. Scope changes and booking-field edits invalidate the preview. Manual preview text edits set a modified indicator. Copy remains unavailable to SPEC-10.

## Acceptance gates

- Automated technical behavior is tested with synthetic records in a disposable loopback PostgreSQL database and isolated Playwright runs, with automatic teardown.
- T09-01P passes parse → review → apply → generate using isolated synthetic fixtures. BRT's supported line syntax is documented in SPEC-08; it is not claimed to match arbitrary existing Reservation shorthand.
- Booking code remains separate from `confirmationNo`; adults and children under 12 remain separate fields. No field is inferred or combined.
- T06-07 source selection and runtime mapping are accepted. Production catalog/policy/template/payment rows stay empty until an administrator configures the selected source in the target instance.
- T02-06's CFM audit subcase is executed here against the metadata-only audit row. SPEC-13 production grants, ingress, backup/restore, and live operations remain deferred.
