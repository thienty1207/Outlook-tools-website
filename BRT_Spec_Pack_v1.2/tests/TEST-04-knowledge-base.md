# TEST-04 — Knowledge Base, chính sách và workflow duyệt

**Linked spec:** [SPEC-04](../specs/SPEC-04-knowledge-base.md)  
**Status:** NOT RUN — đây là test plan cho AI coding agent, chưa phải test code hay kết quả test.  
**Dependencies:** 02, 03

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Knowledge Base chạy trên Bun/Hono/PostgreSQL đã chọn; chưa có catalog thật được bootstrap. Chỉ seed synthetic fixtures qua migration/seed, không cài search service/Redis.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Tạo fixtures giả lập, không dùng dữ liệu/mẫu/ngân hàng thật.
- UNIT: Bun Test, pure functions. INT: Bun Test + Hono request + PostgreSQL test database riêng; migrate/seed trước, isolate data giữa case. E2E: Playwright, browser context riêng, synthetic user. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: script hoặc biên bản thực tế, không fake pass.
- Test files executable đề xuất: `tests/unit/knowledge-base.test.ts`, `tests/integration/knowledge-base.test.ts`, `tests/e2e/knowledge-base.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T04-01 | UNIT | Tìm “GIƯỜNG PHỤ”, “giuong phu”, “EXB” trên fixture | Đúng gợi ý canonical; exact code đứng trước fuzzy. |
| T04-02 | INT | Approved VI, draft EN, expired VI và property khác | Chỉ approved còn hạn đúng property/locale được trả. |
| T04-03 | INT | Edit approved revision | Không sửa trực tiếp; tạo draft mới; current giữ nguyên. |
| T04-04 | INT | Approve range overlap hoặc condition invalid | 422/409; không publish. |
| T04-05 | UNIT | Child policy cần tuổi nhưng tuổi chưa nhập | MISSING_CONTEXT; không tự suy luận. |
| T04-06 | E2E | Editor tạo draft, admin approve, user search | Trước approve không có, sau approve hiện đúng revision. |

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.
