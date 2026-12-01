# SPEC-04 Knowledge Base Design

**Status:** Implementation design, based on the accepted BRT v1.2 SPEC-04 and TEST-04.

## Intent

Give staff a real, authenticated Knowledge Base for approved property information and policy. Editors can create and revise drafts. Admins approve or retire revisions with a recorded reason. Staff lookup returns only approved revisions effective for the requested property, locale, and date. A new production database remains empty until an operator enters real, approved business content.

## Goals

- Implement the SPEC-04 topics, search, revisions, effective dates, declarative policy conditions, audit, and role integration.
- Keep approved revisions immutable. Editing an approved revision creates a new draft.
- Normalize Vietnamese and English aliases and return ranked suggestions without choosing a result implicitly.
- Display an empty/unconfigured state when property or approved content is missing.
- Exercise the real API and PostgreSQL authorization side effects with synthetic fixtures confined to an isolated test database.

## Non-goals

- No fabricated production properties, topics, policies, prices, aliases, templates, or demo content.
- No business-content auto-translation, expression evaluation, AI generation, booking endpoints, or template generation.
- No service-code or room-code catalog ownership beyond the topic aliases required by this phase; canonical catalogs remain with SPEC-05.
- No production deployment or owner approval of hotel policy.

## Constraints

- Preserve the accepted SPEC-01/02/03 behavior, all 42 business functions, and the Svelte 5 + Hono + Bun + PostgreSQL + Drizzle stack.
- Production migrations remain schema-only. Database integration tests use real PostgreSQL in an isolated loopback `_test` database, separate migration/app roles, synthetic fixtures, and automatic cleanup.
- `GET /api/kb/topics` and `/api/kb/search` expose only approved, effective revisions to ordinary users. Draft and retired content is management-only.
- Role checks run server-side: editor/admin manage drafts; admin alone approves and retires. Denials do not mutate revision or audit rows.
- API pagination is capped at 100 items and search input at 200 characters.

## Approaches

1. **Use the SPEC-02 tables and extend them narrowly (selected).** The database already has property, topic, alias, revision, effective-window, immutability, overlap, and audit structures. Add only the approval reason/audit metadata needed by SPEC-04, then add the service, API, UI, and test code. This preserves accepted schema and keeps upgrades additive.
2. **Replace the business schema with a new Knowledge Base model.** This duplicates accepted SPEC-02 tables and increases upgrade and preservation risk without adding required behavior.
3. **Introduce a database search extension/service.** This adds infrastructure outside the approved stack and is unnecessary for the current Knowledge Base scope; Fuse.js is already the selected in-process fuzzy search library.

## Design decisions

- Keep business data in PostgreSQL; do not use fallback/sample records. Admins can create actual property records because no property fixtures or seeds may ship and the existing admin interface otherwise has no way to configure a fresh database.
- Create a revision through `POST /api/admin/kb/revisions`; create a topic record in the same transaction when the property/topic key does not exist. Accept optional alias sets by locale so aliases can be edited without inventing localized content.
- Edit only DRAFT revisions with `PATCH`. Revisions in APPROVED state are copied into a new draft by submitting a new revision.
- Use the existing PostgreSQL effective-range exclusion constraint for overlap rejection; map overlap conflicts to 409 and invalid condition/context schemas to 422.
- Conditions are typed data only: bounded age and guest-count ranges plus a finite allowlist of exact-match context fields. Evaluation reports `MISSING_CONTEXT` whenever a required value is absent; it never guesses or executes code.
- Search exact canonical topic key and exact normalized alias before Fuse.js suggestions. Use NFC/whitespace/case normalization and a folded search key that maps Vietnamese `đ/Đ` to `d`. Return every ambiguous target for staff selection.
- Store topic alias sets against `content_revision_id`, not the logical topic. Public search reads aliases only from the selected approved revision, so draft alias edits cannot affect existing approved search. The additive migration copies existing topic-level aliases onto their associated revisions for upgrade preservation; a fresh database still receives no business rows.
- Include active, already-configured service-code aliases in the same search result set and provide editor/admin alias maintenance against existing service-code rows. SPEC-05 still owns creation and approval of canonical service codes and rates.
- Store approval/retirement reasons in the audit event. Do not include reason text in logs or generic error responses.
- Require an explicit `asOf` date for user lookup and show an “Effective on” date control with no implicit booking-date/current-date fallback. Management screens show approval/retirement actor, timestamp, and reason from the audit trail.
- Keep property creation admin-only. If an alias matches multiple targets, show all candidates and require an explicit staff selection; search results never create or apply content.
- Add only the management/property listing endpoints needed for the UI; do not add downstream email/CFM business endpoints.

## Acceptance evidence

TEST-04 executable unit, PostgreSQL integration, API authorization, and Playwright cases; fresh schema migration and empty-database check; full regression, typecheck, lint, build, and review evidence. Any manual or production gate not executed remains explicitly deferred.
