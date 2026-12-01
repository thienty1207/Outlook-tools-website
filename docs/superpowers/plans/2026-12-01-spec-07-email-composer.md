# SPEC-07 Smart Email Composer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the authenticated, no-fallback Smart Email Composer and owner-scoped favorites for SPEC-07 without sending email or persisting generated drafts.

**Architecture:** Reuse the existing Knowledge Base, Catalog, Templates, sanitizer, policy evaluator, auth middleware, and design tokens. Add strict composer/favorite contracts, pure deterministic selection/policy logic, normalized PostgreSQL favorite metadata, one authenticated Hono router, and a Svelte composer page whose generated/editable values stay in memory.

**Tech Stack:** Existing Bun 1.4.5, TypeScript, Svelte 5, Hono, PostgreSQL, Drizzle, Zod, Fuse.js, Bun Test, and Playwright. Add no dependency, AI API, cache, or other service.

**Spec:** `BRT_Spec_Pack_v1.2/specs/SPEC-07-email-composer.md`; test contract `BRT_Spec_Pack_v1.2/tests/TEST-07-email-composer.md`; design `docs/superpowers/specs/2026-12-01-spec-07-email-composer-design.md`.

## Global Constraints

- Production reads only owner-approved topic, policy, template, and rate revisions; missing sources block generation with an empty/unconfigured state.
- No production seeds, demo content, guessed policy/template text, fallback generation, AI, translation, mailbox access, or automatic email sending.
- TEST-07 uses synthetic records only in isolated real PostgreSQL `_test` databases and automatically cleans all fixture records/accounts.
- Generated preview, guestName, request variables, and editor changes are transient; no logging, analytics, localStorage/sessionStorage, or persistence.
- API generation accepts at most 20 topics and 32 KiB JSON, rejects unknown variables, and returns `ready:false` on blocking issues.
- Rates come only from effective approved Catalog revisions; request fields never supply rate amounts; no multiplication, summing, tax, or total calculation.
- Favorites persist label/property/locale/ordered topic IDs only; current revisions are resolved on reuse; owner checks derive from session identity and disable admin bypass.
- Preserve SPEC-01–06 behavior, the 42-function scope, and the established application stack. Copy remains SPEC-10 scope. Do not bypass the T06-07 owner approval gate.

## Review Focus

- Search suggestion is not selection; canonical alias duplicates are deduped and preserve user order — T07-01/T07-02.
- Expired, cross-property, wrong-locale, missing, or ambiguous topics/templates/rates block with safe topic-specific diagnostics — T07-03/T07-04/T07-05/T07-08.
- Client rate override, unknown variables, oversize body, and unsafe KB/template markup cannot yield a ready draft — T07-02/T07-05.
- User/editor/admin cannot read or delete another principal's favorite, and admin has no owner bypass — T07-06.
- Favorite uses current revisions and blocks when a topic was retired — T07-07.
- Empty production-shaped tables remain empty/unconfigured, with no fallback topic/template or persisted preview — T07-08.

---

### Task 1: strict contracts and deterministic composer rules

**Files:**
- Create `packages/contracts/src/email-composer.ts` and `tests/unit/email-composer.test.ts`.
- Modify `packages/contracts/src/index.ts` and `packages/contracts/src/knowledge-base.ts`.
- Create `packages/domain/src/email-composer.ts` and modify `packages/domain/src/index.ts`.

**Interfaces:**
- `emailGenerateRequestSchema` parses `{ propertyId, locale, asOf, topicKeys, variables, guestName? }`, limits topics to 20 and guestName to 200 characters. `variables` is strict and allows only `childAge?: number`, `guestCount?: number`, `propertyCode?: string`, `roomCode?: string`, `serviceCode?: string`, `bookingChannel?: string`, `paymentMethod?: string`, `checkIn?: ISO date`, `checkOut?: ISO date`, `serviceItems?: { serviceCodeId: UUID, quantity?: integer }[]`, and `employeeEnteredPriceVnd?: digit string`; unknown keys and client-supplied Catalog amounts are rejected. Route body limit is 32 KiB.
- `emailFavoriteCreateSchema` parses `{ label, propertyId, locale, topicIds }` with 1–20 unique UUIDs and a bounded label.
- `canonicalizeTopicKeys(topicKeys: string[]): string[]` removes duplicates while retaining first occurrence.
- `validateSelectedPolicies(topics, variables)` returns deterministic missing-context, nonmatching-condition, invalid-condition, employee-price-permission, and structural-conflict issues with topic keys.
- `renderTopicBody(source, variables)` substitutes only allowed context placeholders and rejects malformed/unknown tokens.

