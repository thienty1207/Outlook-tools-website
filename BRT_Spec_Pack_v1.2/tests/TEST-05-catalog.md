# TEST-05 — Danh mục phòng, dịch vụ và giá phụ thu

**Linked spec:** [SPEC-05](../specs/SPEC-05-catalog.md)  
**Status:** NOT RUN — đây là test plan cho AI coding agent, chưa phải test code hay kết quả test.  
**Dependencies:** 02, 03, 04
**Test fixtures:** Synthetic business fixtures and test accounts are allowed only in isolated test environments. Database integration tests use real PostgreSQL; fixture rows are automatically cleaned. Never use real customer, personal, payment, or other sensitive data as test input. Test records must not enter production migrations/seeds, production UI, or release artifacts. Synthetic fixtures verify technical behavior; they do not certify owner approval of production business content.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Catalog production lưu PostgreSQL Compose; không suy luận giá hoặc code phòng từ OS và không seed production data. Automated tests được dùng synthetic fixtures trong test DB cô lập. Không thêm Redis hay database thứ hai.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Synthetic business fixtures và test accounts chỉ được tạo trong isolated test environment; database tests dùng PostgreSQL thật và tự cleanup; không dùng customer/PII/payment data thật hoặc để test rows vào production/release artifacts. Payload validation/security chỉ là test kỹ thuật, không phải business record và không được persist.
- UNIT: Bun Test cho logic thuần. INT: Bun Test + Hono request + PostgreSQL test database cô lập; test-only fixtures được phép và phải tự cleanup, tuyệt đối không chạy trên production/shared DB. E2E có thể dùng synthetic test accounts trong môi trường cô lập. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: ghi kết quả thực tế, không fake pass; synthetic fixtures không thay thế production/release approval.
- Test files executable đề xuất: `tests/unit/catalog.test.ts`, `tests/integration/catalog.test.ts`, `tests/e2e/catalog.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T05-01 | INT | Synthetic room codes có label khác nhau theo property trong isolated test DB | Trả đúng label theo property; không dùng fallback chéo; cleanup fixture rows. |
| T05-02 | INT | Synthetic service-rate revisions được truy vấn trong/ngoài effective range | Trong range trả đúng đơn giá, unit và provenance; ngoài range warning/block; không tạo thành tiền; cleanup fixture rows. |
| T05-03 | INT | Stay qua boundary 2 rate revisions hoặc có quantity | Báo conflict; không tự chọn giá, nhân đơn giá với số đêm/số lượng, cộng phụ thu hoặc tạo tổng. |
| T05-04 | INT | Editor tạo draft rate rồi user query | Không thấy draft; admin approve mới thấy. |
| T05-05 | UNIT | Kiểm tra ranh giới/ràng buộc integer theo schema đã duyệt | Giá ngoài ràng buộc bị reject; không cần tạo business record giả. |
| T05-06 | INT | Deactivate room code đang được sử dụng | Không xóa revision; lookup mới không chọn mã inactive. |

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.
