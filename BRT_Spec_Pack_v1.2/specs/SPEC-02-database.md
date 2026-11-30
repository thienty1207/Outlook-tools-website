# SPEC-02 — Schema và migration (không seed dữ liệu)

**Project:** BRT v1.2 · **Status:** Ready for implementation planning (not implemented)  
**Dependencies:** 01  
**Scope:** Hạ tầng dữ liệu cho S01–S15, R01–R12, C01–C15 (không phải owner chức năng)  
**Test contract:** [TEST-02](../tests/TEST-02-database.md)

Đọc [README](../README.md) trước. Các quyết định chi tiết trong SPEC là đề xuất kỹ thuật cho agent, không phải chính sách khách sạn đã duyệt. Không tự mở rộng scope hoặc bypass release gates.

**Quy tắc dữ liệu:** Tuân thủ [chính sách dữ liệu toàn dự án](../README.md#no-mock-business-data); migration chỉ tạo/cập nhật schema, database mới để trống và không có seed/demo records. Migration nâng cấp không được tạo business rows giả và phải giữ nguyên business rows hiện có đã được duyệt.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Dùng PostgreSQL Compose shared production với brt_db và role riêng, dev/test PostgreSQL cô lập; không coi DBeaver là server DB, không cài PostgreSQL host hoặc publish 5432. Kiểm tra volume/disk 75 GB và Bun SQL adapter; chạy pg tools trong container phù hợp.

### Schema đề xuất (tên có thể khác nếu cập nhật contract và migration)
| Entity | Fields / constraints chính |
|---|---|
| properties | id UUID, code unique (RESORT/VILLA), name, active |
| room_types | id, property_id FK, code normalized, display_name_vi/en, active; unique(property_id, code) |
| service_codes | id, property_id FK, code, label_vi/en, active; unique(property_id, code) |
| aliases | id, property_id, target_type, target_id (FK thực hoặc bảng alias tách theo loại), normalized_alias; không tự chọn khi alias trùng nhiều target |
| content_revisions | id, property_id, topic_key, locale, type INFO/POLICY, body, conditions JSON validated, effective_from/to DATE, status, revision, approved_by/at |
| service_rate_revisions | id, service_id FK, amount_vnd BIGINT >=0, unit (PER_NIGHT/PER_PERSON/PER_STAY theo dữ liệu duyệt), included_text, effective_from/to, status, revision, approved_by/at |
| templates | id, property_id nullable chỉ khi dùng chung rõ ràng, kind EMAIL/CFM, locale, revision, status, subject_template, body_template, required_fields JSON, approved_by/at |
| payment_profiles | id, property_id, locale, version, approved payment fields, status, effective dates; hạn chế quyền đọc/sửa |
| signatures | id, user_id FK unique, display_name, title, phone/email nếu được duyệt, body |
| favorites | id, user_id FK, property_id, locale, label, topic_keys JSON validated |
| audit_events | id, actor_id, action, entity_type, entity_id, revision, occurred_at, outcome; metadata allowlist, không payload booking |
| auth tables | theo schema thư viện đã kiểm chứng, users role, account/session; không plaintext password |

- Mọi revision nghiệp vụ đã approve bất biến; sửa tạo revision draft. Status DRAFT/APPROVED/RETIRED; effective window `[from,to)`; from bắt buộc đối với giá/chính sách/payment; to null = không giới hạn. Không overlap các revision APPROVED của cùng logical key/property/locale. Enforce bằng transaction + lock hoặc exclusion constraint có test concurrency. Không cascade delete bản được duyệt; deactivate code thay vì xóa lịch sử.
- PostgreSQL DATE cho ngày ở/hiệu lực, timestamptz cho audit; serialize ISO; VND integer không float; BigInt serialize string qua API nếu cần, validate max 1e12 VND (giới hạn kỹ thuật đề xuất).
- Không tạo bảng bookings/guests/generated_emails hoặc derived booking amounts; không lưu input CFM, preview, clipboard hay tên khách. Giá dịch vụ trong catalog là đơn giá nguồn đã duyệt, không lưu số tiền tổng được tính từ đơn giá, số lượng hoặc số đêm. UUID IDs không phải quyền truy cập.
- Migrations versioned và schema-only, không auto push schema lên production; role app không superuser, migration role riêng; production shared instance phải hạn chế CONNECT/schema CREATE và không cấp quyền database của app khác. Upgrade migration không insert, rewrite hoặc xóa business values đã được duyệt; nếu thay đổi cấu trúc cần chuyển đổi dữ liệu, phải bảo toàn nguyên giá trị và có rollback/acceptance gate. Không tạo seeder, fixture loader hay lệnh nạp business records. Index cho property/code, revisions effective/status, aliases, user favorites.
### Nghiệm thu
DB fresh install migrate được và các bảng nghiệp vụ vẫn rỗng sau migrate; chạy lại migration không thêm business rows. Upgrade migration bảo toàn các business rows đã được duyệt và không thêm dữ liệu nghiệp vụ giả; nếu thiếu nguồn thật được duyệt để kiểm tra preservation thì case đó BLOCKED. Migration lỗi không để schema nửa chừng; export/restore được test với SPEC-13 bằng nguồn thật được owner duyệt hoặc ghi BLOCKED. Không chuyển SQLite hay dùng DB mock thay PostgreSQL trong integration test.

### Definition of done
- Implement code + migration/contracts/UI liên quan đúng phạm vi; cập nhật README dev nếu có thay đổi thao tác.
- Chạy TEST-02, ghi evidence từng case và blocker; không đánh dấu manual/production PASS khi chưa thử thực tế.
- Không regress SPEC đã hoàn thành; không commit secret, PII, bank data hoặc generated guest documents.
