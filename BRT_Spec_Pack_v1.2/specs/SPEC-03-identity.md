# SPEC-03 — Đăng nhập, session và RBAC

**Project:** BRT v1.2 · **Status:** Accepted for SPEC-03 scope — 01/12/2026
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

- Better Auth dùng adapter PostgreSQL/Drizzle. Session cookie production là Secure, HttpOnly, SameSite=Lax; sign-out, role change, disable và password reset revoke session. Public self-registration bị tắt. CLI bootstrap dùng email/name/password do operator nhập; thành công một lần khi user table rỗng, khóa advisory bảo vệ concurrent call, không có account hoặc password mặc định. Test dùng synthetic accounts chỉ trong isolated PostgreSQL test database.
- `GET /api/me` trả id/displayName/role. Một middleware session duy nhất áp dụng cho API endpoint đã đăng ký và protected namespace KB/CFM; reusable role/ownership guards đọc role từ server-side session. Không tin role/owner do frontend gửi và không dựa vào việc ẩn nút UI.
- Login được giới hạn mặc định 5 attempt/account và 60 attempt/client address trong 15 phút. Mỗi request cập nhật peer budget trước khi đọc body. Body sign-in tối đa 16 KiB; peer quá ngưỡng bị từ chối trước khi đọc body hoặc tạo account-scope row khác. Khoá limit là HMAC, không lưu email/IP thô. Login errors không phân biệt account có tồn tại hay không. Mọi API mutation yêu cầu exact configured `Origin`, kể cả auth mutation.
- Mặc định client address là IP peer trực tiếp. Production bắt buộc khai báo `TRUSTED_PROXY_ADDRESSES` là danh sách IP socket chính xác của ingress proxy; chỉ khi peer khớp danh sách mới nhận đúng một IPv4/IPv6 literal từ `CF-Connecting-IP`. Nếu socket hoặc header thiếu/sai thì login trả 503, không fallback về IP proxy dùng chung. Không đọc `X-Forwarded-For`. Operator phải xác nhận app không thể bị gọi ngoài proxy và proxy ghi đè/kiểm chứng header; xác minh mạng thật thuộc T13-03.
- Login/logout public flow, nội dung nghiệp vụ gated. Password hashing dùng Better Auth. Admin có thể tạo/list account, đổi role, disable/enable và reset password; thay đổi account/session/audit được thực hiện bằng database transaction. Không gửi email reset tự động trong v1.
### Nghiệm thu
Mọi endpoint có policy rõ; user không đọc draft hoặc thay giá/ngân hàng; session bị vô hiệu sau disable/revoke. Audit không lộ dữ liệu nhạy cảm.

### Definition of done
- Implement code + migration/contracts/UI liên quan đúng phạm vi; cập nhật README dev nếu có thay đổi thao tác.
- Chạy TEST-03, ghi evidence từng case và blocker; không đánh dấu manual/production PASS khi chưa thử thực tế.
- Không regress SPEC đã hoàn thành; không commit secret, PII, bank data hoặc generated guest documents.

### Implementation and acceptance — 01/12/2026

- Better Auth is mounted at `/api/auth/*` over the PostgreSQL Drizzle adapter. Public sign-up is disabled. Anonymous registered protected endpoints return 401; insufficient role/owner returns 403; auth/repository failures fail closed with generic 503. Unknown API paths preserve the SPEC-01 404 contract.
- `GET /api/me` returns the server-validated id, display name and database role. Registered API endpoints use the same session middleware. Role middleware covers user/editor/admin, and ownership middleware resolves owner IDs server-side with optional explicit admin review bypass.
- Initial admin provisioning is an interactive CLI with hidden password confirmation, a minimum 16-character password, an advisory lock and a user-table-empty check. There are no default accounts/passwords or production seeds.
- Admin endpoints create/list accounts, change role, disable/enable accounts and reset passwords. Account and session updates plus allowlisted audit metadata are transactional. Role/disable/password changes revoke all target sessions; self-demotion and self-disable are rejected.
- PostgreSQL login throttling defaults to five attempts per normalized account and 60 per client address within 15 minutes. The peer is checked before reading a sign-in body; the parser stops at 16 KiB. Production requires exact ingress peer IPs in `TRUSTED_PROXY_ADDRESSES`; `CF-Connecting-IP` is trusted only from those peers, while `X-Forwarded-For` is ignored. Missing/malformed proxy or socket identity fails closed with a generic 503 before rate-limit state is touched. HMAC scope hashes are stored instead of raw email/IP. Failed known/unknown account response bodies are equal. Exact configured Origin is checked on POST/PUT/PATCH/DELETE API requests.
- Browser UI implements real sign-in/sign-out, session loading/error states, empty workspace, role-aware navigation, protected workspace/admin route handling, and admin account operations. The admin route checks role before loading account data; API RBAC remains authoritative.
- Login `next` destinations are resolved against the current app origin; cross-origin targets, including encoded-backslash URL forms, fall back to `/`.
- Full TEST-03 acceptance evidence and the operator's local initial-admin/login procedure are in [TEST-03](../tests/TEST-03-identity.md) and [execution evidence](../../docs/execution/SPEC-03-2026-12-01.md). SPEC-03's role/ownership middleware was tested independently; the owning endpoint gates have since been exercised in TEST-04, TEST-06 and TEST-07. Production proxy routing remains deferred to SPEC-13.
