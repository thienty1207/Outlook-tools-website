# TEST-07 — Smart Email Composer

**Linked spec:** [SPEC-07](../specs/SPEC-07-email-composer.md)  
**Status:** NOT RUN — đây là test plan cho AI coding agent, chưa phải test code hay kết quả test.  
**Dependencies:** 03, 04, 05, 06

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Svelte/Hono/Fuse.js là dependencies repo, Bun host chỉ là runtime. Không cần AI API hoặc Redis/cache service; thử với data synthetic, không đọc Outlook thật.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Tạo fixtures giả lập, không dùng dữ liệu/mẫu/ngân hàng thật.
- UNIT: Bun Test, pure functions. INT: Bun Test + Hono request + PostgreSQL test database riêng; migrate/seed trước, isolate data giữa case. E2E: Playwright, browser context riêng, synthetic user. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: script hoặc biên bản thực tế, không fake pass.
- Test files executable đề xuất: `tests/unit/email-composer.test.ts`, `tests/integration/email-composer.test.ts`, `tests/e2e/email-composer.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T07-01 | E2E | Gõ EXB và BF, chọn bằng keyboard, generate EN | Hai topic đúng thứ tự, greeting/closing/signature, preview editable. |
| T07-02 | UNIT | Chọn EXB + alias extra bed của cùng topic | Render một lần. |
| T07-03 | INT | Thiếu tuổi cho child policy; policy xung đột | 422 với field/topic cụ thể; ready=false; không copy. |
| T07-04 | INT | Đổi locale sang VI nhưng topic không có VI | Block, không tự dịch hoặc fallback EN. |
| T07-05 | INT | Topic có giá đã hết hạn hoặc client sửa giá approved | Reject giá hết hạn/override; giá được duyệt hoặc do nhân viên nhập rõ chỉ được chèn sau chuẩn hóa định dạng, giữ nguyên giá trị số; không tính thêm giá/tổng. |
| T07-06 | E2E | Sửa draft, lưu favorite rồi reload | Favorite chỉ còn topic selection; draft không được persist. |
| T07-07 | INT | Favorite lưu topic rồi topic retired | Khi dùng lại báo lỗi và yêu cầu chọn mới. |

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.
