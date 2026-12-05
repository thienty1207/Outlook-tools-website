# SPEC-08 — Parser booking một dòng

**Project:** BRT v1.2 · **Status:** PARTIAL — automated TEST-08 T08-01–T08-11 PASS for BRT's documented labelled format; Reservation shorthand/delimiter compatibility is NOT RUN, so SPEC-08 is not fully accepted

**Dependencies:** 03, 04, 05
**Scope:** C01, C02, C03, C04, C05, C06, C07, C13 (chia sẻ với SPEC-09)
**Test contract:** [TEST-08](../tests/TEST-08-booking-parser.md)

Đọc [README](../README.md) trước. Các quyết định chi tiết trong SPEC là đề xuất kỹ thuật cho agent, không phải chính sách khách sạn đã duyệt. Không tự mở rộng scope hoặc bypass release gates.

**Quy tắc production/test:** Production parser không có booking mẫu/fallback và không suy đoán dữ liệu thiếu. TEST-08 có thể dùng booking-shaped synthetic payloads trong isolated test runs; không dùng dữ liệu khách hàng thật/PII, không persist ngoài test DB và không đóng gói vào release artifacts.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Parser chạy TypeScript/Bun, không cần Python, Rust, AI hoặc queue. Test timezone business rõ ràng, không phụ thuộc timezone cục bộ Ubuntu.

### Input format v1 do BRT quy định

Văn đã cung cấp thứ tự trường, cách ghi ngày, đơn vị giá phòng và việc tách người lớn/trẻ em. Chưa có một dòng booking hoàn chỉnh hay delimiter thực tế. Để đóng dependency kỹ thuật cho SPEC-09, BRT triển khai định dạng có nhãn cố định: `nhãn: giá trị | nhãn: giá trị`. Đây là định dạng nhập do ứng dụng quy định, không phải khẳng định rằng Reservation đang dùng đúng dấu `|`. Nhân viên có thể nhập theo định dạng này hoặc sửa các trường sau khi parse. Nếu cần đọc một kiểu ghi hiện có khác, phải thêm test bằng một dòng đã được Văn làm giả, không dùng booking thật.

Mỗi field chỉ xuất hiện tối đa một lần; `|` là dấu phân cách dành riêng và chưa có escape sequence. Parser nhận các nhãn VI/EN sau:

| Field | Nhãn hỗ trợ |
|---|---|
| Booking code | `Mã booking`, `Mã bk`, `Booking code` |
| Guest name | `Tên khách`, `Guest name` |
| Adults / children under 12 | `Người lớn`, `Số người lớn`, `Adults`; `Trẻ dưới 12 tuổi`, `Số trẻ em dưới 12 tuổi`, `Children under 12` |
| Dates / nights | `Check-in`, `Ngày check-in`, `Arrival date`; `Check-out`, `Ngày check-out`, `Departure date`; `Số đêm`, `Room nights`, `Nights` |
| Room and room rate | `Loại phòng`, `Room type`; `Giá phòng`, `Room rate` |
| Services / extras / total | `Dịch vụ`, `Phụ thu`, `Services`, `Extras`; `Tổng`, `Total` |

`Dịch vụ/Phụ thu` nhận code hoặc alias đang active của property đã chọn; quantity chỉ nhận khi viết rõ (`CODE xN`, `N x CODE`). Room quantity nhận `N x CODE` hoặc `N×CODE`. Không nhập nhiều loại phòng trong một dòng. Extra bed chỉ được nhận nếu được cấu hình như service code trong Catalog; parser không đọc giá phụ thu tự do, surcharge text hoặc unit khác. Không có fuzzy matching.

