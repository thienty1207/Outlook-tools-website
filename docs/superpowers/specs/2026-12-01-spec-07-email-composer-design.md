# SPEC-07 Smart Email Composer — Design

## Intent

Let authenticated Reservation staff build an editable email draft from exact property and locale selections, explicitly selected Knowledge Base topics, an approved EMAIL template, an optional personal signature, and current Catalog rates selected by the employee. BRT does not read Outlook, send email, translate content, use AI, calculate money, or store a generated draft.

## Current state and dependency decision

SPEC-01 through SPEC-05 are accepted for their implemented scope. SPEC-06 automated criteria T06-01–T06-06 passed; T06-07 remains blocked on the official Reservation Word source and owner preview approval. T06-07 is a CFM source/approval gate and does not block the independent EMAIL-template implementation. SPEC-07 must still return an unconfigured/blocking state whenever its exact approved email source is missing; synthetic test content proves behavior only.

The application already has authenticated Hono routes for approved Knowledge Base search/topics, Catalog services/rates, approved templates, transient template rendering, and principal-owned signatures. The Knowledge Base revision schema already exposes `childAge`, `guestCount`, and `applicableWhen` conditions. SPEC-07 adds the orchestration endpoint, user-owned favorite selection metadata, and composer UI without a second business-data store.

## Goals

- Search and explicitly select up to 20 canonical topics, deduplicate selections while preserving selection order, and never auto-select fuzzy matches.
- Resolve current approved Knowledge Base revisions, exact-locale EMAIL template, optional Catalog service rates, and the signed-in user's signature server-side at the supplied `asOf` date.
- Build a bounded, editable preview with subject, sanitized HTML, and text; show missing inputs, warnings, source revisions, and blocking issues.
- Require condition context declared by each selected topic. Reject unsupported variables, missing context, expired/unapproved content, ambiguous sources, and structurally conflicting selected policies.
- Keep generated values and editor changes in component memory and request memory only. Never persist drafts, guest names, render inputs, or previews.
- Persist favorites as the user's label, property, locale, ordered topic IDs, and timestamps only. Resolve current approved topic revisions again whenever a favorite is used.
- Enforce owner-scoped favorite operations using the authenticated principal and SPEC-03 `requireOwner(..., { allowAdmin: false })` on resource operations.
- Keep production business tables empty until approved content is entered; no seeds, examples, guessed wording, or fallback content.

## Non-goals

- Outlook mailbox access, automatic sending, clipboard copy implementation (R10 belongs to SPEC-10), translation, AI, booking decisions, price arithmetic, totals, tax, or financial projections.
- CFM/Reservation Word rendering and approval (SPEC-06/T06-07), audit/production correspondence gate (SPEC-09), import/export (SPEC-11), or deployment acceptance (SPEC-13).
- Admin access to another user's favorites or new roles.

## Approaches considered

1. **Reuse the approved KB, Catalog, and Template services through one server-side composer route (selected).** This keeps exact revision/effective-date scoping, rate resolution, sanitization, auth, and unconfigured behavior at their existing owners. It adds only composition logic and favorite metadata.
2. **Build a separate composer content model and renderer.** Rejected because it would duplicate approved revisions, introduce another place for business content, and create conflicting lifecycle and security rules.
3. **Assemble drafts in the browser from public endpoints.** Rejected because policy checks and source resolution would be client-controlled and could expose unapproved content or accept tampered rates.

The user directed continuation of the already detailed SPEC-07. That existing spec plus the explicit direction is treated as design authorization; the implementation stays within its stated scope and uses the repository's existing Svelte 5/Hono/Bun/PostgreSQL/Drizzle stack and Fuse.js.

## Request and evaluation rules

