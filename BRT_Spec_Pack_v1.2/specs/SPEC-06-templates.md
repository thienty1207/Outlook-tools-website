# SPEC-06 — Template Engine, bốn mẫu CFM, payment và chữ ký

**Project:** BRT v1.2 · **Status:** Ready for implementation planning (not implemented)  
**Dependencies:** 02, 03, 04, 05  
**Scope:** S09, S10, S11, S12  
**Test contract:** [TEST-06](../tests/TEST-06-templates.md)

Đọc [README](../README.md) trước. Các quyết định chi tiết trong SPEC là đề xuất kỹ thuật cho agent, không phải chính sách khách sạn đã duyệt. Không tự mở rộng scope hoặc bypass release gates.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Nunjucks là dependency repo; không có Word templates thật từ bootstrap. Dùng fixtures synthetic; không cần LibreOffice/office server hoặc dịch vụ tạo PDF cho v1.

### Functional requirements
- S09: quản lý subject/body/greeting/closing email theo locale, placeholders allowlist. S10: 4 variants RESORT_EN, RESORT_VI, VILLA_EN, VILLA_VI, versioned và admin approve; không fallback chéo variant. S11: payment profile đúng property/locale, đã approve và hiệu lực; chỉ admin sửa/duyệt; nội dung ngân hàng thật không đưa demo. S12: chữ ký theo user, render như plain text escaped hoặc markup sanitize.
- Các mẫu Word gốc đã quan sát cấu trúc bảng: hai mẫu EN có Confirmation No, Guest’s name, Number of pax, Arrival/Departure date, Length of stay, Room type, Room rate, Total room rate, Booking policy, Payment method, VAT invoice; mẫu VI Resort có bảng thông tin thanh toán riêng; Villa VI có dòng Phụ thu và Tổng tiền. Đây chỉ là mapping cấu trúc, chưa xác nhận wording/layout/giá. Không copy nội dung thật từ file Word vào repository demo. Nhân viên duyệt template HTML/subject chính thức trên môi trường được phép. Template chỉ trình bày dữ liệu đã nhập hoặc đã duyệt, không tính giá hay khoản tiền.
- Nunjucks chỉ dùng template source tin cậy trong repository/release được kiểm soát. Admin chỉ chỉnh đoạn text và cấu hình field/placeholder đã validate, không nhập hay chạy Nunjucks tùy ý. Sandbox Nunjucks không phải security boundary; không thực thi template source do browser/user/editor upload. Renderer dùng predefined template/allowlisted placeholders, autoescape, không cho arbitrary expression, include/import/path/global/filter động. Sanitize HTML allowlist (table/tr/td/th/p/br/strong/em/ul/ol/li/a an toàn), không script/event handler/iframe/remote image/style URL; không render `{@html}` raw.
- Template inputs typed: guestName, confirmationNo?, pax?, checkIn, checkOut, nights (date difference, không tính tiền), roomLabel, roomCount?, roomRateVnd (do nhân viên nhập), services[] (đơn giá và unit từ catalog đã duyệt, quantity chỉ khi được nhập rõ), bookingPolicy, paymentProfile?, invoiceInfo?, totalAmountManual?; optional missing hiển thị rõ. Không bịa confirmation no/pax/tổng tiền. Không tính giá phòng, tổng room rate, tổng phụ thu, thuế/VAT, chiết khấu hoặc công nợ; không nhân đơn giá với số đêm/số lượng. Nếu mẫu yêu cầu một giá trị tiền chưa có, nhân viên phải nhập trực tiếp; nếu thiếu thì ghi missingFields và không ready. Giá trị được nhập chỉ validate/chuẩn hóa định dạng rồi chèn vào template.
- API `GET /api/templates?kind&propertyId&locale`, admin `/api/admin/templates`, `/api/admin/payment-profiles`; user `/api/me/signature` GET/PUT. Output `{subject, html, text, missingFields, revisions}`; chỉ canonical text/HTML đã sanitize.
### Nghiệm thu
Bốn variant đúng locale/property, markup đủ bảng, không cross-bank, thiếu mandatory fields chặn trạng thái ready. Word/PDF export và import Word tự động không thuộc v1.

### Definition of done
- Implement code + migration/contracts/UI liên quan đúng phạm vi; cập nhật README dev nếu có thay đổi thao tác.
- Chạy TEST-06, ghi evidence từng case và blocker; không đánh dấu manual/production PASS khi chưa thử thực tế.
- Không regress SPEC đã hoàn thành; không commit secret, PII, bank data hoặc generated guest documents.
