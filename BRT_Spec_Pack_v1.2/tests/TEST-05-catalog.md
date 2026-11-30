# TEST-05 — Danh mục phòng, dịch vụ và giá phụ thu

**Linked spec:** [SPEC-05](../specs/SPEC-05-catalog.md)  
**Status:** NOT RUN — đây là test plan cho AI coding agent, chưa phải test code hay kết quả test.  
**Dependencies:** 02, 03, 04
**No-mock data:** Bắt buộc theo [quy tắc dữ liệu toàn dự án](../README.md#no-mock-business-data). Không tạo business fixtures, seed records, demo payloads hoặc synthetic users; business-data tests chỉ dùng nguồn thật được owner duyệt, đặt ngoài Git và chạy trong môi trường cô lập; thiếu nguồn thì `BLOCKED`/`NOT RUN`.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Catalog lưu PostgreSQL Compose; không suy luận giá hoặc code phòng từ OS. Không seed dữ liệu; không thêm Redis hay database thứ hai.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Không tạo fixture business data hoặc test user giả; bảo vệ nguồn dữ liệu được owner duyệt khỏi log và artefact. Payload validation/security chỉ là test kỹ thuật, không phải business record và không được persist.
- UNIT: Bun Test cho logic thuần. INT: Bun Test + Hono request + PostgreSQL test database cô lập; chỉ migrate schema, không seed business rows. Mọi case cần business data phải dùng nguyên trạng nguồn thật được owner duyệt ngoài Git; thiếu nguồn thì `BLOCKED`/`NOT RUN`, không thay bằng dữ liệu tự tạo. E2E dùng tài khoản đã được owner duyệt, không tạo synthetic user. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: ghi kết quả thực tế, không fake pass.
- Test files executable đề xuất: `tests/unit/catalog.test.ts`, `tests/integration/catalog.test.ts`, `tests/e2e/catalog.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T05-01 | INT | Room code thật có label theo từng property trong catalog được duyệt | Trả đúng label theo property; không dùng fallback chéo; thiếu source thì BLOCKED. |
| T05-02 | INT | Service rate thật trong catalog được duyệt, truy vấn trong/ngoài effective range | Trong range trả đúng đơn giá, unit và provenance; ngoài range warning/block; không tạo thành tiền. Thiếu source thì BLOCKED. |
| T05-03 | INT | Stay qua boundary 2 rate revisions hoặc có quantity | Báo conflict; không tự chọn giá, nhân đơn giá với số đêm/số lượng, cộng phụ thu hoặc tạo tổng. |
| T05-04 | INT | Editor tạo draft rate rồi user query | Không thấy draft; admin approve mới thấy. |
| T05-05 | UNIT | Kiểm tra ranh giới/ràng buộc integer theo schema đã duyệt | Giá ngoài ràng buộc bị reject; không cần tạo business record giả. |
| T05-06 | INT | Deactivate room code đang được sử dụng | Không xóa revision; lookup mới không chọn mã inactive. |

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.
