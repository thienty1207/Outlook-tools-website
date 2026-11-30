# TEST-11 — Settings, import/export nghiệp vụ và audit

**Linked spec:** [SPEC-11](../specs/SPEC-11-settings-transfer.md)  
**Status:** NOT RUN — đây là test plan cho AI coding agent, chưa phải test code hay kết quả test.  
**Dependencies:** 03, 04, 05, 06

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Restic/rsync là host tools dự kiến, không có backup target/schedule. Export nghiệp vụ không thay thế backup PostgreSQL; không sao lưu vào cùng SSD như bản duy nhất.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Tạo fixtures giả lập, không dùng dữ liệu/mẫu/ngân hàng thật.
- UNIT: Bun Test, pure functions. INT: Bun Test + Hono request + PostgreSQL test database riêng; migrate/seed trước, isolate data giữa case. E2E: Playwright, browser context riêng, synthetic user. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: script hoặc biên bản thực tế, không fake pass.
- Test files executable đề xuất: `tests/unit/settings-transfer.test.ts`, `tests/integration/settings-transfer.test.ts`, `tests/e2e/settings-transfer.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T11-01 | INT | Export demo, inspect JSON keys/content | Schema version rõ; chỉ dữ liệu nguồn cấu hình, không users/tokens/payment mặc định/guest/secret hoặc derived financial amounts. |
| T11-02 | INT | Dry run valid import rồi kiểm DB | Counts đúng; DB chưa đổi. |
| T11-03 | INT | Import có orphan FK, invalid effective dates, unknown fields | Reject toàn bộ; không partial write. |
| T11-04 | INT | Import payload cố set APPROVED hoặc overwrite active | Chỉ draft hoặc reject; existing approved nguyên vẹn. |
| T11-05 | INT | Apply cùng dataset hai lần | Không nhân bản; báo duplicate/idempotent. |
| T11-06 | SEC | Editor gọi export/import, admin xem audit | Editor 403; audit metadata không bank values/payload. |

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.
