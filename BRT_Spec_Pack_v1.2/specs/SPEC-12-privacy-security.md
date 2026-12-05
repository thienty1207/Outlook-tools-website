# SPEC-12 — An toàn dữ liệu và production hardening

**Project:** BRT v1.2 · **Status:** Implemented; local automated checks pass for the executed scope; overall production acceptance is PARTIAL with T12-06 deferred, including SPEC-10 T10-05
**Dependencies:** 01, 02, 03, 07, 09, 10, 11  
**Scope:** S13, S14, S15 (cross-cutting)  
**Test contract:** [TEST-12](../tests/TEST-12-privacy-security.md)

Đọc [README](../README.md) trước. Các quyết định chi tiết trong SPEC là đề xuất kỹ thuật cho agent, không phải chính sách khách sạn đã duyệt. Không tự mở rộng scope hoặc bypass release gates.

**Quy tắc production/test:** Production không có demo mode/fallback và chỉ xử lý dữ liệu thật sau khi owner duyệt nguồn, môi trường và quyền truy cập. TEST-12 có thể dùng synthetic security/privacy fixtures trong môi trường cô lập; không dùng PII thật, tự cleanup và không phát hành cùng app.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. UFW mặc định không thêm allow rule, Docker published ports có thể bypass; SSH không public, cloudflared chưa cấu hình. Shared Caddy/Tunnel route explicit hostname; deny cross-app DB access, không expose admin/DB, không tự sửa host firewall hay cấp Docker group. Kiểm tra secret/PII và bảo đảm dữ liệu nghiệp vụ không được lưu ngoài chính sách.

### Functional/security requirements
- S13: xử lý trên laptop server riêng; không AI API, Outlook/Opera API, không external analytics/telemetry; không upload nội dung cho dịch vụ khác. Public qua Cloudflare có proxy xử lý HTTP traffic; không tuyên bố end-to-end chỉ ở laptop. Chỉ xử lý dữ liệu thật sau khi owner phê duyệt hạ tầng, vendor/proxy, quyền truy cập, lưu trữ và xử lý. Không tunnel từ mạng công ty khi chưa được phép.
- S14: booking input, guestName, preview/subject, raw request/response, clipboard không persist DB, log, localStorage, sessionStorage, URL query, browser cache/service worker. Không log request bodies, redact Authorization/Cookie, query và error details. Audit allowlist event metadata. Clear UI state logout/reload; không thể đảm bảo clipboard/Outlook/OS history tự xóa — báo người dùng và kiểm tra policy. No-store cho auth và nghiệp vụ, kể cả errors. Playwright trace/video/screenshots không được chứa business records hoặc PII; nếu không thể bảo đảm thì không lưu artefact.
- S15: defense in depth với auth/RBAC, input size limits, per-user generation rate limit 60/minute for CFM and email generation, Origin allowlist + CSRF, CSP self only (không unsafe-eval; style policy tương thích đã test), frame-ancestors none, nosniff, referrer-policy no-referrer, HSTS trên HTTPS sau xác minh. Parameterized queries Drizzle; no arbitrary template execution. Avoid exposing stack trace; standard errors. Secrets bằng env/secret file quyền hạn chế, rotate khi leak; không commit. API no cross-origin wildcard. Trusted proxy headers chỉ tin khi request thực sự qua Cloudflare/tunnel đã giới hạn origin.
- Không có demo mode hoặc fallback business data. Public access không phải anonymous data; landing public, protected tools require auth. Không mở trực tiếp DB, SSH, admin monitoring ra Internet. Review dependencies và scan secrets trước release; ghi risk accepted có owner.
### Nghiệm thu
Threat model tối thiểu: anonymous, malicious logged-in user, XSS/template injection, leaked secret, data retention, origin bypass. Test attack matrix và release gate; không tuyên bố compliance pháp lý khi chưa review.

### Deferred dependency gate
- SPEC-10 T10-05 (paste preview vào Windows/Outlook thật) hiện NOT RUN vì không có phiên Outlook đích trong môi trường kiểm thử. SPEC-12 có thể bắt đầu implementation; phần clipboard compatibility thuộc T12-06 và acceptance/release của SPEC-12 phải giữ DEFERRED cho tới khi có evidence manual T10-05. Không đánh dấu PASS bằng browser clipboard test.
- SPEC-08 remains PARTIAL because Reservation shorthand/delimiter compatibility has not been verified. Security tests using BRT's documented format do not validate handling of Reservation's real pasted input. Keep real-data processing and release blocked until that input format is confirmed.

### Implemented local hardening
- Common responses include `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, self-only CSP, and `Cache-Control: no-store` except successful fingerprinted assets with immutable caching.
- Production HSTS is emitted only when `APP_ENV=production` and the configured origin uses HTTPS; production startup rejects a non-HTTPS origin.
- These are local application checks. They do not prove public-origin isolation, Cloudflare/Caddy behavior, owner approval, production logging configuration, or Outlook clipboard handling.

### Definition of done
- Implement code + migration/contracts/UI liên quan đúng phạm vi; cập nhật README dev nếu có thay đổi thao tác.
- Chạy TEST-12, ghi evidence từng case và blocker; không đánh dấu manual/production PASS khi chưa thử thực tế.
- Không regress SPEC đã hoàn thành; không commit secret, PII, bank data hoặc generated guest documents.
