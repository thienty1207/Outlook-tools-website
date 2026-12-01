# TEST-06 — Template Engine, bốn mẫu CFM, payment và chữ ký

**Linked spec:** [SPEC-06](../specs/SPEC-06-templates.md)
**Status:** Automated T06-01–T06-06 PASS; T06-07 BLOCKED pending sanitized-preview review and Reservation approval.
**Dependencies:** 02, 03, 04, 05
**Test fixtures:** Synthetic business fixtures and test accounts are allowed only in isolated test environments. Database integration tests use real PostgreSQL; fixture rows are automatically cleaned. Never use real customer, personal, payment, or other sensitive data as test input. Test records must not enter production migrations/seeds, production UI, or release artifacts. Synthetic fixtures verify technical behavior; they do not certify owner approval of production business content.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle. Manifest/lockfile hiện tại không có Nunjucks; renderer được kiểm thử dùng placeholder grammar hữu hạn và server HTML allowlist sanitizer. Automated tests dùng synthetic fixtures trong PostgreSQL test database cô lập. Production chỉ dùng Word templates được Reservation duyệt. Không cần LibreOffice/office server hoặc dịch vụ tạo PDF cho v1.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Synthetic business fixtures và test accounts chỉ được tạo trong isolated test environment; database tests dùng PostgreSQL thật và tự cleanup; không dùng customer/PII/payment data thật hoặc để test rows vào production/release artifacts. Payload validation/security chỉ là test kỹ thuật, không phải business record và không được persist.
- UNIT: Bun Test cho logic thuần. INT: Bun Test + Hono request + PostgreSQL test database cô lập; test-only fixtures được phép và phải tự cleanup, tuyệt đối không chạy trên production/shared DB. E2E có thể dùng synthetic test accounts trong môi trường cô lập. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: ghi kết quả thực tế, không fake pass; synthetic fixtures không thay thế production/release approval.
- Test files executable: `tests/unit/templates.test.ts`, `tests/integration/templates.test.ts`, `tests/e2e/templates.spec.ts`. Database tests dùng PostgreSQL 16 thật trong disposable loopback container; test suites tự xóa database con, rows và browser fixtures. Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T06-01 | UNIT | Render bốn variants bằng synthetic booking/catalog/template fixtures | Đúng variant/locale, nhãn, unit và payment profile; chỉ chèn fixture values, không có khoản tiền được tính; fixtures chỉ tồn tại trong test. |
| T06-02 | UNIT | Non-business security payload trên input có dạng field tên; payload chỉ dùng để test, không tạo/persist guest record | Escaped/sanitized; không thực thi. |
| T06-03 | SEC | Editor gửi Nunjucks expression/include hoặc raw template source | Reject; không đọc file hoặc thực thi code. |
| T06-04 | INT | Dùng synthetic template fixture với field bắt buộc thiếu hoặc giá trị synthetic do staff nhập trong test | Khi thiếu required field, missingFields và ready=false; placeholder optional còn thiếu được báo rõ nhưng không chặn ready; không tự tạo giá/tổng/mã. Khi được nhập, chèn đúng giá trị đó sau validate/format; không tính hay suy diễn. |
| T06-05 | INT/SEC | User/editor/admin đọc và ghi payment profiles hoặc query draft profile | PASS — chỉ admin được phép; user/editor bị 403 và DB/audit không đổi khi bị từ chối; render chọn profile đã duyệt đúng property; mọi mutation yêu cầu reason; audit không lưu payment values. |
| T06-06 | INT/E2E/SEC | Synthetic test users có signatures riêng; thử truy cập chéo, kể cả admin | PASS — session principal quyết định owner; user/admin không thể đọc hoặc sửa signature account khác; cross-account trả 403; Playwright kiểm tra UI save/load. Fixtures tự cleanup. |
| T06-07 | MANUAL | Reservation đối chiếu bốn mẫu Word với preview | **BLOCKED** — four source DOCX files are present; one contains a populated guest booking record. No blank source copies are required. Four redacted previews were generated through BRT `renderTemplate` in `/tmp/brt-cfm-safe-preview-2026-12-01/`; booking/payment fields are placeholders, embedded source images and payment blocks are excluded, and the 4/4 HTML privacy scans found zero contact, account, company or bank-identifying patterns. No real guest/payment values enter fixtures, evidence, production UI, or builds. Reservation review and approval of all four previews in an authorized environment is still required. |

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.

### Execution evidence (2026-12-01)

| Scope | Command / evidence | Result |
|---|---|---|
| T06-01–T06-05 unit | `bun test tests/unit/templates.test.ts` within `bun run test:unit` | PASS — 9 tests, 44 assertions; covers optional placeholders and strict payment JSON fields. |
| PostgreSQL migrations | `bun run test:database` | PASS — 13 tests, 129 assertions. SPEC-06 migration preserves legacy null-variant rows and exact variant uniqueness. |
| T06-01–T06-06 API/DB | `bun run test:integration` | PASS — 43 tests, 325 assertions across the integration suite; six SPEC-06 PostgreSQL/API tests/80 assertions include empty DB, sanitized transient render, full stay-window rate conflict, payment RBAC/reason auditing, all four CFM selections, and signature ownership. |
| T06-01–T06-06 browser | `bunx --bun playwright test` via `bun run test` | PASS — 11 Playwright tests passed, including the Templates workflow; built-server smoke also passed 1 test/11 assertions. |
| Full regression | `BRT_REQUIRE_IDENTITY_TEST_DB=1 .superpowers/sdd/2026-12-01-spec-04-knowledge-base/run-test.sh bun run test` | PASS on a newly-created disposable PostgreSQL 16 loopback container: 66 unit + 13 migration + 43 integration + 1 built-server smoke + 11 Playwright tests; 0 failures. |
| Static/build/security hygiene | `bun run typecheck`, `bun run lint`, `bun audit` | PASS — Svelte check 0 errors/0 warnings; audit checked 296 packages with no vulnerabilities. |
| T06-07 safe preview preparation | `python3 /tmp/brt_sanitize_word_previews.py`; `bun /tmp/render_brt_cfm_previews.ts`; privacy scan of four generated HTML previews | PASS — Resort EN/VI and Villa EN/VI were passed through the BRT domain `renderTemplate` with explicit placeholder fields. Four HTML previews were written only to `/tmp/brt-cfm-safe-preview-2026-12-01/`; source DOCX files were not modified, no database was used, and the privacy scan returned zero matches for email, phone, long numeric strings, bank identifiers, payment-account labels, and company cues. **T06-07 remains BLOCKED** until Reservation reviews and approves the previews. |

### SPEC-03 authorization integration gate

T03 independently tests role checks and `requireOwner`, including explicit denial of admin bypass for private user-owned data. Those tests did not replace endpoint checks: SPEC-06 runs payment-profile and signature ownership tests against its real PostgreSQL-backed routes (T06-05/T06-06 above); SPEC-07 closes the favorites ownership gate in TEST-07 T07-06.
