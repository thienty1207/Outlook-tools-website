# TEST-09 — Quick CFM Generator và review form

**Linked spec:** [SPEC-09](../specs/SPEC-09-quick-cfm.md)  
**Status:** NOT RUN — đây là test plan cho AI coding agent, chưa phải test code hay kết quả test.  
**Dependencies:** 03, 05, 06, 08

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. CFM dùng catalog/template trong PostgreSQL, chạy bằng Bun; không cần Word/PDF server hoặc Outlook API. Không đưa dữ liệu khách thật vào log hoặc test.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Tạo fixtures giả lập, không dùng dữ liệu/mẫu/ngân hàng thật.
- UNIT: Bun Test, pure functions. INT: Bun Test + Hono request + PostgreSQL test database riêng; migrate/seed trước, isolate data giữa case. E2E: Playwright, browser context riêng, synthetic user. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: script hoặc biên bản thực tế, không fake pass.
- Test files executable đề xuất: `tests/unit/quick-cfm.test.ts`, `tests/integration/quick-cfm.test.ts`, `tests/e2e/quick-cfm.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T09-01 | E2E | Parse mẫu Guest A, xác nhận room rate đã nhập, chọn Resort EN, điền field thiếu, generate | Bảng đúng tên/ngày/room và room rate staff-supplied; EXB hiển thị đơn giá/unit từ catalog; không nhân rate theo số lượng/số đêm, cộng phụ thu hoặc tạo room total/booking total/tax/VAT/discount/debt; preview ready chỉ khi các field bắt buộc đã có. |
| T09-02 | INT | Tamper roomLabel, service unit rate, service revision, bank profile trong payload; gửi roomRateVnd staff-supplied hợp lệ | Reject unknown fields hoặc bỏ qua theo schema; server resolve room/service labels, service rate và revision canonical; chỉ validate/chèn roomRateVnd do staff nhập, không lấy giá phòng từ catalog. |
| T09-03 | INT | Rate hết hạn, stay cắt 2 mức, policy thiếu context | 422 blocking; không output ready, không tự chọn/nhân/cộng rate hoặc tạo total. |
| T09-04 | E2E | Đổi Resort sang Villa hoặc EN sang VI sau parse | Revalidate và chọn đúng template; preview cũ invalidated. |
| T09-05 | INT | Ngày checkout <= checkin hoặc unknown service khi bypass parser | 422; server không tin parser client. |
| T09-06 | E2E | Edit text preview rồi sửa ngày booking | Modified indicator; sửa ngày invalidate preview, phải generate lại. |
| T09-07 | SEC | Inspect DB, logs, browser storage sau generate/reload | Không lưu guestName/input/preview. |

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.
