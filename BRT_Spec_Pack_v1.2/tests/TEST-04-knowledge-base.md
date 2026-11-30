# TEST-04 — Knowledge Base, chính sách và workflow duyệt

**Linked spec:** [SPEC-04](../specs/SPEC-04-knowledge-base.md)  
**Status:** NOT RUN — đây là test plan cho AI coding agent, chưa phải test code hay kết quả test.  
**Dependencies:** 02, 03
**No-mock data:** Bắt buộc theo [quy tắc dữ liệu toàn dự án](../README.md#no-mock-business-data). Không tạo business fixtures, seed records, demo payloads hoặc synthetic users; business-data tests chỉ dùng nguồn thật được owner duyệt, đặt ngoài Git và chạy trong môi trường cô lập; thiếu nguồn thì `BLOCKED`/`NOT RUN`.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Knowledge Base chạy trên Bun/Hono/PostgreSQL đã chọn; chưa có catalog thật được duyệt. Không seed dữ liệu, không cài search service/Redis.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Không tạo fixture business data hoặc test user giả; bảo vệ nguồn dữ liệu được owner duyệt khỏi log và artefact. Payload validation/security chỉ là test kỹ thuật, không phải business record và không được persist.
- UNIT: Bun Test cho logic thuần. INT: Bun Test + Hono request + PostgreSQL test database cô lập; chỉ migrate schema, không seed business rows. Mọi case cần business data phải dùng nguyên trạng nguồn thật được owner duyệt ngoài Git; thiếu nguồn thì `BLOCKED`/`NOT RUN`, không thay bằng dữ liệu tự tạo. E2E dùng tài khoản đã được owner duyệt, không tạo synthetic user. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: ghi kết quả thực tế, không fake pass.
- Test files executable đề xuất: `tests/unit/knowledge-base.test.ts`, `tests/integration/knowledge-base.test.ts`, `tests/e2e/knowledge-base.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T04-01 | UNIT | Tìm alias/code trong nguồn thật được owner duyệt | Đúng gợi ý canonical; exact code đứng trước fuzzy. Nếu không có source data thì BLOCKED. |
| T04-02 | INT | Approved VI, draft EN, expired VI và property khác | Chỉ approved còn hạn đúng property/locale được trả. |
| T04-03 | INT | Edit approved revision | Không sửa trực tiếp; tạo draft mới; current giữ nguyên. |
| T04-04 | INT | Approve range overlap hoặc condition invalid | 422/409; không publish. |
| T04-05 | UNIT | Child policy cần tuổi nhưng tuổi chưa nhập | MISSING_CONTEXT; không tự suy luận. |
| T04-06 | E2E | Editor tạo draft, admin approve, user search | Trước approve không có, sau approve hiện đúng revision. |

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.
