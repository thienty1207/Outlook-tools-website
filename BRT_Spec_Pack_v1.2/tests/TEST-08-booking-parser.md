# TEST-08 — Parser booking một dòng

**Linked spec:** [SPEC-08](../specs/SPEC-08-booking-parser.md)  
**Status:** NOT RUN — đây là test plan cho AI coding agent, chưa phải test code hay kết quả test.  
**Dependencies:** 03, 04, 05

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Parser chạy TypeScript/Bun, không cần Python, Rust, AI hoặc queue. Test timezone business rõ ràng, không phụ thuộc timezone cục bộ Ubuntu.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Tạo fixtures giả lập, không dùng dữ liệu/mẫu/ngân hàng thật.
- UNIT: Bun Test, pure functions. INT: Bun Test + Hono request + PostgreSQL test database riêng; migrate/seed trước, isolate data giữa case. E2E: Playwright, browser context riêng, synthetic user. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: script hoặc biên bản thực tế, không fake pass.
- Test files executable đề xuất: `tests/unit/booking-parser.test.ts`, `tests/integration/booking-parser.test.ts`, `tests/e2e/booking-parser.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T08-01 | UNIT | Guest A 3-4/1/2027 DKS 1200k/đêm EXB | Guest A; 2027-01-03..04; nights=1; DKS; room rate chuẩn hóa thành 1200000 để staff xác nhận; roomCount=null; EXB quantity=null; không lookup service price hoặc tạo tổng. |
| T08-02 | UNIT | Nguyễn An 30/12/2027-2/1/2028 2x DKS 1,2tr EXB BF | Tên giữ dấu; nights=3; rooms=2; room rate chuẩn hóa thành 1200000; hai services; không suy diễn giá service hay khoản tiền tổng. |
| T08-03 | UNIT | Guest A 28-29/2/2027 DKS 1200k | INVALID_DATE; không rollover. |
| T08-04 | UNIT | Guest A 3-4/1 DKS 1200k và 4-3/1/2027 | MISSING_YEAR và INVALID_RANGE. |
| T08-05 | UNIT | 1200k, 1.2tr, 1,2tr, 1200000 (trong input hợp lệ) | Cùng biểu diễn một room rate 1200000; đây chỉ là chuẩn hóa giá do staff nhập, không phải tính giá/tổng; -1k, 0, 1e6, 1,200,000 bị reject. |
| T08-06 | UNIT | Unknown DXX hoặc ZZ suffix, EXB EXB, hai room types | Issues tương ứng; không silent drop/merge. |
| T08-07 | UNIT | Input dài 501 chars, Unicode và ký tự đặc biệt | Reject size; valid Unicode không crash; tên escape khi render. |
| T08-08 | INT | DKS tồn tại chỉ RESORT, chọn VILLA | UNKNOWN_ROOM; không cross-property. |

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.