- [x] Write unit tests for ordered canonical deduplication, strict unknown-variable rejection, supported topic placeholders, unclosed/unknown placeholder rejection, missing childAge, numeric bounds, exact-match mismatch, duplicate same-field policy conflict, employee-entered price allowed/denied by explicit policy, and safe handling of markup-like values.
- [x] Run `bun test tests/unit/email-composer.test.ts`; expected RED because the contracts/domain module and tests are new. Observed 0 pass/1 expected module-load error for missing contract module.
- [x] Extend the existing KB policy conditions schema additively with optional `allowEmployeeEnteredPrice`; missing flag means false. Implement Zod contracts and pure selection/context/policy helpers using the existing `evaluatePolicyConditions` contract.
- [x] Re-run focused unit tests; `bun test tests/unit/email-composer.test.ts tests/unit/knowledge-base.test.ts tests/unit/templates.test.ts` passed 26 tests / 83 assertions. `bun run typecheck` passed with 0 Svelte errors/warnings.

### Task 2: normalized owner-owned favorite persistence

**Files:**
- Create `packages/db/migrations/0006_spec07_email_favorites.sql` and `packages/db/tests/spec07-migration.test.ts`.
- Modify `packages/db/migrations/meta/_journal.json`, `packages/db/src/schema/index.ts`, and `packages/db/src/index.ts`.
- Create `packages/db/src/schema/email.ts` and `packages/db/src/email-favorites.ts`.
- Create/update `tests/integration/email-composer.test.ts` for DB service cases.

**Interfaces:**
- `EmailFavoritesService.listFavorites(ownerId, filter?)`, `createFavorite(ownerId, input)`, `getFavoriteOwnerId(id)`, and `deleteFavorite(id, ownerId)`.
- Favorite rows contain `id`, `ownerId`, `label`, `propertyId`, `locale`, ordered `topicIds`, and `createdAt`; no content, body, guest data, or revision snapshot.

- [x] Write migration tests for empty fresh tables, previous SPEC-02–06 data preservation, composite property/topic referential integrity, stable topic positions, and owner/favorite cascade behavior.
- [x] Run `bun test packages/db/tests/spec07-migration.test.ts`; expected RED because migration 0006/schema symbols are absent.
- [x] Add additive empty migration and normalized Drizzle schema with composite foreign keys and uniqueness; add the DB service filtered by the supplied owner ID.
- [x] Re-run migration tests on a disposable PostgreSQL 16 test database; expected PASS with no business/favorite seed rows.
- [x] Add service integration tests for create/list/delete, cross-owner lookup, stale topic preservation, and cleanup; verify all fixtures disappear at teardown.

### Task 3: authenticated generation and favorite APIs

**Files:**
- Create `apps/api/src/email.ts`.
- Modify `apps/api/src/app.ts`, `apps/api/src/index.ts`, and `tests/integration/email-composer.test.ts`.

**Interfaces:**
- `POST /api/email/generate` receives the strict SPEC shape and returns `{ draft, issues, requestId }`; 422 source/context failures contain `draft.ready:false` and safe issues, while success is transient and no-store.
- `GET/POST /api/me/favorites` and `DELETE /api/me/favorites/:id` return only selection metadata and derive current owner from `authPrincipal`.
- Generation resolves exact property/locale/date-approved topics, policies, EMAIL template, approved service rates, and current-user signature through existing services. It returns current source revisions and never persists a draft.

