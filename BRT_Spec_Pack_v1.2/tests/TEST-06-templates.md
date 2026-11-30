# TEST-06 — Template Engine, bốn mẫu CFM, payment và chữ ký

**Linked spec:** [SPEC-06](../specs/SPEC-06-templates.md)  
**Status:** NOT RUN — đây là test plan cho AI coding agent, chưa phải test code hay kết quả test.  
**Dependencies:** 02, 03, 04, 05
**Test fixtures:** Synthetic business fixtures and test accounts are allowed only in isolated test environments. Database integration tests use real PostgreSQL; fixture rows are automatically cleaned. Never use real customer, personal, payment, or other sensitive data as test input. Test records must not enter production migrations/seeds, production UI, or release artifacts. Synthetic fixtures verify technical behavior; they do not certify owner approval of production business content.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Nunjucks là dependency repo; production chỉ dùng Word templates được Reservation duyệt, còn automated tests dùng synthetic template fixtures trong môi trường cô lập. Không cần LibreOffice/office server hoặc dịch vụ tạo PDF cho v1.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Synthetic business fixtures và test accounts chỉ được tạo trong isolated test environment; database tests dùng PostgreSQL thật và tự cleanup; không dùng customer/PII/payment data thật hoặc để test rows vào production/release artifacts. Payload validation/security chỉ là test kỹ thuật, không phải business record và không được persist.
- UNIT: Bun Test cho logic thuần. INT: Bun Test + Hono request + PostgreSQL test database cô lập; test-only fixtures được phép và phải tự cleanup, tuyệt đối không chạy trên production/shared DB. E2E có thể dùng synthetic test accounts trong môi trường cô lập. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: ghi kết quả thực tế, không fake pass; synthetic fixtures không thay thế production/release approval.
- Test files executable đề xuất: `tests/unit/templates.test.ts`, `tests/integration/templates.test.ts`, `tests/e2e/templates.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T06-01 | UNIT | Render bốn variants bằng synthetic booking/catalog/template fixtures | Đúng variant/locale, nhãn, unit và payment profile; chỉ chèn fixture values, không có khoản tiền được tính; fixtures chỉ tồn tại trong test. |
| T06-02 | UNIT | Non-business security payload trên input có dạng field tên; payload chỉ dùng để test, không tạo/persist guest record | Escaped/sanitized; không thực thi. |
| T06-03 | SEC | Editor gửi Nunjucks expression/include hoặc raw template source | Reject; không đọc file hoặc thực thi code. |
| T06-04 | INT | Dùng synthetic template fixture với field bắt buộc thiếu hoặc giá trị synthetic do staff nhập trong test | Khi thiếu, missingFields và ready=false, không tự tạo giá/tổng/mã. Khi được nhập, chèn đúng giá trị đó sau validate/format; không tính hay suy diễn. |
| T06-05 | INT/SEC | User/editor/admin đọc và ghi payment profiles hoặc query draft profile | Chỉ admin được phép; user/editor bị 403/404, DB không đổi; chỉ approved đúng property trả qua render. **Integration gate DEFERRED tới SPEC-06.** |
| T06-06 | E2E/SEC | Hai synthetic test users có signatures khác nhau trong isolated test environment; thử truy cập chéo, kể cả admin | Mỗi user chỉ đọc/sửa signature của mình; `allowAdmin: false` cho ownership check trừ khi policy được duyệt khác; cross-account trả 403/404 và DB không đổi. Fixtures tự cleanup. **Integration gate DEFERRED tới SPEC-06.** |
| T06-07 | MANUAL | Reservation đối chiếu bốn mẫu Word chính thức với preview | Duyệt từng field, bố cục, wording, payment; thiếu mẫu hoặc approval thì BLOCKED, không demo bằng nội dung thay thế. |

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.

### SPEC-03 authorization integration gate

T03 independently tests role checks and `requireOwner`, including explicit denial of admin bypass for private user-owned data. These tests do not replace T06-05/T06-06 against real payment-profile/signature endpoints. Run those only when SPEC-06 implements the endpoints; until then they remain `DEFERRED`, not PASS.
