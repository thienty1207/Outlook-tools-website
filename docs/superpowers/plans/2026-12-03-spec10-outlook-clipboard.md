# SPEC-10 Outlook Clipboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement safe, user-initiated subject and rich-body copying from approved Email and CFM previews into Outlook.

**Architecture:** Add one browser clipboard helper that writes `text/html` and `text/plain`, falls back to real `writeText`, and reports when manual selection is needed. Integrate it into EmailComposer and QuickCfm; use generated sanitized HTML until the body is edited, then escape the edited plain text into safe HTML.

**Tech Stack:** Svelte 5, TypeScript, Clipboard API, Bun, Playwright, isolated PostgreSQL test database.

**Spec:** `BRT_Spec_Pack_v1.2/specs/SPEC-10-workspace-clipboard.md`

## Global Constraints

- Production copy uses only currently approved preview sources; test fixtures stay in isolated test environments.
- Use `navigator.clipboard.write` with `ClipboardItem` containing `text/html` and `text/plain`; invoke from a user click.
- Show success only after clipboard Promise resolution; clearly distinguish HTML and plain-text success.
- Never read the clipboard in application code or persist clipboard content/history.
- Disable copy for missing blocking fields or stale previews.
- Escape user-edited plain text before creating HTML; preserve line breaks and UTF-8.
- Do not claim Outlook compatibility until the manual Windows/Outlook gate is performed.

## Review Focus

- Clipboard APIs unavailable or denied: fall back to actual `writeText`, then select the relevant field and explain manual copy.
- Body edit contains script/handler/remote-image markup: copied HTML must treat it as literal text and trigger no remote request.
- Booking details change after generation: stale preview must be cleared and copy unavailable.
- Rich clipboard data contains Vietnamese and a table: both MIME payloads must match the current preview and preserve readable content.
- Keyboard/mobile use: buttons remain labelled, focusable, and the workspace has no horizontal overflow at 390px.

---

### Task 1: Shared clipboard helper and Quick CFM

**Files:**
- Create: `apps/web/src/lib/outlook-clipboard.ts`
- Modify: `apps/web/src/lib/QuickCfm.svelte`
- Test: `tests/e2e/quick-cfm.spec.ts`

**Interfaces:**
- Produces: `copyOutlookSubject(subject: string): Promise<"text" | "manual">` and `copyOutlookBody(html: string, text: string): Promise<"html" | "text" | "manual">`.
- `QuickCfm` supplies the sanitized generated CFM HTML when unchanged, and escaped HTML from the current plain-text editor value after body edits.

- [ ] Write T10 CFM browser tests first: actual clipboard rich/plain content and separate subject copy; fallback with `ClipboardItem` unavailable; denied permissions/manual selection; not-ready/stale-copy disabled; malicious edits escaped; mobile layout and keyboard focus.
- [ ] Run `bunx --bun playwright test tests/e2e/quick-cfm.spec.ts --grep "T10-"` and verify expected failures because copy controls are unavailable.
- [ ] Implement helper and Quick CFM copy controls, statuses, fallback and manual-selection behavior.
- [ ] Run the targeted T10 CFM Playwright tests and verify all pass.

### Task 2: Email integration and acceptance evidence

**Files:**
- Modify: `apps/web/src/lib/EmailComposer.svelte`
- Modify: `tests/e2e/email-composer.spec.ts`
- Modify: `BRT_Spec_Pack_v1.2/tests/TEST-07-email-composer.md`
- Modify: `BRT_Spec_Pack_v1.2/tests/TEST-10-workspace-clipboard.md`
- Modify: `BRT_Spec_Pack_v1.2/specs/SPEC-10-workspace-clipboard.md`
- Modify: `BRT_Spec_Pack_v1.2/README.md`
- Create: `docs/execution/SPEC-10-2026-12-03.md`

**Interfaces:**
- Consumes: Task 1 `copyOutlookSubject` and `copyOutlookBody`.
- Produces: Email preview controls with the same MIME, fallback, disabled-state, and manual-selection guarantees as Quick CFM.

- [ ] Update the existing Email browser test first to require subject/body copy and safely copied edits; add actual clipboard MIME assertions and fallback coverage.
- [ ] Run `bunx --bun playwright test tests/e2e/email-composer.spec.ts --grep "T10-|T07-01/T07-02/T07-03/T07-06"` and verify failure at the disabled copy control.
- [ ] Integrate the shared helper in EmailComposer; remove the obsolete expectation that copy is deferred to SPEC-10.
- [ ] Run Email browser tests, then typecheck, lint, build, unit, database, integration, and browser suites on the isolated test setup.
- [ ] Record per-case TEST-10 results and evidence. Keep T10-05 NOT RUN/BLOCKED until a real Windows Outlook paste check is completed; mark SPEC-10 PARTIAL if that gate remains open.
- [ ] Update README with SPEC-10 implementation and gate status, then commit and push the branch.
