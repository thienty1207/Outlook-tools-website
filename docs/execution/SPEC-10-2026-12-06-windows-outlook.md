# SPEC-10 Windows Outlook smoke test — 2026-12-06

**T10-05 paste result:** PASS — rich HTML was pasted into New Outlook and visually checked. The exact synthetic draft subject is no longer present in Outlook Drafts; it had no recipient and was never sent. The BRT app/browser and PostgreSQL 16 server are stopped, and process-only test credentials were cleared. The user removed the temporary PostgreSQL cluster, binaries, archive, and log; all exact test-artifact paths were verified absent. T10-05 cleanup is complete.

## Environment

- Repository: `main`, commit `3d43b7be5512763af3ae383602f680a0dc1d928c`.
- Windows build: 26300. Bun 1.4.5.
- Outlook Desktop: New Outlook for Windows 1.2026.1026.100. Classic Outlook 16.0.20625.20142 is also installed; New Outlook was tested.
- Browser: Chrome for Testing 158.0.8127.18. BRT was served locally at `http://127.0.0.1:5173/cfm`.
- PostgreSQL: isolated PostgreSQL 16.16 test cluster, loopback-only on port 55432, database `brt_windows_outlook_test`. The app signed in with a synthetic `role=user` account. PostgreSQL 18 on port 5432 was not changed.
- Docker was not needed for this test: the official EDB PostgreSQL 16.16 binary archive provided an isolated loopback test server. Docker Desktop installation could not proceed because Virtual Machine Platform is disabled and enabling it requires administrator rights. The supplied `postgres` credentials did not authenticate to the existing PostgreSQL 18 `test` database; PostgreSQL 18 on port 5432 was left untouched.
- Fixture content, account, property, policy, service, rate, CFM template, and signature were synthetic and existed only in the isolated test database. No recipient was entered and no message was sent.

## Automated checks on this Windows checkout

- `bun install --frozen-lockfile`: PASS.
- Umbrella `bun run test`: 139 passed, 1 failed. The Windows unit test `tests/unit/test-server-env.test.ts` invokes `/usr/bin/env`, which is unavailable on this host; the umbrella command stopped at that failure.
- `bun run test:database`: 17 passed, 0 failed, 151 assertions.
- `bun run test:integration`: 66 passed, 0 failed, 645 assertions; build passed.
- Browser suite startup through `bun run test:e2e:browser` hit a Windows `bunx --bun` executable-path issue. Running the Playwright CLI directly worked. Windows changed clipboard `text/plain` line endings from LF to CRLF; the Quick CFM and Email composer assertions now normalize CRLF/CR to LF before comparison. The targeted Email composer case passed, then the full browser suite passed **36/36**.

## T10-05 — New Outlook Desktop paste

- Opened Quick CFM directly at `/cfm` with the ordinary `user` role; no admin view was used.
- Generated a Vietnamese CFM preview with synthetic guest/property data, approved test service/rate and policy, and a synthetic signature. The preview subject matched the copied subject.
- Clicked **Copy body to Outlook**, copied the subject separately, and pasted both into a new Outlook draft. Outlook displayed the body as rich HTML: the table's rows and two columns remained aligned; the Vietnamese diacritics, policy text, and three-line signature appeared intact.
- Formatting note: Outlook did not show visible cell borders; the table structure remained clear through its bold labels and aligned values. Policy text wrapped naturally across lines.
- Outlook showed the draft as saved. The To field was empty; the draft was not sent. No screenshot or trace was saved. A targeted Outlook search and Drafts filter found no remaining item with the exact synthetic subject.
- Cleanup complete: the test draft is absent, local BRT/browser processes and PostgreSQL 16 are stopped, and test credentials were cleared from the PowerShell session. The user removed the isolated cluster directory, extracted binaries, ZIP archive, and server log from `%TEMP%`; verification confirmed every exact path absent. The password file was already absent.

## Outcome

The real Windows Outlook paste path works for this synthetic Quick CFM sample in New Outlook, the line-ending assertions pass on Windows, and temporary test artifacts have been removed. T10-01–06 are complete for the tested scope; T12-06 and T13-09 remain deferred under the existing owner/proxy/backup gates.
