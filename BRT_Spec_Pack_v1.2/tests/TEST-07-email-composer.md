# TEST-07 — Smart Email Composer

**Linked spec:** [SPEC-07](../specs/SPEC-07-email-composer.md)  
**Status:** NOT RUN — đây là test plan cho AI coding agent, chưa phải test code hay kết quả test.  
**Dependencies:** 03, 04, 05, 06
**No-mock data:** Bắt buộc theo [quy tắc dữ liệu toàn dự án](../README.md#no-mock-business-data). Không tạo business fixtures, seed records, demo payloads hoặc synthetic users; business-data tests chỉ dùng nguồn thật được owner duyệt, đặt ngoài Git và chạy trong môi trường cô lập; thiếu nguồn thì `BLOCKED`/`NOT RUN`.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Svelte/Hono/Fuse.js là dependencies repo, Bun host chỉ là runtime. Không cần AI API hoặc Redis/cache service; test business flow chỉ với topic và nội dung thật đã được owner duyệt.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Không tạo fixture business data hoặc test user giả; bảo vệ nguồn dữ liệu được owner duyệt khỏi log và artefact. Playwright trace/screenshot/video và automatic page snapshot phải tắt; không dùng screenshot/page-snapshot matchers; assertion/error/report không được chứa giá trị business thật. Payload validation/security chỉ là test kỹ thuật, không phải business record và không được persist.
- UNIT: Bun Test cho logic thuần. INT: Bun Test + Hono request + PostgreSQL test database cô lập; chỉ migrate schema, không seed business rows. Mọi case cần business data phải dùng nguyên trạng nguồn thật được owner duyệt ngoài Git; thiếu nguồn thì `BLOCKED`/`NOT RUN`, không thay bằng dữ liệu tự tạo. E2E dùng tài khoản đã được owner duyệt, không tạo synthetic user. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: ghi kết quả thực tế, không fake pass.
- Test files executable đề xuất: `tests/unit/email-composer.test.ts`, `tests/integration/email-composer.test.ts`, `tests/e2e/email-composer.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T07-01 | E2E | Chọn các topic thật từ Knowledge Base được duyệt bằng keyboard rồi generate | Topic đúng thứ tự, greeting/closing/signature, preview editable; thiếu source thì BLOCKED. |
| T07-02 | UNIT | Chọn topic và alias cùng trỏ tới một canonical topic trong nguồn được duyệt | Render một lần; thiếu source thì BLOCKED. |
| T07-03 | INT | Thiếu tuổi cho child policy; policy xung đột | 422 với field/topic cụ thể; ready=false; không copy. |
| T07-04 | INT | Đổi locale sang VI nhưng topic không có VI | Block, không tự dịch hoặc fallback EN. |
| T07-05 | INT | Topic có giá đã hết hạn hoặc client sửa giá approved | Reject giá hết hạn/override; giá được duyệt hoặc do nhân viên nhập rõ chỉ được chèn sau chuẩn hóa định dạng, giữ nguyên giá trị số; không tính thêm giá/tổng. |
| T07-06 | E2E | Sửa draft, lưu favorite rồi reload | Favorite chỉ còn topic selection; draft không được persist. |
| T07-07 | INT | Favorite lưu topic rồi topic retired | Khi dùng lại báo lỗi và yêu cầu chọn mới. |
| T07-08 | E2E/INT | Tài khoản thật được owner duyệt đăng nhập vào môi trường cô lập có các business tables rỗng và property/locale chưa cấu hình topic, policy hoặc template; thử generate và gọi API trực tiếp | UI báo empty/unconfigured, không có nội dung/topic gợi ý giả, Generate/Copy unavailable; API trả blocking response, `ready=false`, không draft/fallback. Diagnostic output không chứa input hay business values. |

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.
