# SPEC-08 — Parser booking một dòng

**Project:** BRT v1.2 · **Status:** Ready for implementation planning (not implemented)  
**Dependencies:** 03, 04, 05  
**Scope:** C01, C02, C03, C04, C05, C06, C07, C13 (chia sẻ với SPEC-09)  
**Test contract:** [TEST-08](../tests/TEST-08-booking-parser.md)

Đọc [README](../README.md) trước. Các quyết định chi tiết trong SPEC là đề xuất kỹ thuật cho agent, không phải chính sách khách sạn đã duyệt. Không tự mở rộng scope hoặc bypass release gates.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Parser chạy TypeScript/Bun, không cần Python, Rust, AI hoặc queue. Test timezone business rõ ràng, không phụ thuộc timezone cục bộ Ubuntu.

### Grammar v1 đề xuất — cần Reservation duyệt
- Input mẫu: `Guest A 3-4/1/2027 DKS 1200k/đêm EXB`. Parser deterministic TypeScript; không LLM. Nhận diện token từ right/known patterns, tên = prefix còn lại trước date; không giả định số từ hoặc quốc tịch.
- Dates DD-DD/MM/YYYY (cùng tháng), DD/MM/YYYY-DD/MM/YYYY hoặc ISO `2027-01-03..2027-01-04`; có năm đầy đủ bắt buộc, Gregorian valid, checkOut > checkIn. Chấp nhận space quanh dấu phân cách, không đoán US date hoặc năm. Nếu shorthand cross-month/year không rõ, trả AMBIGUOUS_DATE. Nights = chênh lệch calendar dates, không timezone/DST.
- Room code exact canonical/alias theo property, không fuzzy auto resolve. Room quantity chỉ khi explicit `2x DKS` hoặc `2 x DKS`; nếu thiếu null, không mặc định 1. v1 một room type mỗi dòng; nhiều loại báo unsupported để user chỉnh.
- Rate grammar `1200k`, `1200k/đêm`, `1.2tr`, `1,2tr`, `1200000`, suffix `/night` hoặc `/đêm` optional theo ngữ cảnh. `k`/`tr` chỉ dùng để chuẩn hóa cách viết của chính giá nhân viên nhập thành integer VND chính xác; không floating arithmetic và không suy ra giá từ room/service code, property, ngày hoặc số đêm. Raw VND digits only, không nhận dấu ngăn nghìn mơ hồ, zero/negative invalid. Room rate là đơn giá mỗi đêm do nhân viên nhập và xác nhận; max 1e12 VND. Không tính room total, tổng booking, tổng phụ thu, thuế/VAT, chiết khấu hoặc công nợ.
- Service tokens exact như `EXB BF`, optional quantity `EXB x2` hoặc `2xEXB` nếu được duyệt; không suy đoán lượng nếu thiếu. Duplicate service mã báo review (không tự cộng). Unknown suffix báo UNKNOWN_TOKEN; không bỏ qua. Unicode names NFC, preserve dấu; input max 500 chars, tránh regex catastrophic backtracking. Chuẩn hóa whitespace; không log raw.
- API `POST /api/cfm/parse` body `{input, propertyId}`; return `{parsed:{guestName,checkIn,checkOut,nights,roomCode,roomCount,roomRateVnd,services}, issues:[{code,field,message,blocking}], readyForReview}`. Endpoint yêu cầu đăng nhập. Có partial parsed data để nhân viên sửa; parser không lookup giá catalog, tự điền dữ liệu thiếu hoặc generate letter. `nights` chỉ là chênh lệch ngày hợp lệ, không dùng để tính tiền. HTTP 200 cho parse completed có issues, 400 malformed/oversize, 401 unauthenticated, 422 semantic khi generate.
### Nghiệm thu
Parser xác định và không đoán dữ liệu; lỗi chỉ ra token/field, UI cho sửa thủ công. Property room/service dictionary từ DB approved/active.

### Definition of done
- Implement code + migration/contracts/UI liên quan đúng phạm vi; cập nhật README dev nếu có thay đổi thao tác.
- Chạy TEST-08, ghi evidence từng case và blocker; không đánh dấu manual/production PASS khi chưa thử thực tế.
- Không regress SPEC đã hoàn thành; không commit secret, PII, bank data hoặc generated guest documents.
