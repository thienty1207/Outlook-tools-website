# SPEC-06 Template Engine Design

## Intent

Implement the approved template, CFM, payment-profile and personal-signature capabilities in SPEC-06 for BRT staff. The work provides validated template revision and render behavior while keeping actual property content and payment details absent until an owner-approved source is entered. No guest input or render preview is persisted.

## Goals

- Support EMAIL revisions by property and locale, and CFM revisions by property, locale and explicit `RESORT` or `VILLA` variant.
- Render only approved effective revisions, with no cross-property, locale, variant or effective-date fallback.
- Validate the fixed placeholder vocabulary, required fields and typed render context; return explicit `missingFields` and `ready` state.
- Sanitize preview markup using a server-side tag/attribute allowlist; never execute template expressions, includes, imports, dynamic loaders, filters or raw browser-supplied source.
- Let admins manage template and payment-profile drafts and approve/retire them with reason and audit metadata.
- Let each authenticated user read/update only their own signature, including when the caller is an admin.
- Keep payment values, guest inputs, and preview output out of logs, URLs, browser storage and persistent render records.
- Keep production templates/payment profiles empty and render unconfigured states until approved source data is entered.

## Non-goals

- Importing Word files, generating PDFs, or reproducing official Reservation layouts without the source templates and approval.
- Sending email, reading Outlook, booking or reservation management, or downstream CFM generation owned by SPEC-09.
- Favorites, owned by SPEC-07.
- Calculating prices, totals, tax, VAT, discounts, debt, or quantity multiplied by unit rate.
- Storing guest data, render requests, previews, signatures in logs, or payment values in audit payloads.
- Nunjucks execution of administrator- or browser-supplied source.

## Approaches

1. **Run arbitrary Nunjucks stored in PostgreSQL. Rejected.** This would make administrator-authored content executable template source, contradicting SPEC-06's security boundary and T06-03.
2. **Install or use a dynamic Nunjucks engine with a runtime sandbox. Rejected.** SPEC-06 says sandboxing is not a security boundary, and this checkout has no Nunjucks package. It would introduce an unnecessary executable language for a fixed placeholder set.
3. **Use a bounded placeholder grammar with server-side HTML sanitization (selected).** Store owner-entered text revisions, accept only exact `{{ allowlistedName }}` placeholders, reject all statement/expression/include syntax, escape supplied values, and sanitize output with a fixed tag/attribute policy. This satisfies the typed placeholder need without executing template source. Add `sanitize-html` as a server dependency because no sanitizer currently exists.

The user directly requested SPEC-06 implementation, so the existing SPEC-06 is the approved product contract. The implementation uses its security constraints as binding and does not wait for missing official business content.

## Data and API decisions

- Introduce an explicit `variant` column on `templates`. New EMAIL revisions require `variant = null`; new CFM revisions require `RESORT` or `VILLA`. Existing unqualified CFM rows remain readable in storage but are not used as a fallback. Replace logical-revision and one-approved-per-scope indexes to include the variant, while preserving old null-variant rows under a legacy scope.
- New template operations require an exact property ID, locale, kind, and (for CFM) variant. Render requests use POST JSON so guest inputs and manual amounts never enter a URL. The response is `no-store` through the existing API middleware.
- Add `POST /api/templates/render` for transient, typed preview context. It resolves approved template and payment-profile data server-side, and returns `{subject, html, text, missingFields, revisions, ready}`. The specified `GET /api/templates` returns the exact approved template metadata or an unconfigured state; it never searches a neighboring locale, property or variant.
- Rate references in a render request contain canonical service IDs and optional explicit quantities only. The Catalog service resolves active service labels and approved rates. Client-supplied rate, label, or revision values are rejected. No amount is multiplied or summed.
- `payment_profiles.details` remains a bounded JSON object of text fields because the owner-approved payment field set was not supplied. Only admins can read or mutate it directly. A render may expose only the exact approved/effective profile selected by the template for its exact property and locale; no profile yields a missing field.
- Signature GET/PUT derives owner ID exclusively from the authenticated session. `requireOwner(..., { allowAdmin: false })` is required; the client cannot choose a user ID.
- Template draft create/update audit records actor, revision, action and changed-field names; template approval/retirement and every payment-profile lifecycle mutation also require and record an operator reason. No body, guest values, signature text or payment values are copied into audit payloads.
- Template management and payment-profile management are admin-only. The read-only render surface is authenticated; the existing global Origin guard and `Cache-Control: no-store` middleware apply.

## Constraints and scope

- Preserve SPEC-01 through SPEC-05 behavior, all 42 business functions and the approved Bun/TypeScript/Hono/PostgreSQL/Drizzle/Svelte stack.
- Keep the production database empty of fabricated templates, payment profiles, signatures, or demo content. Synthetic fixtures remain isolated to real PostgreSQL `_test` databases and are automatically cleaned.
- At design time no official `.docx`/`.dotx` source was available in the active checkout, and Nunjucks was not installed despite the SPEC-06 host-baseline statement. Four source files have since been located in the original checkout's `BRT_Spec_Pack_v1.2/wordBWPtemplates/`; one contains a populated guest booking record. No content was guessed or copied. Blank copies are not required; preview booking fields will be placeholders/synthetic test values in an isolated environment. T06-07 remains an owner/Reservation review gate pending sanitized previews and approval.

## Acceptance

- TEST-06 T06-01 through T06-06 run against real application code; PostgreSQL tests use isolated synthetic records, and browser tests exercise role and ownership boundaries.
- T06-07 remains BLOCKED until Reservation reviews and approves the four BRT previews in an authorized environment. A redacted preview pack has been generated; one supplied file includes a populated guest booking record, whose fields are represented by placeholders. Real guest/payment values stay out of fixtures and evidence.
- Full current regression, migration preservation, build, typecheck, lint, audit and code/security review pass before SPEC-06 current-scope acceptance.