#### Thông tin anh Văn cung cấp (2026-12-02)
- Thứ tự trường: mã booking; tên khách; số người lớn và trẻ em dưới 12 tuổi; ngày check-in; ngày check-out; số đêm; loại phòng kèm số lượng (đôi khi có extra bed/phụ thu); giá phòng hoặc giá phụ thu nếu có; tổng tiền.
- Kiểu rate anh Văn cung cấp là một số VND đầy đủ theo unit `VND/room/night`. Giá trong ảnh không được xem là rate hiện hành/được duyệt và không được dùng làm fixture. Automated tests chỉ dùng synthetic amounts. Không suy ra hậu tố `k`, `tr`, `triệu`, cách ghi thập phân, hay unit phụ thu khác.
- Ngày tiếng Anh có dạng như `02nd Feb 2027`, `01st Mar 2026`, `08th Dec 2026`; ngày tiếng Việt anh Văn đưa ví dụ là `20/03/2026`. Ví dụ này bổ sung cho đề xuất date format bên dưới, không cho phép đoán ngày thiếu năm.
- Mã booking phải được giữ riêng cho tới khi Văn xác nhận nó có phải `Confirmation No.` trong CFM hay không. Người lớn và trẻ dưới 12 tuổi là hai trường riêng; không gộp thành `pax` hoặc suy ra tuổi từ số lượng. SPEC-06/09 template và structured UI đã triển khai hai trường này riêng.
- Confirmation number không được suy ra từ booking code; nhân viên nhập riêng trong CFM. Parser giữ giá và tổng do nhân viên nhập riêng, không nhân rate với quantity/nights và không tính khoản tiền.

- Dates: `DD/MM/YYYY` trong VI và `DD(st|nd|rd|th) MMM YYYY` trong EN; kiểm tra ngày Gregorian và ordinal suffix. Check-out phải sau check-in. Nếu nhập số đêm, nó phải khớp chênh lệch ngày; số đêm không được dùng tính tiền.
- Room/service resolve exact bằng canonical code hoặc alias VI/EN trong dictionary active, theo property đã chọn. Không fuzzy resolve. Thiếu quantity thì `null`, không mặc định 1. Lặp service được giữ riêng và báo warning; trên 20 service hoặc nhiều room type làm parse không sẵn sàng để review.
- Room rate chỉ nhận grouped whole VND theo unit `VND/room/night`. Manual total nếu có chỉ nhận số VND nguyên; hai giá trị được giữ độc lập. Không hỗ trợ giá viết tắt, unit tự do, suy đoán hay phép tính.
- API `POST /api/cfm/parse` body `{input, propertyId, locale}`; response partial `{parsed, issues, readyForReview}`. Route dùng authentication và Origin protections hiện có, body tối đa 4 KiB, line tối đa 500 code points. Query chỉ lấy active room/service codes và locale aliases cho property đó; không lấy rate, không ghi audit hay persist input/result. HTTP 200 trả kết quả kể cả có issues; 400 malformed, 413 body quá lớn, 422 schema/format không hợp lệ, 401 anonymous, 403 sai Origin, 503 dependency không sẵn sàng.

### Nghiệm thu
- Automated TEST-08 T08-01–T08-11 PASS với synthetic fixtures trên Bun, PostgreSQL 16 cô lập và Playwright; xem [execution evidence](../../docs/execution/SPEC-08-2026-12-03.md). T09-01P cũng chạy parse → staff review → generate trong browser.
- Parser format hiện hành do BRT quy định. Chưa có evidence rằng format này trùng với shorthand Reservation đang sử dụng; SPEC-08 remains PARTIAL until Reservation provides a complete synthetic example and the supported delimiter is verified. Đây không chặn triển khai kỹ thuật SPEC-09.

### Ảnh hưởng tới SPEC sau
- SPEC-11 có thể chuyển room/service codes và aliases đã cấu hình, nhưng import/export không xác nhận các aliases đó đọc được dòng Reservation thật.
- SPEC-13 không được nghiệm thu khả năng nhận booking thật hoặc mở release gate dựa trên parser format BRT. T13-01/T13-09 liên quan thao tác Reservation vẫn DEFERRED cho tới khi kiểm tra ví dụ synthetic được Reservation xác nhận.

### Definition of done
- Implement code + migration/contracts/UI liên quan đúng phạm vi; cập nhật README dev nếu có thay đổi thao tác.
- Chạy TEST-08, ghi evidence từng case và blocker; không đánh dấu manual/production PASS khi chưa thử thực tế.
- Không regress SPEC đã hoàn thành; không commit secret, PII, bank data hoặc generated guest documents.
