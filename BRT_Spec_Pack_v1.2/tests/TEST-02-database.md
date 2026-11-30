# TEST-02 — Schema, migration và dữ liệu mẫu

**Linked spec:** [SPEC-02](../specs/SPEC-02-database.md)  
**Status:** NOT RUN — đây là test plan cho AI coding agent, chưa phải test code hay kết quả test.  
**Dependencies:** 01

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Dùng PostgreSQL Compose shared production với brt_db và role riêng, dev/test PostgreSQL cô lập; không coi DBeaver là server DB, không cài PostgreSQL host hoặc publish 5432. Kiểm tra volume/disk 75 GB và Bun SQL adapter; chạy pg tools trong container phù hợp.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Tạo fixtures giả lập, không dùng dữ liệu/mẫu/ngân hàng thật.
- UNIT: Bun Test, pure functions. INT: Bun Test + Hono request + PostgreSQL test database riêng; migrate/seed trước, isolate data giữa case. E2E: Playwright, browser context riêng, synthetic user. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: script hoặc biên bản thực tế, không fake pass.
- Test files executable đề xuất: `tests/unit/database.test.ts`, `tests/integration/database.test.ts`, `tests/e2e/database.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T02-01 | INT | Migrate DB rỗng hai lần; seed demo hai lần | Không lỗi; schema và số lượng seed không đổi. |
| T02-02 | INT | Insert duplicate room code cùng property, cùng code khác property | Cùng property bị reject, khác property hợp lệ. |
| T02-03 | INT | Hai approval song song với range chồng nhau | Tối đa một commit; không có 2 active revision overlap. |
| T02-04 | INT | Price âm, effective_to <= from, FK không tồn tại | DB hoặc transactional service reject; không ghi nửa chừng. |
| T02-05 | UNIT | Serialize VND 1200000 và date 2027-01-03 | Không mất chính xác; không đổi ngày theo timezone. |
| T02-06 | SEC | Inspect schema và audit events sau generate CFM | Không có bảng/lưu payload khách hoặc derived booking amounts; service rates chỉ là đơn giá nguồn; app DB role không superuser. |

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.
