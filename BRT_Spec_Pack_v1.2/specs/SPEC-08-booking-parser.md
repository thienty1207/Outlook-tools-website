# SPEC-08 — Parser booking một dòng

**Project:** BRT v1.2 · **Status:** In progress; full-line grammar, price grammar and endpoint acceptance remain pending

**Dependencies:** 03, 04, 05
**Scope:** C01, C02, C03, C04, C05, C06, C07, C13 (chia sẻ với SPEC-09)
**Test contract:** [TEST-08](../tests/TEST-08-booking-parser.md)

Đọc [README](../README.md) trước. Các quyết định chi tiết trong SPEC là đề xuất kỹ thuật cho agent, không phải chính sách khách sạn đã duyệt. Không tự mở rộng scope hoặc bypass release gates.

**Quy tắc production/test:** Production parser không có booking mẫu/fallback và không suy đoán dữ liệu thiếu. TEST-08 có thể dùng booking-shaped synthetic payloads trong isolated test runs; không dùng dữ liệu khách hàng thật/PII, không persist ngoài test DB và không đóng gói vào release artifacts.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Parser chạy TypeScript/Bun, không cần Python, Rust, AI hoặc queue. Test timezone business rõ ràng, không phụ thuộc timezone cục bộ Ubuntu.

### Grammar v1 đề xuất — cần Reservation duyệt

#### Thông tin anh Văn cung cấp (2026-12-02; mới xác nhận một phần)
- Thứ tự trường: mã booking; tên khách; số người lớn và trẻ em dưới 12 tuổi; ngày check-in; ngày check-out; số đêm; loại phòng kèm số lượng (đôi khi có extra bed/phụ thu); giá phòng hoặc giá phụ thu nếu có; tổng tiền.
- Ví dụ cách ghi rate anh Văn cung cấp: `1,500,000 VND/room/night`. Đây chỉ xác nhận dạng hiển thị cần nhận biết, không xác nhận đây là giá hiện hành hoặc giá được duyệt; không seed/lưu giá ví dụ này vào catalog hay production. Test parser phải dùng amount tổng hợp trong test environment. Không suy ra hậu tố `k`, `tr`, `triệu`, cách ghi thập phân, hay unit phụ thu khác.
- Ngày tiếng Anh có dạng như `02nd Feb 2027`, `01st Mar 2026`, `08th Dec 2026`; ngày tiếng Việt anh Văn đưa ví dụ là `20/03/2026`. Ví dụ này bổ sung cho đề xuất date format bên dưới, không cho phép đoán ngày thiếu năm.
- Mã booking phải được giữ riêng cho tới khi Văn xác nhận nó có phải `Confirmation No.` trong CFM hay không. Số người lớn và số trẻ dưới 12 tuổi cũng phải giữ thành hai trường riêng; chưa được gộp thành `pax` hoặc suy ra tuổi từ số lượng.
- Anh Văn chưa gửi một dòng booking hoàn chỉnh hoặc dấu phân cách giữa các trường. Chưa có cú pháp nhập extra bed/phụ thu/dịch vụ. Đây là quy ước trường và cách hiển thị đã nhận được, chưa phải grammar đủ để bật parser; không đánh dấu TEST-08 parser PASS.

- Parser nhận booking nhân viên đang xử lý từ input thực; deterministic TypeScript, không LLM. Nhận diện token theo grammar và dictionary đã được owner duyệt; không giả định số từ, quốc tịch, room/service code hoặc thông tin chưa nhập.
- Dates đã được xác nhận ở ví dụ: `DD/MM/YYYY` cho tiếng Việt và `DD(st|nd|rd|th) MMM YYYY` cho tiếng Anh (tháng viết tắt, năm đầy đủ). Các dạng range rút gọn/ISO ở đề xuất cũ chỉ bật sau khi chủ nghiệp vụ duyệt delimiter của booking line. Luôn kiểm tra Gregorian và checkOut > checkIn; không đoán US date/năm; mơ hồ trả AMBIGUOUS_DATE. Nights = chênh lệch calendar dates, không timezone/DST.
- Room code chỉ được resolve exact theo canonical code/alias thuộc property trong dictionary đã duyệt; không fuzzy auto resolve. Room quantity chỉ nhận nếu được nhập rõ theo grammar đã duyệt (ký hiệu số lượng `N x CODE` hoặc `N×CODE`); nếu thiếu thì null, không mặc định 1. v1 một room type mỗi dòng; nhiều loại báo unsupported để user chỉnh.
- Ví dụ notation rate đã nhận: `1,500,000 VND/room/night`; đây không phải giá catalog được duyệt. Khi grammar được duyệt, chỉ chuẩn hóa cú pháp được duyệt về giá trị VND; không nhân với số phòng/số đêm. Cách ghi trần, `k`/`tr`/`triệu`, thập phân, unit phụ thu và extra bed còn chờ duyệt riêng; không đoán hoặc tính total.
- Service tokens chỉ lấy từ danh mục code/alias đã duyệt; quantity chỉ nhận nếu được nhập rõ theo grammar đã duyệt (`CODE xN` hoặc `N x CODE`); không suy đoán lượng nếu thiếu. Duplicate service code báo review (không tự cộng). Unknown suffix báo UNKNOWN_TOKEN; không bỏ qua. Unicode names NFC, preserve dấu; input max 500 chars là giới hạn kỹ thuật đề xuất; tránh regex catastrophic backtracking. Chuẩn hóa whitespace; không log raw.
- API `POST /api/cfm/parse` body `{input, propertyId}`; proposed partial result `{parsed:{bookingCode?,guestName,adultCount?,childCountUnder12?,checkIn,checkOut,nights,roomCode,roomCount?,roomRateVnd?,services,totalAmountManual?}, issues:[{code,field,message,blocking}], readyForReview}`. Field names are provisional until owner confirms the booking-code/confirmation-number mapping and complete line grammar. Endpoint yêu cầu đăng nhập. Có partial parsed data để nhân viên sửa; parser không lookup giá catalog, tự điền dữ liệu thiếu hoặc generate letter. `nights` chỉ là chênh lệch ngày hợp lệ, không dùng để tính tiền. HTTP 200 cho parse completed có issues, 400 malformed/oversize, 401 unauthenticated, 422 semantic khi generate.
### Nghiệm thu
Parser xác định và không đoán dữ liệu; lỗi chỉ ra token/field, UI cho sửa thủ công. Property room/service dictionary từ DB approved/active.

### Definition of done
- Implement code + migration/contracts/UI liên quan đúng phạm vi; cập nhật README dev nếu có thay đổi thao tác.
- Chạy TEST-08, ghi evidence từng case và blocker; không đánh dấu manual/production PASS khi chưa thử thực tế.
- Không regress SPEC đã hoàn thành; không commit secret, PII, bank data hoặc generated guest documents.
