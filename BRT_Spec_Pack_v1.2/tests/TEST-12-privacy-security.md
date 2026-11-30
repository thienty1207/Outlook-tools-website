# TEST-12 — An toàn dữ liệu và production hardening

**Linked spec:** [SPEC-12](../specs/SPEC-12-privacy-security.md)  
**Status:** NOT RUN — đây là test plan cho AI coding agent, chưa phải test code hay kết quả test.  
**Dependencies:** 01, 02, 03, 07, 09, 10, 11

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. UFW mặc định không thêm allow rule, Docker published ports có thể bypass; SSH không public, cloudflared chưa cấu hình. Shared Caddy/Tunnel route explicit hostname; deny cross-app DB access, không expose admin/DB, không tự sửa host firewall hay cấp Docker group. Kiểm tra secret/PII và demo-only.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Tạo fixtures giả lập, không dùng dữ liệu/mẫu/ngân hàng thật.
- UNIT: Bun Test, pure functions. INT: Bun Test + Hono request + PostgreSQL test database riêng; migrate/seed trước, isolate data giữa case. E2E: Playwright, browser context riêng, synthetic user. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: script hoặc biên bản thực tế, không fake pass.
- Test files executable đề xuất: `tests/unit/privacy-security.test.ts`, `tests/integration/privacy-security.test.ts`, `tests/e2e/privacy-security.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T12-01 | SEC | Inject XSS/SQLi/template payload qua booking/name/search | Không execute, không query ngoài scope, trả safe error. |
| T12-02 | SEC | Capture logs + DB + browser storage + URL sau synthetic CFM | Không có marker guest/input/preview; no-store header. |
| T12-03 | SEC | Unauthorized request, CSRF, rate-limit burst | 401/403/429 đúng; không lộ metadata nội bộ. |
| T12-04 | SEC | Inspect production response headers and origin access | CSP/frame/no-store đúng; origin/DB không public. |
| T12-05 | SEC | Scan git history/build/env sample for secrets | Không credentials thật; error không leak connection string. |
| T12-06 | MANUAL | Review Cloudflare/proxy, company approval, backup and clipboard policy | Nếu thiếu phê duyệt thì chỉ synthetic demo, production blocked. |

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.
