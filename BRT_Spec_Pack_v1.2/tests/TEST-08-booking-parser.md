# TEST-08 — Parser booking một dòng

**Linked spec:** [SPEC-08](../specs/SPEC-08-booking-parser.md)  
**Status:** NOT RUN — đây là test plan cho AI coding agent, chưa phải test code hay kết quả test.  
**Dependencies:** 03, 04, 05
**No-mock data:** Bắt buộc theo [quy tắc dữ liệu toàn dự án](../README.md#no-mock-business-data). Không tạo business fixtures, seed records, demo payloads hoặc synthetic users; business-data tests chỉ dùng nguồn thật được owner duyệt, đặt ngoài Git và chạy trong môi trường cô lập; thiếu nguồn thì `BLOCKED`/`NOT RUN`.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Parser chạy TypeScript/Bun, không cần Python, Rust, AI hoặc queue. Test timezone business rõ ràng, không phụ thuộc timezone cục bộ Ubuntu.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Không tạo fixture business data hoặc test user giả; bảo vệ nguồn dữ liệu được owner duyệt khỏi log và artefact. Payload validation/security chỉ là test kỹ thuật, không phải business record và không được persist.
- UNIT: Bun Test cho logic thuần. INT: Bun Test + Hono request + PostgreSQL test database cô lập; chỉ migrate schema, không seed business rows. Mọi case cần business data phải dùng nguyên trạng nguồn thật được owner duyệt ngoài Git; thiếu nguồn thì `BLOCKED`/`NOT RUN`, không thay bằng dữ liệu tự tạo. E2E dùng tài khoản đã được owner duyệt, không tạo synthetic user. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: ghi kết quả thực tế, không fake pass.
- Test files executable đề xuất: `tests/unit/booking-parser.test.ts`, `tests/integration/booking-parser.test.ts`, `tests/e2e/booking-parser.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T08-01 | UNIT | Một booking input thật từ bộ nguồn đã được owner duyệt | Parser bảo toàn đúng các trường nguồn; giá chỉ lấy khi staff nhập; không tra đơn giá dịch vụ hoặc tạo tổng. Thiếu source thì BLOCKED. |
| T08-02 | UNIT | Booking thật có các trường tùy chọn hiện diện trong nguồn được duyệt | Parser giữ nguyên Unicode và số lượng được nhập rõ; không suy diễn giá dịch vụ hay khoản tiền tổng. Thiếu source thì BLOCKED. |
| T08-03 | UNIT | Một booking source thật có ngày không hợp lệ đã được ghi nhận và cho phép dùng test | Báo INVALID_DATE, không tự sửa; không có source phù hợp thì BLOCKED. |
| T08-04 | UNIT | Booking source thật thiếu năm hoặc có range ngày không hợp lệ | Báo lỗi tương ứng; không suy đoán hoặc rollover; thiếu source thì BLOCKED. |
| T08-05 | UNIT | Các cách ghi giá xuất hiện trong nguồn thật, do staff nhập và được duyệt dùng test | Chỉ chuẩn hóa cách biểu diễn cùng giá trị; không tính giá/tổng. Các trường hợp sai chỉ test khi có request thật được duyệt, không tự dựng data. |
| T08-06 | UNIT | Booking thật có code lạ, lặp hoặc mơ hồ theo nguồn được duyệt | Báo issue tương ứng; không silent drop/merge. Thiếu source thì BLOCKED. |
| T08-07 | UNIT | Booking thật có Unicode/ký tự đặc biệt hoặc chạm giới hạn parser theo cấu hình | Giữ dữ liệu hợp lệ an toàn; chặn nội dung vượt giới hạn; không dựng tên/booking thay thế. Thiếu source thì BLOCKED. |
| T08-08 | INT | Booking thật tham chiếu room code chỉ thuộc property khác trong nguồn được duyệt | UNKNOWN_ROOM; không cross-property. Thiếu source thì BLOCKED. |
| T08-09 | UNIT | Booking thật được duyệt có room/service quantity không được nhập rõ | Trường quantity tương ứng là `null`; parser không mặc định 1 hoặc suy ra số lượng. Không có nguồn phù hợp thì BLOCKED. |
| T08-10 | UNIT | Booking thật được duyệt có check-in/check-out ở hai năm lịch liên tiếp | Parse ISO/Gregorian đúng; nights bằng chênh lệch calendar-date thực tế, không rollover đoán hoặc phụ thuộc timezone. Không có nguồn phù hợp thì BLOCKED. |
| T08-11 | UNIT | Giá nhân viên nhập xuất hiện trong nguồn thật được duyệt với suffix `k`/`tr`/`triệu`, decimal separator hoặc chữ số VND thuần | Áp dụng grammar và quy tắc decimal/grouping đã được owner duyệt; chuẩn hóa đúng integer VND, format mơ hồ bị reject. Thiếu nguồn/approval thì BLOCKED. |

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.
