# TEST-07 — Smart Email Composer

**Linked spec:** [SPEC-07](../specs/SPEC-07-email-composer.md)  
**Status (02/12/2026):** Automated T07-01–T07-08 **PASS**; accepted for implemented SPEC-07 scope. Email generation also discards a late response after booking/context changes. Production-content approval, Outlook integration and deployment remain deferred to their owning specifications.
**Dependencies:** 03, 04, 05, 06
**Test fixtures:** Synthetic business fixtures and test accounts are allowed only in isolated test environments. Database integration tests use real PostgreSQL; fixture rows are automatically cleaned. Never use real customer, personal, payment, or other sensitive data as test input. Test records must not enter production migrations/seeds, production UI, or release artifacts. Synthetic fixtures verify technical behavior; they do not certify owner approval of production business content.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Svelte/Hono/Fuse.js là dependencies repo, Bun host chỉ là runtime. Không cần AI API hoặc Redis/cache service; tests có thể dùng synthetic topic/content fixtures trong môi trường cô lập.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Synthetic business fixtures và test accounts chỉ được tạo trong isolated test environment; database tests dùng PostgreSQL thật và tự cleanup; không dùng customer/PII/payment data thật hoặc để test rows vào production/release artifacts. Playwright trace/screenshot/video và automatic page snapshot phải tắt; không dùng screenshot/page-snapshot matchers; assertion/error/report không được chứa giá trị business thật. Payload validation/security chỉ là test kỹ thuật, không phải business record và không được persist.
- UNIT: Bun Test cho logic thuần. INT: Bun Test + Hono request + PostgreSQL test database cô lập; test-only fixtures được phép và phải tự cleanup, tuyệt đối không chạy trên production/shared DB. E2E có thể dùng synthetic test accounts trong môi trường cô lập. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: ghi kết quả thực tế, không fake pass; synthetic fixtures không thay thế production/release approval.
- Test files executable đề xuất: `tests/unit/email-composer.test.ts`, `tests/integration/email-composer.test.ts`, `tests/e2e/email-composer.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T07-01 | E2E | Chọn synthetic Knowledge Base topic fixtures bằng keyboard rồi generate | Topic đúng thứ tự, greeting/closing/signature, preview editable; fixtures chỉ có trong isolated test. |
| T07-02 | UNIT | Chọn synthetic topic và alias cùng trỏ tới một canonical topic | Render một lần; không cần owner-approved production rows để kiểm tra thuật toán. |
| T07-03 | INT/E2E | Thiếu tuổi cho child policy; policy xung đột; đổi booking/context trong khi Generate đang chờ response | 422 với field/topic cụ thể; ready=false; không copy; response của input cũ không khôi phục preview/copy controls. |
| T07-04 | INT | Đổi locale sang VI nhưng topic không có VI | Block, không tự dịch hoặc fallback EN. |
| T07-05 | INT | Synthetic topic fixture có rate hết hạn hoặc client sửa approved rate | Reject giá hết hạn/override; giá được duyệt hoặc do nhân viên nhập rõ chỉ được chèn sau chuẩn hóa định dạng, giữ nguyên giá trị số; không tính thêm giá/tổng. |
| T07-06 | E2E/SEC | Sửa draft, lưu favorite, rồi user khác và admin thử xem/xóa favorite đó | Favorite chỉ còn topic selection; draft không được persist; chỉ chủ sở hữu quản lý được favorite, admin không bypass ownership; denied actions không đổi DB. Endpoint integration is exercised in the PostgreSQL/API suite and listed in the acceptance results below. |
| T07-07 | INT | Favorite lưu topic rồi topic retired | Khi dùng lại báo lỗi và yêu cầu chọn mới. |
| T07-08 | E2E/INT | Synthetic test account đăng nhập vào môi trường cô lập có business tables rỗng và property/locale chưa cấu hình topic, policy hoặc template; thử generate và gọi API trực tiếp | UI báo empty/unconfigured, không có nội dung/topic gợi ý production, Generate/Copy unavailable; API trả blocking response, `ready=false`, không draft/fallback. Diagnostic output generic; account tự cleanup. |

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.

## Kết quả thực thi — 01/12/2026

Môi trường: Bun 1.4.5, PostgreSQL 16 disposable Docker container chỉ bind loopback, database kiểm thử `_test`, migration/app roles riêng, database con do từng suite tạo và tự drop. Required gates were enabled: `BRT_REQUIRE_IDENTITY_TEST_DB=1`, `BRT_REQUIRE_CATALOG_TEST_DB=1`, `BRT_REQUIRE_SPEC06_MIGRATION_TEST_DB=1`, `BRT_REQUIRE_SPEC07_MIGRATION_TEST_DB=1`, `BRT_REQUIRE_EMAIL_FAVORITES_TEST_DB=1`, and `BRT_REQUIRE_EMAIL_COMPOSER_TEST_DB=1`. Không truy cập production; fixtures là synthetic và teardown/container cleanup đã chạy.

| ID | Status | Evidence |
|---|---|---|
| T07-01 | PASS | Playwright xác minh property/locale selection, loading state, alias search, click/keyboard topic selection, editable in-memory preview và navigation cho user/editor/admin. |
| T07-02 | PASS | Unit/domain tests xác minh canonical alias dedupe giữ thứ tự; Playwright chọn alias và canonical topic mà không tạo duplicate. |
| T07-03 | PASS | PostgreSQL/API tests xác minh thiếu child age và policy conflict trả 422, `ready=false`, với issue gắn đúng topic/field. Playwright giữ response Generate thật lại, đổi tên khách rồi xác minh response cũ không khôi phục preview hoặc nút copy. |
| T07-04 | PASS | PostgreSQL/API test chọn VI khi chỉ có approved EN source trả blocking response; không dịch hoặc fallback. |
| T07-05 | PASS | API tests xác minh giá chỉ lấy từ Catalog revision đang hiệu lực; hết hạn/client override bị chặn; staff-entered price chỉ được chèn theo policy đã bật rõ ràng. Không có phép tính giá/tổng. |
| T07-06 | PASS | API kiểm tra user/editor/admin cross-account delete bị 403 và DB không đổi; owner có thể xóa. Playwright xác minh favorite chỉ lưu selection metadata, draft không nằm trong browser storage. Đã đóng integration gate được defer từ TEST-03. |
| T07-07 | PASS | PostgreSQL/API và Playwright xác minh favorite giữ topic IDs nhưng lần dùng lại resolve revision hiện tại; retired topic không tạo draft và nút Use favorite bị disable. |
| T07-08 | PASS | PostgreSQL/API và Playwright dùng property chưa cấu hình để xác minh empty/unconfigured state, không có fallback content, `ready=false`, Generate unavailable; loading/error state hiển thị và lỗi có thể retry. |

### Lệnh và kết quả

- Full regression trên PostgreSQL 16 mới, disposable và loopback-only: `bun run test` với sáu `BRT_REQUIRE_*` gates ở trên — unit **78 passed / 392 assertions**; database migrations **15 passed / 146 assertions**; API/integration **48 passed / 386 assertions**; built-server smoke **1 passed / 11 assertions**; Playwright **15 passed**; tổng **157 automated tests, 0 failures**. Build web/API trong suite đều thành công.
- Fixtures và test accounts chỉ được tạo trong database `_test` cô lập; integration/E2E kiểm tra cleanup; runner drop child databases và shell trap xóa container sau run.
- `bun run typecheck`, `bun run lint`, `bun run build`, `bun audit`, `git diff --check`: ghi kết quả cuối trong [SPEC-07 execution evidence](../../docs/execution/SPEC-07-2026-12-01.md).
- Codex Security diff scan kết thúc với 0 finding trong snapshot 83 changed-file inventory; phạm vi, snapshot digest và giới hạn được ghi trong execution evidence. Static scan không phải kiểm thử production deployment.

### Gates còn lại

- SPEC-06 T06-07: **BLOCKED** pending runtime comparison and Reservation approval for the current user-selected `Final Confirmation Templates.docx` (four Resort/Villa × VI/EN forms). The earlier sanitized preview pack is historical and does not pass the current source comparison. The source remains local/private; no production template rows are seeded or imported.
- Automated Outlook clipboard behavior is covered by SPEC-10/TEST-10. Real paste compatibility on the target Windows/Outlook client remains **NOT RUN** under T10-05; CFM audit/rendering (SPEC-09), import/export (SPEC-11), and production ingress/operations (SPEC-13) remain deferred to their owning specs.
- Không có production business content hoặc production deployment để nghiệm thu trong TEST-07. Synthetic fixtures chỉ xác minh hành vi kỹ thuật.
