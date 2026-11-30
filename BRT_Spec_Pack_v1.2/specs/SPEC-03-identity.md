# SPEC-03 — Đăng nhập, session và RBAC

**Project:** BRT v1.2 · **Status:** In progress — initial Better Auth/API identity slice implemented 30/11/2026
**Dependencies:** 01, 02  
**Scope:** S15 (quyền); yêu cầu public bổ sung  
**Test contract:** [TEST-03](../tests/TEST-03-identity.md)

Đọc [README](../README.md) trước. Các quyết định chi tiết trong SPEC là đề xuất kỹ thuật cho agent, không phải chính sách khách sạn đã duyệt. Không tự mở rộng scope hoặc bypass release gates.

**Quy tắc production/test:** Production không có demo accounts và user chỉ được provision theo quy trình admin đã duyệt. TEST-03 được dùng synthetic test accounts trong PostgreSQL test environment cô lập, tự cleanup, không dùng PII và không được đưa vào production migrations/seeds/UI/release artifacts; xem [chính sách dự án](../README.md#no-mock-business-data).

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Better Auth là dependency repo, không phải Ubuntu service; không dùng Active Directory. PostgreSQL private, secrets do owner cấp. UFW/SSH không thay thế session/RBAC, không mở port để test.

### Role matrix (đề xuất kỹ thuật)
| Action | user | editor | admin |
|---|---|---|---|
| Dùng composer/CFM, đọc approved cần thiết | Có | Có | Có |
| Quản lý signature/favorite của mình | Có | Có | Có |
| Tạo/sửa draft KB/giá/mẫu | Không | Có | Có |
| Approve/retire/publish, sửa payment profile | Không | Không | Có |
| Export/import, quản lý user/role | Không | Không | Có |

- Better Auth (adapter PostgreSQL/Drizzle được kiểm chứng), session cookie Secure trên HTTPS, HttpOnly, SameSite=Lax hoặc stricter, session rotation sau login, revoke khi logout/disable/role change. Không public self-registration; admin provision production users, bootstrap one-time qua CLI/env không có mật khẩu mặc định. Kiểm thử có thể dùng synthetic accounts chỉ trong isolated test database; không dùng PII/dữ liệu nhạy cảm thật hoặc chia sẻ production admin credential.
- `GET /api/me` trả id/displayName/role; auth routes do thư viện sở hữu. Backend kiểm tra session + role + ownership trên mọi protected route, không tin role do frontend gửi. Không dựa vào việc ẩn nút UI.
- Rate limit login theo IP đáng tin cậy và account (đề xuất 5 failed/15 phút, configurable; tránh lockout toàn cục), generic lỗi login; ghi audit metadata không password/token. CSRF/Origin check mọi mutation kể cả generate; API JSON only, same origin, không CORS wildcard.
- Landing/login public, nội dung nghiệp vụ gated. Password hashing dùng thư viện auth, không tự triển khai. Reset/disable do admin với quy trình an toàn; không cần gửi email tự động trong v1.
### Nghiệm thu
Mọi endpoint có policy rõ; user không đọc draft hoặc thay giá/ngân hàng; session bị vô hiệu sau disable/revoke. Audit không lộ dữ liệu nhạy cảm.

### Definition of done
- Implement code + migration/contracts/UI liên quan đúng phạm vi; cập nhật README dev nếu có thay đổi thao tác.
- Chạy TEST-03, ghi evidence từng case và blocker; không đánh dấu manual/production PASS khi chưa thử thực tế.
- Không regress SPEC đã hoàn thành; không commit secret, PII, bank data hoặc generated guest documents.

### Implementation started 30/11/2026

- Better Auth is mounted at `/api/auth/*` over the existing PostgreSQL Drizzle adapter. Email/password sign-in is enabled and public sign-up is disabled. Trusted origin comes from validated `APP_ORIGIN`; session cookies are configured HttpOnly and SameSite=Lax, with Secure enabled in production.
- `GET /api/me` returns the server-validated session user's id, display name, and database role. Anonymous `/api/me`, `/api/kb`, `/api/cfm`, and descendant API requests are rejected; missing auth configuration fails closed.
- T03-01 and the login/logout path of T03-04 have executable isolated-PostgreSQL tests and pass. The suite provisions only a synthetic test account and cleans its user/account/session rows. This is a partial implementation; role authorization, admin provisioning, disable/role-change lifecycle, throttling/CSRF, and UI/accessibility remain in SPEC-03 scope and are not accepted yet.
