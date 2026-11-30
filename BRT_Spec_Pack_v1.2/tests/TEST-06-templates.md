# TEST-06 — Template Engine, bốn mẫu CFM, payment và chữ ký

**Linked spec:** [SPEC-06](../specs/SPEC-06-templates.md)  
**Status:** NOT RUN — đây là test plan cho AI coding agent, chưa phải test code hay kết quả test.  
**Dependencies:** 02, 03, 04, 05
**No-mock data:** Bắt buộc theo [quy tắc dữ liệu toàn dự án](../README.md#no-mock-business-data). Không tạo business fixtures, seed records, demo payloads hoặc synthetic users; business-data tests chỉ dùng nguồn thật được owner duyệt, đặt ngoài Git và chạy trong môi trường cô lập; thiếu nguồn thì `BLOCKED`/`NOT RUN`.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Nunjucks là dependency repo; chỉ dùng Word template thật do Reservation duyệt. Không cần LibreOffice/office server hoặc dịch vụ tạo PDF cho v1.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Không tạo fixture business data hoặc test user giả; bảo vệ nguồn dữ liệu được owner duyệt khỏi log và artefact. Payload validation/security chỉ là test kỹ thuật, không phải business record và không được persist.
- UNIT: Bun Test cho logic thuần. INT: Bun Test + Hono request + PostgreSQL test database cô lập; chỉ migrate schema, không seed business rows. Mọi case cần business data phải dùng nguyên trạng nguồn thật được owner duyệt ngoài Git; thiếu nguồn thì `BLOCKED`/`NOT RUN`, không thay bằng dữ liệu tự tạo. E2E dùng tài khoản đã được owner duyệt, không tạo synthetic user. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: ghi kết quả thực tế, không fake pass.
- Test files executable đề xuất: `tests/unit/templates.test.ts`, `tests/integration/templates.test.ts`, `tests/e2e/templates.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T06-01 | UNIT | Render bốn variants với booking/catalog/template thật đã được owner duyệt | Đúng variant/locale, nhãn, unit và payment profile; chỉ chèn các giá trị nguồn, không có khoản tiền được tính; thiếu nguồn thì BLOCKED. |
| T06-02 | UNIT | Non-business security payload trên input có dạng field tên; payload chỉ dùng để test, không tạo/persist guest record | Escaped/sanitized; không thực thi. |
| T06-03 | SEC | Editor gửi Nunjucks expression/include hoặc raw template source | Reject; không đọc file hoặc thực thi code. |
| T06-04 | INT | Dùng template thật đã duyệt với field bắt buộc thiếu hoặc có giá trị do staff nhập từ booking nguồn | Khi thiếu, missingFields và ready=false, không tự tạo giá/tổng/mã. Khi được nhập, chèn đúng giá trị đó sau validate/format; không tính hay suy diễn. |
| T06-05 | INT | User sửa payment profile hoặc query draft profile | 403/404; chỉ approved đúng property trả qua render. |
| T06-06 | E2E | Hai user thật đã được owner duyệt có signature khác nhau trong nguồn chính thức | Render đúng người; không lấy chữ ký user khác; thiếu nguồn/account thì BLOCKED. |
| T06-07 | MANUAL | Reservation đối chiếu bốn mẫu Word chính thức với preview | Duyệt từng field, bố cục, wording, payment; thiếu mẫu hoặc approval thì BLOCKED, không demo bằng nội dung thay thế. |

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.
