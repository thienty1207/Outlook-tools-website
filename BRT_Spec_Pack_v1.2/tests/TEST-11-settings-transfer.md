# TEST-11 — Settings, import/export nghiệp vụ và audit

**Linked spec:** [SPEC-11](../specs/SPEC-11-settings-transfer.md)  
**Status:** Automated T11-01–T11-06 **PASS** on isolated PostgreSQL; Settings E2E **PASS**. Production configuration remains owner-controlled.
**Dependencies:** 03, 04, 05, 06
**Test fixtures:** Synthetic business fixtures and test accounts are allowed only in isolated test environments. Database integration tests use real PostgreSQL; fixture rows are automatically cleaned. Never use real customer, personal, payment, or other sensitive data as test input. Test records must not enter production migrations/seeds, production UI, or release artifacts. Synthetic fixtures verify technical behavior; they do not certify owner approval of production business content.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Restic/rsync là host tools dự kiến, không có backup target/schedule. Export nghiệp vụ không thay thế backup PostgreSQL; không sao lưu vào cùng SSD như bản duy nhất.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Synthetic business fixtures và test accounts chỉ được tạo trong isolated test environment; database tests dùng PostgreSQL thật và tự cleanup; không dùng customer/PII/payment data thật hoặc để test rows vào production/release artifacts. Payload validation/security chỉ là test kỹ thuật, không phải business record và không được persist.
- UNIT: Bun Test cho logic thuần. INT: Bun Test + Hono request + PostgreSQL test database cô lập; test-only fixtures được phép và phải tự cleanup, tuyệt đối không chạy trên production/shared DB. E2E có thể dùng synthetic test accounts trong môi trường cô lập. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: ghi kết quả thực tế, không fake pass; synthetic fixtures không thay thế production/release approval.
- Test files executable đề xuất: `tests/unit/settings-transfer.test.ts`, `tests/integration/settings-transfer.test.ts`, `tests/e2e/settings-transfer.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T11-01 | INT | Export synthetic configuration fixture trong DB test cô lập, inspect schema/keys | Schema version rõ; chỉ dữ liệu cấu hình, không users/tokens/payment mặc định/guest/secret hoặc derived financial amounts; fixture tự cleanup. |
| T11-02 | INT | Dry run valid import rồi kiểm DB | Counts đúng; DB chưa đổi. |
| T11-03 | INT | Import có orphan FK, invalid effective dates, unknown fields | Reject toàn bộ; không partial write. |
| T11-04 | INT | Import payload cố set APPROVED hoặc overwrite active | Chỉ draft hoặc reject; existing approved nguyên vẹn. |
| T11-05 | INT | Apply cùng dataset hai lần | Không nhân bản; báo duplicate/idempotent. |
| T11-06 | SEC | Editor gọi export/import, admin xem audit | Editor 403; audit metadata không bank values/payload. |

## Actual execution — 2026-12-04

| ID | Result | Evidence |
|---|---|---|
| T11-01 | PASS | Export test inspects the versioned snapshot and verifies payment profiles, signatures, identities, guest data and audit payload are excluded. |
| T11-02 | PASS | PostgreSQL dry-run returns counts/issues without changing business row counts. |
| T11-03 | PASS | Unknown fields and invalid/orphan references reject the whole request; transaction rollback leaves no partial rows. |
| T11-04 | PASS | Approval-state and overwrite attempts do not replace the current approved configuration. |
| T11-05 | PASS | Confirmed imports create DRAFT revisions; repeated apply is idempotent and records metadata only. |
| T11-06 | PASS | Editor is denied transfer routes; administrator audit contains only allowlisted metadata. |
| Settings E2E | PASS | Unconfigured state, non-PII property/locale preference, role visibility, export, validate-only and explicit-confirm UI passed in Playwright. |
| Production owner approval | DEFERRED | Synthetic fixtures prove transfer behavior only. They do not approve real rates, templates, properties or policies. |

Execution: `bun test tests/unit/settings-transfer.test.ts` — 5 passed / 15 assertions; `BRT_REQUIRE_SETTINGS_TRANSFER_TEST_DB=1 bun test tests/integration/settings-transfer.test.ts` — 9 passed / 59 assertions on disposable PostgreSQL 16; `bunx --bun playwright test tests/e2e/settings-transfer.spec.ts` — 1 passed. Full regression results are recorded in [SPEC-11 execution evidence](../../docs/execution/SPEC-11-2026-12-04.md).

**Downstream note:** Round-tripping room/service aliases does not close SPEC-08 Reservation shorthand compatibility. T10-05 remains outside this test and is not satisfied by Settings E2E.

## Independent regression recheck — 2026-12-05

`bun run test` on a fresh isolated PostgreSQL 16 database passed **140 unit, 17 migration/database, 66 PostgreSQL/API integration, 1 built-server smoke, and 36 Playwright tests (260 total, 0 failed)** with `BRT_REQUIRE_SETTINGS_TRANSFER_TEST_DB=1`. All 9 TEST-11 PostgreSQL/API cases and Settings E2E passed. All 21 business/auth/audit tables contained 0 rows after fixture cleanup. Typecheck, lint, build, Compose config, Docker runtime-content check and diff check passed. The current one-low finding from `bun audit` is documented under TEST-12/SPEC-12; it does not change TEST-11's transfer behavior result.

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.
