# TEST-04 — Knowledge Base, chính sách và workflow duyệt

**Linked spec:** [SPEC-04](../specs/SPEC-04-knowledge-base.md)  
**Status:** NOT RUN — đây là test plan cho AI coding agent, chưa phải test code hay kết quả test.  
**Dependencies:** 02, 03
**Test fixtures:** Synthetic business fixtures and test accounts are allowed only in isolated test environments. Database integration tests use real PostgreSQL; fixture rows are automatically cleaned. Never use real customer, personal, payment, or other sensitive data as test input. Test records must not enter production migrations/seeds, production UI, or release artifacts. Synthetic fixtures verify technical behavior; they do not certify owner approval of production business content.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Knowledge Base production chạy trên Bun/Hono/PostgreSQL đã chọn và không seed; automated tests dùng synthetic fixture trong PostgreSQL test database cô lập. Không cài search service/Redis.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Synthetic business fixtures và test accounts chỉ được tạo trong isolated test environment; database tests dùng PostgreSQL thật và tự cleanup; không dùng customer/PII/payment data thật hoặc để test rows vào production/release artifacts. Payload validation/security chỉ là test kỹ thuật, không phải business record và không được persist.
- UNIT: Bun Test cho logic thuần. INT: Bun Test + Hono request + PostgreSQL test database cô lập; test-only fixtures được phép và phải tự cleanup, tuyệt đối không chạy trên production/shared DB. E2E có thể dùng synthetic test accounts trong môi trường cô lập. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: ghi kết quả thực tế, không fake pass; synthetic fixtures không thay thế production/release approval.
- Test files executable đề xuất: `tests/unit/knowledge-base.test.ts`, `tests/integration/knowledge-base.test.ts`, `tests/e2e/knowledge-base.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T04-01 | UNIT | Tìm synthetic alias/code fixtures trong test process | Đúng gợi ý canonical; exact code đứng trước fuzzy; không tạo production records. |
| T04-02 | INT | Approved VI, draft EN, expired VI và property khác | Chỉ approved còn hạn đúng property/locale được trả. |
| T04-03 | INT | Edit approved revision | Không sửa trực tiếp; tạo draft mới; current giữ nguyên. |
| T04-04 | INT | Approve range overlap hoặc condition invalid | 422/409; không publish. |
| T04-05 | UNIT | Child policy cần tuổi nhưng tuổi chưa nhập | MISSING_CONTEXT; không tự suy luận. |
| T04-06 | E2E/SEC | Editor tạo/sửa draft; user/editor cố approve/retire; admin approve; user search | Chỉ editor/admin quản lý draft; chỉ admin approve/retire; user không đọc draft; denied writes không đổi DB/audit; sau approve user thấy đúng revision. **SPEC-03 middleware đã test độc lập; endpoint integration DEFERRED tới SPEC-04, chưa PASS.** |

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.

### SPEC-03 authorization integration gate

`requireAuth`/`requireRole` role matrix được test độc lập trong TEST-03. Khi SPEC-04 tạo endpoint thật, chạy T04-06 end-to-end trên isolated PostgreSQL và xác nhận denied actions không ghi revision/audit rows. Trước khi chạy endpoint thật, gate vẫn `DEFERRED`, không đánh dấu PASS.