- [x] Write HTTP integration tests first for unauthenticated access, T07-03 missing/conflicting policy context, T07-04 missing locale, T07-05 expired Catalog rate/client rate override plus allowed/denied employee-entered price, T07-06 user/editor/admin cross-account ownership denial and unchanged DB state, T07-07 stale favorite resolution, T07-08 empty DB/unconfigured response, and 32 KiB body limit.
- [x] Run focused integration tests; expected RED because the routes/service table are absent.
- [x] Implement the composer router with bounded JSON reading, strict schemas, shared API auth/Origin protections, `requireOwner(...,{allowAdmin:false})` for favorite resource operations, exact revision lookup, sanitized `renderTemplate`, and no logging/persistence.
- [x] Wire services and protected routes, then rerun focused PostgreSQL integration tests; expected PASS with no denied DB side effects.
- [x] Add a test asserting render input/guestName/preview never appears in DB audit, favorite rows, URL, or logs; rerun the API integration file.

### Task 4: role-neutral composer interface and browser behavior

**Files:**
- Create `apps/web/src/lib/EmailComposer.svelte` and `tests/e2e/email-composer.spec.ts`.
- Modify `apps/web/src/App.svelte` and `apps/web/src/app.css`.

- [x] Write E2E tests for T07-01 keyboard search/selection and editable transient preview, T07-02 alias/canonical dedupe, T07-06 favorites/ownership UI, T07-08 empty state and unavailable Generate/Copy, plus responsive layout and loading/error states.
- [x] Run `bunx --bun playwright test tests/e2e/email-composer.spec.ts`; expected RED because the route/component are absent.
- [x] Implement the design-token page with explicit property/locale/date, 200 ms debounced KB search, keyboard up/down/Enter, explicit fuzzy selection, ordered chips, schema-derived input fields, safe editable preview, visible revisions/issues, and metadata-only favorites.
- [x] Re-run the focused Playwright test; expected PASS, with no local/session storage for draft content.

### Task 5: acceptance evidence and regression

**Files:**
- Update `BRT_Spec_Pack_v1.2/specs/SPEC-04-knowledge-base.md`, `BRT_Spec_Pack_v1.2/tests/TEST-04-knowledge-base.md`, `BRT_Spec_Pack_v1.2/specs/SPEC-07-email-composer.md`, `BRT_Spec_Pack_v1.2/tests/TEST-07-email-composer.md`, `BRT_Spec_Pack_v1.2/README.md`, and top-level `README.md`.
- Create `docs/execution/SPEC-07-2026-12-01.md` and `.superpowers/sdd/2026-12-01-spec-07-email-composer/progress.md`.

- [x] Record each T07-01–T07-08 result with actual commands/evidence; keep any unrun manual/release gate deferred and never synthesize PASS.
- [x] Run full `bun run test` on a fresh disposable PostgreSQL test instance with required isolated-DB flags; expected all unit, migrations, API integration, built-server and Playwright suites pass and fixtures/container clean up.
- [x] Run `bun run typecheck`, `bun run lint`, `bun run build`, `bun audit`, and `git diff --check`; record exact outputs.
- [x] Complete a whole-diff review (self-review, because this execution is in a no-delegation session), then record any fix by TDD and rerun the full suite.
- [x] Accept SPEC-07 only for the implemented automated scope; preserve the SPEC-06 T06-07 owner gate, SPEC-09/10/11/13 gates, and confirm no production business fixtures were added.

## Plan self-review

- R01/R02 map to Task 4; R03/R05/R06 to Tasks 1 and 3; R04/R07/R08/R09/R11 to Tasks 3 and 4; R12 and SPEC-03 ownership gate to Tasks 2–4. T08 empty production state is tested in both Task 3 and Task 4.
- The API resolves existing approved rows only; migration 0006 adds schema only. No generated content or synthetic fixtures enter production rows.
- `serviceItems` carry only service IDs/quantities; amount is always read from an effective approved Catalog revision. Client amount overrides are rejected; there is no price arithmetic.
- The current worktree contains uncommitted SPEC-04–06 changes. Do not commit or push the mixed worktree as part of SPEC-07.
