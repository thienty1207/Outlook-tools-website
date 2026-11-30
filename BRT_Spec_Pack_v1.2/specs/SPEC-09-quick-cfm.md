# SPEC-09 — Quick CFM Generator và review form

**Project:** BRT v1.2 · **Status:** Ready for implementation planning (not implemented)  
**Dependencies:** 03, 05, 06, 08  
**Scope:** C08, C09, C10, C11, C12, C13, C14 (C15 ở SPEC-10)  
**Test contract:** [TEST-09](../tests/TEST-09-quick-cfm.md)

Đọc [README](../README.md) trước. Các quyết định chi tiết trong SPEC là đề xuất kỹ thuật cho agent, không phải chính sách khách sạn đã duyệt. Không tự mở rộng scope hoặc bypass release gates.

**Quy tắc production/test:** Production không có CFM demo/fallback; generation chỉ dùng booking, catalog và template đã được duyệt, thiếu nguồn thì block. TEST-09 có thể dùng synthetic fixtures trong PostgreSQL/browser test environment cô lập, tự cleanup, không dùng PII và không đưa test output vào release artifacts.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. CFM dùng catalog/template trong PostgreSQL, chạy bằng Bun; không cần Word/PDF server hoặc Outlook API. Không đưa dữ liệu khách thật vào log hoặc test.

### User flow
Chọn Resort/Villa và EN/VI -> nhập dòng -> parse -> review các trường -> bổ sung trường thiếu -> chọn/xác nhận ngày áp dụng rate -> generate -> preview/edit -> copy. Không tự xác nhận booking, không ghi Opera.
### Functional requirements
- C10/C11: property và locale explicit, đổi property re-validate room/services, đổi locale resolve đúng template. C08: resolve approved service unit rate theo property và ngày áp dụng, cảnh báo boundary/expired/conflict; rate chỉ được chèn cùng unit/provenance. Không nhân rate theo quantity/nights hoặc tính tổng phụ thu. C09: policy/payment theo approved revisions, không phân tích hợp đồng; missing context block.
- C12: template engine SPEC-06; render subject, bảng CFM, điều khoản/chữ ký; giá phòng là giá nhân viên nhập trực tiếp, phụ thu là đơn giá theo unit lấy từ catalog đã duyệt. BRT chỉ nhận diện, validate, chuẩn hóa định dạng và chèn dữ liệu; không phải booking/pricing engine. Không tính giá phòng, tổng room rate/booking/phụ thu, thuế/VAT, chiết khấu hoặc công nợ; không nhân đơn giá với số đêm/số lượng. Không tự tạo giá, confirmation number, pax hoặc field còn thiếu; `nights` chỉ là chênh lệch ngày hợp lệ, không dùng để tính tiền. C13: backend validate độc lập với parser; validate `roomRateVnd` là giá staff nhập (hoặc đã parse và staff xác nhận), nhưng không lookup/ghi đè từ catalog. Bỏ qua hoặc reject giá dịch vụ, label và revision do client gửi; resolve dịch vụ canonical và đơn giá từ catalog server-side. C14: preview/edit chỉ memory; nếu sửa field booking sau generate thì invalidate preview và yêu cầu generate lại; edit text thủ công đánh dấu modified, không ghi vào KB.
- API `POST /api/cfm/generate` body `{propertyId,locale,asOf,booking:{guestName,checkIn,checkOut,roomCode,roomCount?,roomRateVnd,services:[{code,quantity?}],confirmationNo?,pax?,totalAmountManual?,invoiceInfo?},context:{...}}`. `roomRateVnd` là giá phòng nhân viên nhập, không phải giá lấy từ catalog. `totalAmountManual` chỉ nhận giá trị nhân viên nhập trực tiếp nếu template đã duyệt yêu cầu; giá trị được validate/chuẩn hóa định dạng, giữ nguyên giá trị số rồi chèn, không được tính ra. Nếu thiếu giá trị tiền bắt buộc, trả `missingFields` và `ready:false`. Return `{subject,html,text,missingFields,warnings,revisions,ready}`. Revisions informational; không nhận bank account hoặc giá phụ thu từ booking input. Nếu approval đổi giữa parse/generate thì dùng bản hợp lệ hiện tại, show revision/version để review. Max 32 KiB request, validation như SPEC-08.
- Nếu template yêu cầu optional field thì UI đánh dấu bắt buộc trước copy; không để placeholder trống bị hiểu là đã xác nhận. Không export DOCX/PDF v1.
- Nếu chưa có property/catalog/template/policy active được duyệt cho property và locale đang chọn, UI hiển thị empty/unconfigured state, không tạo option, rate, template hoặc preview thay thế; chặn generate và copy. API generation trả blocking issue với `ready=false`, kể cả khi được gọi trực tiếp.
### Nghiệm thu
Tạo đầy đủ CFM theo 4 variants, không lấy giá phòng từ hệ thống và không tính bất kỳ khoản tiền nào. Parser/generator không suy diễn hay tự tạo dữ liệu thiếu; đơn giá phụ thu và nguồn hiệu lực rõ để nhân viên kiểm tra. Tên khách và preview không tồn tại sau reload.

### Definition of done
- Implement code + migration/contracts/UI liên quan đúng phạm vi; cập nhật README dev nếu có thay đổi thao tác.
- Chạy TEST-09, ghi evidence từng case và blocker; không đánh dấu manual/production PASS khi chưa thử thực tế.
- Không regress SPEC đã hoàn thành; không commit secret, PII, bank data hoặc generated guest documents.
