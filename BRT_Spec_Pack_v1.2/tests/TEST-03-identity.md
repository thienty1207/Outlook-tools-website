# TEST-03 — Đăng nhập, session và RBAC

**Linked spec:** [SPEC-03](../specs/SPEC-03-identity.md)  
**Status:** NOT RUN — đây là test plan cho AI coding agent, chưa phải test code hay kết quả test.  
**Dependencies:** 01, 02

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Better Auth là dependency repo, không phải Ubuntu service; không dùng Active Directory. PostgreSQL private, secrets do owner cấp. UFW/SSH không thay thế session/RBAC, không mở port để test.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Tạo fixtures giả lập, không dùng dữ liệu/mẫu/ngân hàng thật.
- UNIT: Bun Test, pure functions. INT: Bun Test + Hono request + PostgreSQL test database riêng; migrate/seed trước, isolate data giữa case. E2E: Playwright, browser context riêng, synthetic user. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: script hoặc biên bản thực tế, không fake pass.
- Test files executable đề xuất: `tests/unit/identity.test.ts`, `tests/integration/identity.test.ts`, `tests/e2e/identity.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T03-01 | INT | Anonymous GET /api/kb và POST /api/cfm/generate | 401, không lộ dữ liệu. |
| T03-02 | INT | User gọi approve, editor gọi approve/payment write | 403; DB không đổi. |
| T03-03 | INT | User A sửa signature/favorite B bằng ID | 403/404; không sửa. |
| T03-04 | INT | Đăng nhập rồi logout/disable hoặc đổi role | Session cũ mất hiệu lực hoặc quyền được kiểm tra lại ngay. |
| T03-05 | SEC | Cross-origin mutation kèm cookie; login sai vượt ngưỡng | 403 CSRF; 429 sau ngưỡng, không leak account tồn tại. |
| T03-06 | E2E | User mở route admin trực tiếp | Không hiện dữ liệu; điều hướng phù hợp, backend vẫn chặn. |
| T03-07 | SEC | Inspect cookies và repo | Secure/HttpOnly/SameSite đúng production; không hardcode secret. |

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.
