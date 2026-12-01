# SPEC-05 — Danh mục phòng, dịch vụ và giá phụ thu

**Project:** BRT v1.2 · **Status:** Implemented and accepted for the current scope (2026-12-01)
**Dependencies:** 02, 03, 04  
**Scope:** S03, S04  
**Test contract:** [TEST-05](../tests/TEST-05-catalog.md)

Đọc [README](../README.md) trước. Các quyết định chi tiết trong SPEC là đề xuất kỹ thuật cho agent, không phải chính sách khách sạn đã duyệt. Không tự mở rộng scope hoặc bypass release gates.

**Quy tắc production/test:** Catalog production mới để rỗng đến khi owner duyệt và staff nhập dữ liệu nguồn. TEST-05 có thể dùng property/room/service/rate fixtures tổng hợp trong PostgreSQL test environment cô lập, tự cleanup, không dùng PII và không đưa vào production/release artifacts.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Catalog production lưu PostgreSQL Compose; không suy luận giá hoặc code phòng từ OS và không seed production data. PostgreSQL test database được phép có synthetic fixtures và phải cleanup. Không thêm Redis hay database thứ hai.

### Functional requirements
- S04: CRUD room type theo property, canonical uppercase code, label VI/EN; code và mapping chỉ được nhập từ danh mục thật do Reservation duyệt. Code được dùng thì deactivate thay delete. Không tự tra giá phòng.
- S03: dịch vụ và đơn giá VND theo property, unit, effective window, revision workflow. Amount do admin duyệt; không có giá mặc định hoặc giá hard-code. Alias ánh xạ tới service trong phạm vi property/locale; theo quy tắc đã duyệt ở SPEC-04, alias mơ hồ trả mọi ứng viên và yêu cầu nhân viên chọn, không tự chọn service để tra giá. Catalog chỉ cung cấp đơn giá đã duyệt và đơn vị; không nhân đơn giá với số lượng/số đêm, không cộng phụ thu hoặc tính khoản tiền khác. Giá có thể khác theo ngày; nếu range stay cắt qua hai mức giá và chưa có chính sách xử lý, báo conflict và yêu cầu nhân viên kiểm tra, không tự chọn giá cũ hay tính tổng.
- API `GET /api/catalog/rooms?propertyId&locale`, `GET /api/catalog/services?propertyId&locale&asOf`, admin CRUD `/api/admin/rooms`, `/api/admin/services`, `/api/admin/service-rates` và approve/retire revision. Return approved rate id, amountVnd string, unit, inclusions/policy reference, effective dates.
- Input amount parse strict integer VND, unit enum, date ISO, no negative; không để frontend gửi price override cho dịch vụ đã duyệt. Giá phòng thủ công không thuộc catalog này. Không trả internal bank info trên catalog.
- Admin/editor xem toàn bộ lịch sử rate bằng phân trang; tổng số bản ghi và thao tác tải trang cũ hơn được hiển thị khi còn dữ liệu.
### Nghiệm thu
Tra mã chỉ theo cơ sở đã chọn; giá hết hạn, thiếu hoặc nhiều kết quả không được âm thầm dùng giá cũ. Trả đơn giá dịch vụ cùng đơn vị/provenance để template chèn; không phát sinh tổng phụ thu. Giá phòng nhập tay được tách hoàn toàn khỏi bảng giá phụ thu. Không có chức năng tính toán giá hoặc booking.

### Definition of done
- Implement code + migration/contracts/UI liên quan đúng phạm vi; cập nhật README dev nếu có thay đổi thao tác.
- Chạy TEST-05, ghi evidence từng case và blocker; không đánh dấu manual/production PASS khi chưa thử thực tế.
- Không regress SPEC đã hoàn thành; không commit secret, PII, bank data hoặc generated guest documents.

**Acceptance record:** Automated current-scope cases in [TEST-05](../tests/TEST-05-catalog.md) pass in isolated PostgreSQL and browser runs. Production owner approval/entry of real catalog content and deployment/operations remain gates in their owning phases; they are not represented as automated PASS. See [SPEC-05 execution evidence](../../docs/execution/SPEC-05-2026-12-01.md).
