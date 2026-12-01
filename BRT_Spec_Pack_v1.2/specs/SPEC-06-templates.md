# SPEC-06 — Template Engine, bốn mẫu CFM, payment và chữ ký

**Project:** BRT v1.2 · **Status:** Implemented; automated scope accepted; T06-07 owner preview approval remains BLOCKED
**Dependencies:** 02, 03, 04, 05
**Scope:** S09, S10, S11, S12
**Test contract:** [TEST-06](../tests/TEST-06-templates.md)

Đọc [README](../README.md) trước. Các quyết định chi tiết trong SPEC là đề xuất kỹ thuật cho agent, không phải chính sách khách sạn đã duyệt. Không tự mở rộng scope hoặc bypass release gates.

**Quy tắc production/test:** Production chỉ dùng template, payment profile và chữ ký được owner duyệt; thiếu nguồn thì unconfigured, không fallback. TEST-06 có thể dùng synthetic template fixtures trong PostgreSQL test environment cô lập, tự cleanup, không dùng PII/payment thật và không vào production/release artifacts.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Kiểm tra manifest/lockfile hiện tại cho thấy repository không có Nunjucks; implementation dùng grammar placeholder hữu hạn và HTML allowlist sanitizer phía server, không chạy template source do editor cung cấp. Template chính thức phải do Reservation cung cấp và duyệt. Không cần LibreOffice/office server hoặc dịch vụ tạo PDF cho v1.

### Functional requirements
- S09: quản lý subject/body/greeting/closing email theo locale, placeholders allowlist. S10: bốn variants Resort/Villa và EN/VI, chỉ từ template chính thức versioned và admin approve; không fallback chéo variant. S11: payment profile đúng property/locale, đã approve và hiệu lực; chỉ admin sửa/duyệt; không đưa thông tin thanh toán vào môi trường chưa được duyệt. S12: chữ ký theo user, render như plain text escaped hoặc markup sanitize.
- Cấu trúc, wording, layout và biến bắt buộc của bốn mẫu phải được Reservation đối chiếu với tài liệu gốc và duyệt trên môi trường được phép. Không copy nội dung từ file Word vào repository hoặc môi trường chưa được duyệt. Template chỉ trình bày dữ liệu đã nhập hoặc đã duyệt, không tính giá hay khoản tiền.
- Nunjucks chỉ dùng template source tin cậy trong repository/release được kiểm soát. Admin chỉ chỉnh đoạn text và cấu hình field/placeholder đã validate, không nhập hay chạy Nunjucks tùy ý. Sandbox Nunjucks không phải security boundary; không thực thi template source do browser/user/editor upload. Renderer dùng predefined template/allowlisted placeholders, autoescape, không cho arbitrary expression, include/import/path/global/filter động. Sanitize HTML allowlist (table/tr/td/th/p/br/strong/em/ul/ol/li/a an toàn), không script/event handler/iframe/remote image/style URL; không render `{@html}` raw.
- Template inputs typed: guestName, confirmationNo?, pax?, checkIn, checkOut, nights (date difference, không tính tiền), roomLabel, roomCount?, roomRateVnd (do nhân viên nhập), services[] (đơn giá và unit từ catalog đã duyệt, quantity chỉ khi được nhập rõ), bookingPolicy, paymentProfile?, invoiceInfo?, totalAmountManual?; optional missing hiển thị rõ. Không bịa confirmation no/pax/tổng tiền. Không tính giá phòng, tổng room rate, tổng phụ thu, thuế/VAT, chiết khấu hoặc công nợ; không nhân đơn giá với số đêm/số lượng. Nếu mẫu yêu cầu một giá trị tiền chưa có, nhân viên phải nhập trực tiếp; nếu thiếu thì ghi missingFields và không ready. Giá trị được nhập chỉ validate/chuẩn hóa định dạng rồi chèn vào template.
- Khi render có đủ check-in/check-out, mỗi service rate phải resolve cho toàn bộ khoảng lưu trú theo quy tắc Catalog; kỳ lưu trú cắt qua revision boundary hoặc thiếu coverage thì không chèn một rate bất kỳ và placeholder services phải báo thiếu.
- Mọi payment-profile create/update/approve/retire mutation yêu cầu reason ngắn để audit; audit chỉ lưu actor/revision/action/reason/field names và không lưu payment values.
- API `GET /api/templates?kind&propertyId&locale`, admin `/api/admin/templates`, `/api/admin/payment-profiles`; user `/api/me/signature` GET/PUT. Render output includes `{subject, html, text, missingFields, requiredMissingFields, ready, revisions}`; `missingFields` lists every blank referenced placeholder and `requiredMissingFields` alone controls readiness. Chỉ canonical text/HTML đã sanitize.
- SPEC-03 đã kiểm tra role/ownership middleware độc lập; SPEC-06 phải kiểm thử integration trên endpoint thật: chỉ admin đọc/sửa/duyệt payment profiles; user/editor bị 403/404 và DB không đổi. Signature chỉ do chính chủ account đọc/sửa; cấu hình ownership guard với `allowAdmin: false`, trừ khi owner chốt chính sách khác. Các integration checks này được deferred tới SPEC-06, chưa được đánh dấu PASS trong SPEC-03.
### Nghiệm thu
Bốn variant đúng locale/property, markup đủ bảng, không cross-bank, thiếu mandatory fields chặn trạng thái ready. Word/PDF export và import Word tự động không thuộc v1.

### Definition of done
- Implement code + migration/contracts/UI liên quan đúng phạm vi; cập nhật README dev nếu có thay đổi thao tác.
- Chạy TEST-06, ghi evidence từng case và blocker; không đánh dấu manual/production PASS khi chưa thử thực tế.
- Không regress SPEC đã hoàn thành; không commit secret, PII, bank data hoặc generated guest documents.

### Execution status (2026-12-01)
- TEST-06 T06-01–T06-06 đã chạy trên unit tests, PostgreSQL 16 cô lập, API integration và Playwright; xem [execution evidence](../../docs/execution/SPEC-06-2026-12-01.md).
- T06-07 còn **BLOCKED**: bốn file Word nguồn trong thư mục chưa được Git theo dõi `BRT_Spec_Pack_v1.2/wordBWPtemplates/` của original checkout đã được render kiểm tra; một file Villa tiếng Anh có booking record đã điền sẵn. Không cần xin thêm bản trắng: preview dùng placeholder cho mọi trường booking/thanh toán. Bốn BRT previews đã được tạo tạm ngoài repo qua renderer của domain package; ảnh và khối thanh toán nguồn đã bị loại, privacy scan trên HTML đạt 4/4. Không đưa dữ liệu khách/thanh toán thật vào fixture, evidence, production UI hay build. Còn cần Reservation đối chiếu và duyệt bốn preview trên môi trường được phép; synthetic fixtures chỉ chứng minh kỹ thuật.
- SPEC-09 đã kiểm tra kỹ thuật CFM rendering và metadata-only generation audit bằng isolated PostgreSQL; xem [SPEC-09 evidence](../../docs/execution/SPEC-09-2026-12-01.md). T06-07 Reservation approval của source templates/nội dung thật vẫn BLOCKED. Import/export thuộc SPEC-11 và production operations thuộc SPEC-13; SPEC-06 không đánh dấu các gate đó PASS.
