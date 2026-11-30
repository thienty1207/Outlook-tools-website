# SPEC-06 — Template Engine, bốn mẫu CFM, payment và chữ ký

**Project:** BRT v1.2 · **Status:** Ready for implementation planning (not implemented)  
**Dependencies:** 02, 03, 04, 05  
**Scope:** S09, S10, S11, S12  
**Test contract:** [TEST-06](../tests/TEST-06-templates.md)

Đọc [README](../README.md) trước. Các quyết định chi tiết trong SPEC là đề xuất kỹ thuật cho agent, không phải chính sách khách sạn đã duyệt. Không tự mở rộng scope hoặc bypass release gates.

**Quy tắc production/test:** Production chỉ dùng template, payment profile và chữ ký được owner duyệt; thiếu nguồn thì unconfigured, không fallback. TEST-06 có thể dùng synthetic template fixtures trong PostgreSQL test environment cô lập, tự cleanup, không dùng PII/payment thật và không vào production/release artifacts.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Nunjucks là dependency repo; template chính thức phải do Reservation cung cấp và duyệt. Không cần LibreOffice/office server hoặc dịch vụ tạo PDF cho v1.

### Functional requirements
- S09: quản lý subject/body/greeting/closing email theo locale, placeholders allowlist. S10: bốn variants Resort/Villa và EN/VI, chỉ từ template chính thức versioned và admin approve; không fallback chéo variant. S11: payment profile đúng property/locale, đã approve và hiệu lực; chỉ admin sửa/duyệt; không đưa thông tin thanh toán vào môi trường chưa được duyệt. S12: chữ ký theo user, render như plain text escaped hoặc markup sanitize.
- Cấu trúc, wording, layout và biến bắt buộc của bốn mẫu phải được Reservation đối chiếu với tài liệu gốc và duyệt trên môi trường được phép. Không copy nội dung từ file Word vào repository hoặc môi trường chưa được duyệt. Template chỉ trình bày dữ liệu đã nhập hoặc đã duyệt, không tính giá hay khoản tiền.
- Nunjucks chỉ dùng template source tin cậy trong repository/release được kiểm soát. Admin chỉ chỉnh đoạn text và cấu hình field/placeholder đã validate, không nhập hay chạy Nunjucks tùy ý. Sandbox Nunjucks không phải security boundary; không thực thi template source do browser/user/editor upload. Renderer dùng predefined template/allowlisted placeholders, autoescape, không cho arbitrary expression, include/import/path/global/filter động. Sanitize HTML allowlist (table/tr/td/th/p/br/strong/em/ul/ol/li/a an toàn), không script/event handler/iframe/remote image/style URL; không render `{@html}` raw.
- Template inputs typed: guestName, confirmationNo?, pax?, checkIn, checkOut, nights (date difference, không tính tiền), roomLabel, roomCount?, roomRateVnd (do nhân viên nhập), services[] (đơn giá và unit từ catalog đã duyệt, quantity chỉ khi được nhập rõ), bookingPolicy, paymentProfile?, invoiceInfo?, totalAmountManual?; optional missing hiển thị rõ. Không bịa confirmation no/pax/tổng tiền. Không tính giá phòng, tổng room rate, tổng phụ thu, thuế/VAT, chiết khấu hoặc công nợ; không nhân đơn giá với số đêm/số lượng. Nếu mẫu yêu cầu một giá trị tiền chưa có, nhân viên phải nhập trực tiếp; nếu thiếu thì ghi missingFields và không ready. Giá trị được nhập chỉ validate/chuẩn hóa định dạng rồi chèn vào template.
- API `GET /api/templates?kind&propertyId&locale`, admin `/api/admin/templates`, `/api/admin/payment-profiles`; user `/api/me/signature` GET/PUT. Output `{subject, html, text, missingFields, revisions}`; chỉ canonical text/HTML đã sanitize.
- SPEC-03 đã kiểm tra role/ownership middleware độc lập; SPEC-06 phải kiểm thử integration trên endpoint thật: chỉ admin đọc/sửa/duyệt payment profiles; user/editor bị 403/404 và DB không đổi. Signature chỉ do chính chủ account đọc/sửa; cấu hình ownership guard với `allowAdmin: false`, trừ khi owner chốt chính sách khác. Các integration checks này được deferred tới SPEC-06, chưa được đánh dấu PASS trong SPEC-03.
### Nghiệm thu
Bốn variant đúng locale/property, markup đủ bảng, không cross-bank, thiếu mandatory fields chặn trạng thái ready. Word/PDF export và import Word tự động không thuộc v1.

### Definition of done
- Implement code + migration/contracts/UI liên quan đúng phạm vi; cập nhật README dev nếu có thay đổi thao tác.
- Chạy TEST-06, ghi evidence từng case và blocker; không đánh dấu manual/production PASS khi chưa thử thực tế.
- Không regress SPEC đã hoàn thành; không commit secret, PII, bank data hoặc generated guest documents.
