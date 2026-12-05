# SPEC-06 T06-07 Runtime Comparison Plan

> **For agentic workers:** Implement this plan task-by-task. Each step must produce checkable evidence.

**Goal:** Compare all four current Word confirmation forms with BRT's runtime CFM output and record exactly which T06-07 acceptance criteria pass.

**Architecture:** Treat the user-selected DOCX as a private source. Extract its four layouts into a sanitized, test-only comparison; run the existing BRT template renderer with synthetic values in an isolated PostgreSQL test environment; inspect generated previews against the source. Keep business/payment source values and test artifacts out of Git, production data, and release artifacts.

**Tech Stack:** Bun 1.4.5, Svelte 5, Hono, PostgreSQL 16, Drizzle, Bun Test, Playwright, the existing `renderTemplate` domain service, and the bundled DOCX renderer.

**Spec:** `BRT_Spec_Pack_v1.2/specs/SPEC-06-templates.md`; `BRT_Spec_Pack_v1.2/tests/TEST-06-templates.md`.

## Global Constraints

- Preserve all four forms: Resort/Villa × Vietnamese/English.
- Do not modify or commit the source DOCX.
- Never use actual guest or sensitive payment information as test-fixture values.
- Do not add production rows, seed data, business endpoints, dependencies, or migrations.
- The user's explicit selection of this source is the source-selection approval; do not treat the current production database as configured.
- Preserve the 42 business functions and locked tech stack.

## Review Focus

- Source sample booking data must be redacted before it reaches test artifacts.
- Placeholder mapping must use only fields already supported by SPEC-06.
- Runtime output must keep all four exact locale/variant selections and never fall back.
- Prices/totals must be inserted as supplied; no new calculations may appear.
- Unsupported source content must remain visibly unresolved rather than guessed.

---

### Task 1: Revalidate and sanitize the current source

**Files:**
- Read: `BRT_Spec_Pack_v1.2/wordBWPtemplates/Final Confirmation Templates.docx` in the user's checkout.
- Modify: temporary files only under `/tmp`.
- Evidence: `docs/execution/SPEC-06-2026-12-01.md`.

**Interfaces:**
- Consumes: the four owner-selected Word forms and existing SPEC-06 placeholder contract.
- Produces: four redacted comparison inputs that contain no guest or payment values.

- [x] Verify the current source is the same four-form document selected on 2026-12-02; inspect all pages.
- [x] Replace sample booking, guest, and payment values in the temporary comparison copy with explicit placeholders; leave the source unchanged.
- [x] Record the field-to-placeholder mapping and note that payment and policy content must be owner-approved before production.

### Task 2: Run all four previews through BRT

**Files:**
- Modify only if evidence requires: `tests/integration/templates.test.ts`, `packages/domain/src/templates.ts`.
- Temporary output: `/tmp/brt-spec06-t06-07/`.

**Interfaces:**
- Consumes: sanitized four-form inputs and synthetic test-only values.
- Produces: one current-runtime preview for each exact variant/locale pair.

- [x] Add a failing regression for any uncovered discrepancy before changing renderer code (the RED test found that the sanitizer removed all table layout attributes).
- [x] Generate all four variants through the existing PostgreSQL-backed SPEC-06 endpoint using synthetic fixtures and automatic cleanup.
- [x] Render all four source-derived previews through `renderTemplate` and visually inspect the runtime screenshots against the Word table structure.
- [x] Run the focused SPEC-06 PostgreSQL/API tests through the full regression suite after the bounded layout-attribute change; the current clean full suite passed.

### Task 3: Update acceptance status and request only required owner review

**Files:**
- Modify: `BRT_Spec_Pack_v1.2/specs/SPEC-06-templates.md`, `BRT_Spec_Pack_v1.2/tests/TEST-06-templates.md`, `docs/execution/SPEC-06-2026-12-01.md`, `README.md`.

**Interfaces:**
- Consumes: verified previews and test outputs.
- Produces: accurate T06-07 status and a concrete review artifact if approval remains manual.

- [x] Mark source structure and technical runtime mapping PASS only after all four outputs preserve the supported rows, merges, and field mapping.
- [x] Record that the user's selected source and T06-07 technical mapping are accepted, while production template/payment rows remain empty until admin configuration.
- [x] Update README/spec/test/evidence so T06-07 no longer blocks SPEC-09 or requires duplicate source-selection approval.
