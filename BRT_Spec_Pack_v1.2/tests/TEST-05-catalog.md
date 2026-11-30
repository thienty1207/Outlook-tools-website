# TEST-05 — Danh mục phòng, dịch vụ và giá phụ thu

**Linked spec:** [SPEC-05](../specs/SPEC-05-catalog.md)  
**Status:** NOT RUN — đây là test plan cho AI coding agent, chưa phải test code hay kết quả test.  
**Dependencies:** 02, 03, 04

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Catalog lưu PostgreSQL Compose; không suy luận giá hoặc code phòng từ OS. Chỉ seed fixture giả lập; không thêm Redis hay database thứ hai.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Tạo fixtures giả lập, không dùng dữ liệu/mẫu/ngân hàng thật.
- UNIT: Bun Test, pure functions. INT: Bun Test + Hono request + PostgreSQL test database riêng; migrate/seed trước, isolate data giữa case. E2E: Playwright, browser context riêng, synthetic user. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: script hoặc biên bản thực tế, không fake pass.
- Test files executable đề xuất: `tests/unit/catalog.test.ts`, `tests/integration/catalog.test.ts`, `tests/e2e/catalog.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T05-01 | INT | DKS có label khác ở RESORT/VILLA | Trả đúng label theo property; không dùng fallback chéo. |
| T05-02 | INT | EXB fixture đơn giá 1134000, asOf trong/ngoài range | Trong range trả đúng đơn giá, unit và provenance; ngoài range warning/block; không tạo thành tiền. |
| T05-03 | INT | Stay qua boundary 2 rate revisions hoặc có quantity | Báo conflict; không tự chọn giá, nhân đơn giá với số đêm/số lượng, cộng phụ thu hoặc tạo tổng. |
| T05-04 | INT | Editor tạo draft rate rồi user query | Không thấy draft; admin approve mới thấy. |
| T05-05 | UNIT | Price -1, 1.5 VND, 1e13 VND | Reject theo giới hạn integer. |
| T05-06 | INT | Deactivate room code đang được sử dụng | Không xóa revision; lookup mới không chọn mã inactive. |

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.
