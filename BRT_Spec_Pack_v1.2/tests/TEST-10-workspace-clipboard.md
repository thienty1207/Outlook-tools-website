# TEST-10 — Giao diện nghiệp vụ và clipboard Outlook

**Linked spec:** [SPEC-10](../specs/SPEC-10-workspace-clipboard.md)  
**Status:** NOT RUN — đây là test plan cho AI coding agent, chưa phải test code hay kết quả test.  
**Dependencies:** 06, 07, 09
**Test fixtures:** Synthetic business fixtures and test accounts are allowed only in isolated test environments. Database integration tests use real PostgreSQL; fixture rows are automatically cleaned. Never use real customer, personal, payment, or other sensitive data as test input. Test records must not enter production migrations/seeds, production UI, or release artifacts. Synthetic fixtures verify technical behavior; they do not certify owner approval of production business content.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Ubuntu GNOME và browser local chỉ hỗ trợ dev/E2E; Outlook rich clipboard phải test trên Windows/Outlook mục tiêu. Playwright package/browser chưa được bootstrap; cài phần thiếu sau khi kiểm tra. Secure context localhost/HTTPS.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Synthetic business fixtures và test accounts chỉ được tạo trong isolated test environment; database tests dùng PostgreSQL thật và tự cleanup; không dùng customer/PII/payment data thật hoặc để test rows vào production/release artifacts. Payload validation/security chỉ là test kỹ thuật, không phải business record và không được persist.
- UNIT: Bun Test cho logic thuần. INT: Bun Test + Hono request + PostgreSQL test database cô lập; test-only fixtures được phép và phải tự cleanup, tuyệt đối không chạy trên production/shared DB. E2E có thể dùng synthetic test accounts trong môi trường cô lập. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: ghi kết quả thực tế, không fake pass; synthetic fixtures không thay thế production/release approval.
- Test files executable đề xuất: `tests/unit/workspace-clipboard.test.ts`, `tests/integration/workspace-clipboard.test.ts`, `tests/e2e/workspace-clipboard.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T10-01 | E2E | Dùng Clipboard API thật của browser với synthetic generated test content | Cả hai MIME chứa đúng nội dung mới nhất; success chỉ sau resolve; fixture chỉ tồn tại trong isolated test. Không mock Clipboard API. |
| T10-02 | E2E | Clipboard write reject hoặc không hỗ trợ ClipboardItem | Fallback plain, thông báo đúng; nếu cả hai fail hiển thị manual. |
| T10-03 | E2E | Generate có missingFields hoặc sửa booking sau generate | Copy disabled; không copy stale. |
| T10-04 | E2E | Desktop 1366x768, mobile 390px, tab navigation | Không overflow ngang ngoài vùng table cho phép; focus/labels hoạt động. |
| T10-05 | MANUAL | Paste CFM table + tiếng Việt + signature vào Outlook Windows được dùng | Bảng và chữ đúng; ghi rõ client/version, paste mode và khác biệt. |
| T10-06 | SEC | Preview/edit có script/handler/remote image | Không chạy JS/gọi remote resource; clipboard HTML sanitize. |

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.
