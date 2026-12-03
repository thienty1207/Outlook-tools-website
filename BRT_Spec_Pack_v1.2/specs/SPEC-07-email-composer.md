# SPEC-07 — Smart Email Composer

**Project:** BRT v1.2 · **Status:** Implemented; automated TEST-07 scope accepted; downstream release gates remain deferred
**Dependencies:** 03, 04, 05, 06  
**Scope:** R01, R02, R03, R04, R05, R06, R07, R08, R09, R11, R12 (R10 ở SPEC-10)  
**Test contract:** [TEST-07](../tests/TEST-07-email-composer.md)

Đọc [README](../README.md) trước. Các quyết định chi tiết trong SPEC là đề xuất kỹ thuật cho agent, không phải chính sách khách sạn đã duyệt. Không tự mở rộng scope hoặc bypass release gates.

**Quy tắc production/test:** Production composer chỉ đọc topic, policy, template và giá trị nguồn đã được owner duyệt; thiếu nguồn thì block generation, không fallback. TEST-07 có thể dùng synthetic topic/template/value fixtures trong môi trường cô lập, tự cleanup, không dùng PII và không đưa fixtures vào production UI/release.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Svelte/Hono/Fuse.js là dependencies repo, Bun host chỉ là runtime. Không cần AI API hoặc Redis/cache service; tests có thể dùng synthetic topic/template fixtures trong môi trường cô lập, còn production chỉ đọc nội dung được duyệt.

### User flow
Đọc email Outlook bên ngoài BRT -> chọn property/locale -> nhập từ khóa -> autocomplete topic -> chọn nhiều topic -> nhập biến/điều kiện -> Generate -> preview/edit -> copy (SPEC-10) -> tự gửi Outlook.
### Functional requirements
- R01/R02: query và autocomplete qua KB search, keyboard up/down/enter, debounce 200ms (đề xuất); hiển thị alias/label lấy từ KB, không tự chọn fuzzy. R03: dedupe theo canonical topic key, giữ thứ tự người dùng chọn, conflict giữa policy chặn và chỉ rõ topic. R04: render greeting, đoạn approved, closing; subject nếu mẫu có.
- R05: dynamic fields do topic schema định nghĩa, ví dụ số lượng/số đêm, giá bổ sung nhân viên nhập chỉ khi được policy cho phép; không tự suy diễn. R06: policy evaluation server-side, thiếu context/expired/ambiguous -> blocking errors. R07: EN/VI; không tự dịch. R08/R09: edit preview body/subject bằng editor an toàn; thay đổi editor chỉ trong memory; không tự ghi KB. Nếu property, locale, topic, booking/context hoặc dịch vụ đổi khi request Generate còn đang chạy, bỏ response cũ và không khôi phục preview thuộc input trước đó. R11: signature của user. R12: favorites lưu label + topic IDs + locale/property, không lưu nội dung thư hay tên khách; resolve revisions lại khi dùng.
- Nếu property/locale chưa có topic, policy, nội dung hoặc template active đã duyệt, hiển thị empty/unconfigured state, không tạo lựa chọn/nội dung thay thế; disable Generate và Copy. API không tạo draft fallback và phải trả blocking issue với `ready=false`.
- API `POST /api/email/generate` body `{propertyId, locale, asOf, topicKeys: string[], variables: object, guestName?: string}`; max 20 topics, 200 chars/name, 32 KiB JSON; unknown variables reject hoặc ignore theo contract thống nhất (đề xuất reject). Return standard envelope draft `{subject,html,text,missingFields,warnings,revisions,ready}`. 422 nếu thiếu bắt buộc/unknown/conflict/unconfigured; không copy khi ready=false. UI giữ input khi lỗi.
- Favorites `GET/POST /api/me/favorites`, `DELETE /api/me/favorites/:id`; ownership server-side. Không tự gửi mail, không đọc mailbox. Không lưu input/preview trong browser localStorage/sessionStorage hoặc analytics.
- SPEC-03 đã test ownership middleware độc lập. Favorites là dữ liệu riêng của user; SPEC-07 endpoint lấy owner từ session, dùng `allowAdmin: false` và kiểm tra owner-scope lại trong SQL. TEST-07 T07-06 xác minh user/editor/admin không truy cập chéo; integration gate từ SPEC-03 đã đóng.
- Composer chỉ chèn nội dung và giá trị đã duyệt hoặc do nhân viên nhập rõ ràng. Không tính bất kỳ giá phòng, tổng booking/phụ thu, thuế/VAT, chiết khấu hoặc công nợ nào; giá/biến còn thiếu phải báo rõ, không tự suy diễn hay điền.
### Nghiệm thu
Từ keyword -> email đầy đủ nội dung duyệt; không có duplicate đoạn, giá sai hoặc nội dung từ AI. User chỉnh được và thấy rõ ngôn ngữ/property; copy theo SPEC-10.

### Definition of done
- Implement code + migration/contracts/UI liên quan đúng phạm vi; cập nhật README dev nếu có thay đổi thao tác.
- Chạy TEST-07, ghi evidence từng case và blocker; không đánh dấu manual/production PASS khi chưa thử thực tế.
- Không regress SPEC đã hoàn thành; không commit secret, PII, bank data hoặc generated guest documents.

### Acceptance record

- TEST-07 T07-01–T07-08: **PASS** trong unit, isolated PostgreSQL/API, built-server và Playwright suites. Detailed results: [TEST-07](../tests/TEST-07-email-composer.md) and [execution evidence](../../docs/execution/SPEC-07-2026-12-01.md).
- **Update 2026-12-02:** `Final Confirmation Templates.docx` is the current user-selected source for Resort/Villa × VI/EN and supersedes the four earlier separate forms. The prior sanitized preview pack is historical and does not satisfy current T06-07 runtime comparison or Reservation approval. Keep the source DOCX local and private; the four approved template rows still need to be configured through the application workflow. SPEC-09/10/11/13 gates remain with their owning stages.
- No production content approval, Outlook copy/send integration, production database or deployment is claimed by this acceptance.
