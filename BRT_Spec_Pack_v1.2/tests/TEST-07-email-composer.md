# TEST-07 — Smart Email Composer

**Linked spec:** [SPEC-07](../specs/SPEC-07-email-composer.md)  
**Status:** NOT RUN — đây là test plan cho AI coding agent, chưa phải test code hay kết quả test.  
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
| T07-03 | INT | Thiếu tuổi cho child policy; policy xung đột | 422 với field/topic cụ thể; ready=false; không copy. |
| T07-04 | INT | Đổi locale sang VI nhưng topic không có VI | Block, không tự dịch hoặc fallback EN. |
| T07-05 | INT | Synthetic topic fixture có rate hết hạn hoặc client sửa approved rate | Reject giá hết hạn/override; giá được duyệt hoặc do nhân viên nhập rõ chỉ được chèn sau chuẩn hóa định dạng, giữ nguyên giá trị số; không tính thêm giá/tổng. |
| T07-06 | E2E/SEC | Sửa draft, lưu favorite, rồi user khác và admin thử xem/xóa favorite đó | Favorite chỉ còn topic selection; draft không được persist; chỉ chủ sở hữu quản lý được favorite, admin không bypass ownership; denied actions không đổi DB. **Integration gate DEFERRED tới SPEC-07.** |
| T07-07 | INT | Favorite lưu topic rồi topic retired | Khi dùng lại báo lỗi và yêu cầu chọn mới. |
| T07-08 | E2E/INT | Synthetic test account đăng nhập vào môi trường cô lập có business tables rỗng và property/locale chưa cấu hình topic, policy hoặc template; thử generate và gọi API trực tiếp | UI báo empty/unconfigured, không có nội dung/topic gợi ý production, Generate/Copy unavailable; API trả blocking response, `ready=false`, không draft/fallback. Diagnostic output generic; account tự cleanup. |

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.

### SPEC-03 authorization integration gate

T03 independently tests owner match/mismatch and explicit `allowAdmin: false`; chưa có favorites endpoint để test tích hợp. Chạy ownership/cross-account checks khi SPEC-07 implement API thật; gate hiện `DEFERRED`, không phải PASS.
