# SPEC-10 supplementary execution evidence — Outlook Web on Linux (2026-12-05)

## Result

**Supplementary Outlook Web paste check: PASS.** This is not the Windows Outlook T10-05 acceptance gate; SPEC-10 remains PARTIAL.

## Environment and steps

- Linux Ubuntu 26.04.1; local BRT dev UI at `http://127.0.0.1:5173/cfm`; Outlook Web at `https://outlook.live.com/mail/` in the already authenticated browser session. Outlook plugin profile lookup also succeeded.
- Used the existing isolated PostgreSQL test database `brt_client_review_test` in the loopback-only `brt-client-review-db` container (`127.0.0.1:55439`). No production database or production configuration was used.
- Inserted one temporary synthetic property, room, service/rate, policy, CFM template and staff signature. Test values were visibly labeled `SYNTHETIC TEST ONLY`; no customer or sensitive data was used.
- Selected the test property in Quick CFM, entered synthetic booking fields, generated the preview, and clicked BRT's **Copy body to Outlook** control. BRT reported `CFM body copied as HTML for Outlook.` The copied clipboard contained `text/html` (535 characters, a `<table>` and Vietnamese accent text) and `text/plain` (372 characters, same Vietnamese accent text).
- Pasted with `Ctrl+V` into a new unsent Outlook Web draft. Outlook exposed a four-row table in the compose DOM; the screenshot showed the columns and rows aligned, Vietnamese text intact, and policy/signature paragraphs intact. The CFM subject was separately copied from BRT and pasted into the Outlook subject field.

## Cleanup and limits

- No message was sent. The unsent test draft was discarded; a subsequent Outlook search for its synthetic subject returned zero results.
- The synthetic property, template, room, service/rate, policy and signature were deleted from the isolated test database; cleanup queries returned zero rows for the test property, template, room, service and signature. The browser clipboard was cleared and the temporary BRT test tab was closed.
- This verifies the Linux browser → Outlook Web paste path only. It does not verify classic or new Outlook for Windows, nor the appearance of the four owner-provided production CFM templates. Record T10-05 as NOT RUN for its specified Windows client; do not mark SPEC-10 accepted from this supplementary result.
