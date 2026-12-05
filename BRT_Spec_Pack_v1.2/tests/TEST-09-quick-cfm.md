# TEST-09 — Quick CFM Generator và review form

**Linked spec:** [SPEC-09](../specs/SPEC-09-quick-cfm.md)  
**Status:** Automated T09-01, T09-01P and T09-02–T09-08 **PASS** on isolated PostgreSQL and browser suites. Production remains unconfigured until an administrator enters approved content; SPEC-10's real Outlook paste is a separate manual acceptance gate.
**Dependencies:** 03, 05, 06, 08
**Test fixtures:** Synthetic business fixtures and test accounts are allowed only in isolated test environments. Database integration tests use real PostgreSQL; fixture rows are automatically cleaned. Never use real customer, personal, payment, or other sensitive data as test input. Test records must not enter production migrations/seeds, production UI, or release artifacts. Synthetic fixtures verify technical behavior; they do not certify owner approval of production business content.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. CFM dùng catalog/template trong PostgreSQL, chạy bằng Bun; không cần Word/PDF server hoặc Outlook API. Không đưa dữ liệu khách thật vào log hoặc test.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Synthetic business fixtures và test accounts chỉ được tạo trong isolated test environment; database tests dùng PostgreSQL thật và tự cleanup; không dùng customer/PII/payment data thật hoặc để test rows vào production/release artifacts. Playwright trace/screenshot/video và automatic page snapshot phải tắt; không dùng screenshot/page-snapshot matchers; assertion/error/report không được chứa giá trị business thật. Payload validation/security chỉ là test kỹ thuật, không phải business record và không được persist.
- UNIT: Bun Test cho logic thuần. INT: Bun Test + Hono request + PostgreSQL test database cô lập; test-only fixtures được phép và phải tự cleanup, tuyệt đối không chạy trên production/shared DB. E2E có thể dùng synthetic test accounts trong môi trường cô lập. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: ghi kết quả thực tế, không fake pass; synthetic fixtures không thay thế production/release approval.
- Test files executable đề xuất: `tests/unit/quick-cfm.test.ts`, `tests/integration/quick-cfm.test.ts`, `tests/e2e/quick-cfm.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T09-01 | E2E | Nhập synthetic booking qua các trường có cấu trúc, review từng field, chọn synthetic approved-template fixture và generate | Preview chỉ hiển thị đúng fixture values; không tính room total/booking total/tax/VAT/discount/debt; ready chỉ khi field bắt buộc có dữ liệu; fixtures tự cleanup. |
| T09-01P | E2E | Nhập synthetic line theo format BRT, parse, review, apply, rồi generate | Parse → review → generate dùng template/policy/catalog fixture active; booking code vẫn tách khỏi CFM confirmation number; service rate lấy từ server-side catalog; không tính total. |
| T09-02 | INT | Tamper roomLabel, service unit rate, service revision, bank profile trong payload; gửi roomRateVnd staff-supplied hợp lệ | Reject unknown fields hoặc bỏ qua theo schema; server resolve room/service labels, service rate và revision canonical; chỉ validate/chèn roomRateVnd do staff nhập, không lấy giá phòng từ catalog. |
| T09-03 | INT | Rate hết hạn, stay cắt 2 mức, policy thiếu context | 422 blocking; không output ready, không tự chọn/nhân/cộng rate hoặc tạo total. |
| T09-04 | E2E | Đổi Resort sang Villa hoặc EN sang VI sau parse | Revalidate và chọn đúng template; preview cũ invalidated. |
| T09-05 | INT | Ngày checkout <= checkin hoặc unknown service khi bypass parser | 422; server không tin parser client. |
| T09-06 | E2E | Edit text preview rồi sửa ngày booking | Modified indicator; sửa ngày invalidate preview, phải generate lại. |
| T09-07 | SEC | Inspect DB, logs, browser storage sau generate/reload | Không lưu guestName/input/preview. |
| T09-08 | E2E/INT | Synthetic test account đăng nhập vào môi trường cô lập; chọn một property không có room/service/template/policy được duyệt; gọi generate và API trực tiếp. Fresh-database emptiness is separately checked by T02-01. | UI báo empty/unconfigured, không có default room/service/rate/template/policy; Generate/Copy unavailable. API chặn và `ready=false`, không tạo fallback. Diagnostic output generic; fixture và test account tự cleanup. |

## Kết quả thực thi — cập nhật 02/12/2026

| ID | Status | Evidence |
|---|---|---|
| T09-01 | PASS — structured path | Playwright và API integration xác minh nhập booking có cấu trúc, resolve nguồn được duyệt và tạo preview. |
| T09-01P | PASS | Playwright parse → review → apply → generate trên isolated fixtures; CFM preview dùng field staff đã review và giữ booking code riêng. Format `label: value | ...` do BRT quy định, không khẳng định là shorthand hiện tại của Reservation. |
| T09-02 | PASS | Unit/API/PostgreSQL integration từ chối trường label/rate/revision client tự gửi; server dùng room/service labels, unit rate và revision hiện hành; room rate staff nhập được giữ nguyên, không nhân theo quantity/nights. |
| T09-03 | PASS | PostgreSQL/API test block rate hết hạn, stay cắt hai revision, thiếu policy context và policy không áp dụng; response `ready:false`, không audit CFM thành công. |
| T09-04 | PASS | PostgreSQL/API test resolve đủ EN/VI × RESORT/VILLA; Playwright đổi variant xác nhận preview cũ bị xóa, và chỉ hiện/giữ Manual total khi template được duyệt có khai báo field đó. |
| T09-05 | PASS | API/PostgreSQL integration block ngày stay sai, room/service không tồn tại và rate không có hiệu lực. API unit tests block alias mơ hồ; direct endpoint validation does not rely on a parser. |
| T09-06 | PASS | Playwright sửa nội dung preview thấy modified indicator; sửa ngày booking xóa preview để yêu cầu generate lại. |
| T09-07 | PASS — local scope | PostgreSQL xác minh generation audit chỉ có actor/template/revision/event metadata, `changed_fields` rỗng, không có guest/booking content. Playwright xác minh guest name và preview không vào local/session storage và mất sau reload. Source review confirmed the local API has no request-body logging path; the optional error hook is not wired by the runtime entry point. Production log-retention/configuration review remains with SPEC-13. |
| T09-08 | PASS — unconfigured property | PostgreSQL/API integration và Playwright dùng property synthetic không có approved room/service/template/policy; không có giá trị mặc định, generation bị chặn. T02-01 xác minh fresh migrated business tables rỗng. |

Full-regression evidence (2026-12-03): fresh disposable PostgreSQL 16, migration/app/cleanup roles separated, all database integration gates required, synthetic fixtures cleaned, isolated Playwright. Unit **125 passed / 592 assertions**; database/migrations **15 passed / 147 assertions**; integration **56 passed / 580 assertions**; built-server smoke **1 passed / 11 assertions**; Playwright **34 passed**, including parser-to-generation. Total **231 passed, 0 failed**. `bun run typecheck`, `bun run lint`, `bun run build`, `bun audit`, and `git diff --check` passed. See [current SPEC-09 execution evidence](../../docs/execution/SPEC-09-2026-12-03.md).

Remaining gates outside this automated scope: Reservation must validate whether the BRT-labelled line fits its real workflow; SPEC-08 overall remains PARTIAL until a complete synthetic shorthand example and delimiter are verified. This does not block software implementation, but it affects real staff booking intake and SPEC-13 operational/release acceptance. Booking code-to-confirmation-number mapping stays separate until owner instruction; production content must be entered/approved through the admin workflow. T10-05 real Windows/Outlook paste remains the SPEC-10 manual test and is not marked PASS; SPEC-12 T12-06 and SPEC-13 T13-09 remain deferred.

### Reviewer regression closeout — 2026-12-02

The independent review's eight Important findings were translated into RED tests and fixed. All three Minor findings are now closed: test failures no longer echo full generated responses, E2E fixture cleanup always attempts to re-enable triggers, and the manual-total input only appears when the approved template references or requires that field. The T09-04 browser test verifies it hides and clears that amount when switching to a template that does not use it.

| Regression | Verification | Result |
|---|---|---|
| Stale in-flight response after booking edits | Playwright | PASS |
| Service context must match a booked service; as-of and full-stay rates must resolve to the same revision | API, PostgreSQL integration, Playwright | PASS |
| Duplicate selected-service revision rows | Playwright | PASS |
| Approved policy on page 2 of 101 mixed Knowledge Base topics | Playwright | PASS |
| Required-but-undisplayed template fields and missing manual room rate | API, PostgreSQL integration | PASS |
| Plain text separates table cells and paragraphs | Unit | PASS |
| Fractional room/guest/child counts remain visible and block generation | Playwright | PASS |
| Manual-total input follows the approved template's field contract and clears on scope change | Playwright T09-04 | PASS |

Final `bun run test` from a pristine disposable PostgreSQL 16 database: unit 109/109 (497 assertions), database/migrations 15/15 (147 assertions), integration 55/55 (457 assertions), built-server smoke 1/1 (11 assertions), Playwright 24/24 including SPEC-09 9/9. `bun run typecheck`, `bun run lint`, `bun run build`, `bun audit`, and `git diff --check` passed. After suite cleanup, the 12 queried business/auth/audit tables contained zero rows and `brt_test` was the only remaining `brt_*` database; the disposable PostgreSQL container and its anonymous test volume were later removed.
## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.
