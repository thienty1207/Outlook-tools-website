# TEST-06 — Template Engine, bốn mẫu CFM, payment và chữ ký

**Linked spec:** [SPEC-06](../specs/SPEC-06-templates.md)  
**Status:** NOT RUN — đây là test plan cho AI coding agent, chưa phải test code hay kết quả test.  
**Dependencies:** 02, 03, 04, 05

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Nunjucks là dependency repo; không có Word templates thật từ bootstrap. Dùng fixtures synthetic; không cần LibreOffice/office server hoặc dịch vụ tạo PDF cho v1.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Tạo fixtures giả lập, không dùng dữ liệu/mẫu/ngân hàng thật.
- UNIT: Bun Test, pure functions. INT: Bun Test + Hono request + PostgreSQL test database riêng; migrate/seed trước, isolate data giữa case. E2E: Playwright, browser context riêng, synthetic user. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: script hoặc biên bản thực tế, không fake pass.
- Test files executable đề xuất: `tests/unit/templates.test.ts`, `tests/integration/templates.test.ts`, `tests/e2e/templates.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T06-01 | UNIT | Render 4 variants cùng fixture có room rate staff-supplied và service unit rate đã duyệt | Đúng variant/locale, nhãn, unit và payment profile; chỉ chèn các giá trị nguồn, không có khoản tiền được tính. |
| T06-02 | UNIT | guestName = <script>alert(1)</script>; text có HTML event handlers | Escaped/sanitized; không thực thi. |
| T06-03 | SEC | Editor gửi Nunjucks expression/include hoặc raw template source | Reject; không đọc file hoặc thực thi code. |
| T06-04 | INT | Template cần confirmationNo/totalAmountManual nhưng thiếu; sau đó nhập totalAmountManual rõ ràng | Khi thiếu, missingFields và ready=false, không tự tạo giá/tổng/mã. Khi được nhập, chèn đúng giá trị đó sau validate/format; không tính hay suy diễn. |
| T06-05 | INT | User sửa payment profile hoặc query draft profile | 403/404; chỉ approved đúng property trả qua render. |
| T06-06 | E2E | User A/B có signature khác nhau | Render đúng người; không lấy chữ ký user khác. |
| T06-07 | MANUAL | Reservation đối chiếu 4 mẫu Word chính thức với preview | Duyệt từng field, bố cục, wording, payment; nếu chưa có approval thì chỉ demo. |

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.
