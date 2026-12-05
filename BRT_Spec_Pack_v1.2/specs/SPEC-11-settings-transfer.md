# SPEC-11 — Settings, import/export nghiệp vụ và audit

**Project:** BRT v1.2 · **Status:** Implemented; automated TEST-11 T11-01–T11-06 PASS on isolated PostgreSQL and browser tests; production configuration remains owner-controlled
**Dependencies:** 03, 04, 05, 06  
**Scope:** S08, S15 (cùng SPEC-03/12)  
**Test contract:** [TEST-11](../tests/TEST-11-settings-transfer.md)

Đọc [README](../README.md) trước. Các quyết định chi tiết trong SPEC là đề xuất kỹ thuật cho agent, không phải chính sách khách sạn đã duyệt. Không tự mở rộng scope hoặc bypass release gates.

**Quy tắc production/test:** Production import/export chỉ chạy trên cấu hình thật đã được owner duyệt, trong môi trường được phép. TEST-11 có thể dùng synthetic configuration fixtures trong môi trường cô lập, tự cleanup, không dùng PII/payment thật và không đưa fixtures vào production/release.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Restic/rsync là host tools dự kiến, không có backup target/schedule. Export nghiệp vụ không thay thế backup PostgreSQL; không sao lưu vào cùng SSD như bản duy nhất.

### Functional requirements
- S08: admin export/import kho thông tin (rooms/services/aliases/policies/templates/rates, payment metadata chỉ khi môi trường được phê duyệt và có explicit scope; default exclude payment và signatures). JSON schema versioned `schemaVersion`, `exportedAt`, `properties`, `records`; không guest history, auth users/password/session/secrets, audit payload. File export download no-store, không lưu server artifact mặc định.
- `GET /api/admin/export`, `POST /api/admin/import/validate`, `POST /api/admin/import/apply` với payload max 5 MiB (đề xuất). Validate strict fields, references, revision conflicts, properties, effective windows; dry-run trả summary counts + errors, không echo private content; apply validate lại trong transaction, require admin + explicit confirm, không overwrite approved hoặc promote imported drafts tự động. Import tạo draft; idempotence theo external ID/version hoặc report duplicates; test transaction rollback.
- S15: audit admin changes (actor, entity, revision, outcome, timestamp), no guest input/body/bank values; read restricted admin; retention đề xuất 90 ngày cho metadata, cần owner duyệt. UI settings có locale/property preference (không PII), signature/favorites quản lý cá nhân theo SPEC-06/07.
### Nghiệm thu
Import lỗi không thay đổi DB; export không có thông tin khách, secret, bank profile mặc định. Import không bypass approval; audit ghi đủ metadata.

### Definition of done
- Implement code + migration/contracts/UI liên quan đúng phạm vi; cập nhật README dev nếu có thay đổi thao tác.
- Chạy TEST-11, ghi evidence từng case và blocker; không đánh dấu manual/production PASS khi chưa thử thực tế.
- Không regress SPEC đã hoàn thành; không commit secret, PII, bank data hoặc generated guest documents.

### Dependency note
- Import/export may round-trip configured room/service codes and aliases; it does not validate Reservation shorthand or close the SPEC-08 operational gate.
- SPEC-10 T10-05 is outside the settings-transfer test surface and remains NOT RUN; no SPEC-11 result is evidence of Windows/Outlook compatibility or production approval.