- `POST /api/email/generate` accepts the SPEC shape `{ propertyId, locale, asOf, topicKeys, variables, guestName? }`, with a 32 KiB body limit, a maximum of 20 topics, strict field schemas, and rejection of unknown variables.
- Topic keys are canonicalized by first occurrence. The API resolves exactly one approved revision per selected key for the selected property, locale, and date. Missing, expired, duplicate/ambiguous, or unconfigured sources block generation.
- Context variables are drawn from a fixed, typed allowlist: `childAge`, `guestCount`, `propertyCode`, `roomCode`, `serviceCode`, `bookingChannel`, `paymentMethod`, valid `checkIn`/`checkOut`, Catalog-only `serviceItems`, and `employeeEnteredPriceVnd`. Dynamic required inputs are derived from the selected revision's policy conditions and allowlisted placeholders in its body; `nights` is derived only from valid stay dates. Numeric ranges and exact-match conditions are evaluated server-side. Unknown tokens, unknown client keys, missing context, and nonmatching selected policies return blocking issues with the affected topic key.
- An employee-entered add-on amount is accepted only when a currently approved selected POLICY revision explicitly has `conditions.allowEmployeeEnteredPrice: true` and that policy body contains `{{employeeEnteredPriceVnd}}`. Absence of the flag means denied. The amount is a bounded base-10 VND string, is inserted verbatim after escaping, and is never multiplied or totalled. Catalog service rates continue to come only from approved/effective revisions; the client cannot supply an amount.
- Deterministic structural conflicts include two selected policies requiring different exact values for the same `applicableWhen` field or conflicting explicit `allowEmployeeEnteredPrice` values. The code does not infer natural-language conflicts from approved prose; owners remain responsible for that content review.
- Optional service selections carry only a Catalog service ID and optional quantity. Amounts always come from the currently approved, effective Catalog revision. Request schemas reject client-provided rates. Nothing multiplies a rate by a quantity or adds amounts.
- Selected approved topic text is composed into the existing `bookingPolicy` template value in selection order. Topic tokens can only reference the variable allowlist above; the existing domain renderer escapes inserted values and sanitizes resulting HTML. The exact property/locale EMAIL template supplies greeting, closing, and any fixed approved wording; absence blocks generation.
- The result uses a standard response envelope containing draft `{ subject, html, text, missingFields, warnings, revisions, ready }` plus safe blocking issue codes/topics. On source/context failure, HTTP 422 returns `ready:false`; no draft is saved. Error responses do not include guest data, full body values, or sensitive business values.
- Favorites use UUID topic IDs, but no content/revision snapshots. The UI loads current approved topics for the chosen property/locale/date before resolving an item; missing IDs require the user to revise the favorite.

## Storage and UI

- Add `email_favorites` and `email_favorite_topics` in additive migration 0006. Composite foreign keys enforce that a selected topic belongs to the favorite's property; rows cascade with the owning account/favorite. A new database receives no favorite/business rows.
- `GET/POST /api/me/favorites` and `DELETE /api/me/favorites/:id` derive owner identity from the session; delete checks the stored owner with admin bypass disabled. Cross-account attempts have no database side effects.
- Add an authenticated `/email` SPA route and role-neutral navigation. The page provides property, locale, explicit `asOf`, debounced autocomplete, keyboard selection, selected-topic order, schema-derived context fields, Generate, editable subject/body preview, revision/warning display, and favorite controls.
- Empty property/topic/template states disable generation. Generated and edited content lives only in Svelte component state; no local/session storage, analytics, request logging, or database write receives it. Copy remains a visible disabled SPEC-10 gate where the draft is unavailable; no clipboard behavior is implemented here.

## Review risks to test

- Alias/fuzzy search must never select automatically; duplicate canonical keys preserve first-selection order.
- Exact locale/date and approved-only lookup must prevent translation fallback, expired policy/rate reuse, and cross-property leakage.
- Context must be validated against revision conditions; structurally incompatible policy conditions must identify the affected topics.
- Client-supplied price overrides, unknown fields, oversized bodies, and template/KB injection must not produce a ready draft.
- Favorite ownership must not be bypassed by admin role; retired/deleted topics must be resolved again and block reuse.
- Empty production-style test databases must show no topics/templates/favorites and return no generated fallback.

## Builder's implementation decisions

- Reuse existing `renderTemplate`, `evaluatePolicyConditions`, and service interfaces; implement an email-specific resolver/orchestrator rather than changing CFM behavior.
- Use a normalized favorite/topic join table with an explicit position column; ordered selections are stable and referential integrity stays in PostgreSQL.
- Test fixtures live only in the isolated PostgreSQL test setup and are removed by suite teardown/disposable database cleanup.
- The current task worktree already contains uncommitted SPEC-04–06 changes, so do not commit or push this mixed worktree.
