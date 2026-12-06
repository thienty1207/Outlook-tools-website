# SPEC-10 — Giao diện nghiệp vụ và clipboard Outlook

**Project:** BRT v1.2 · **Status:** PASS — T10-01–06 implementation and checks pass, including T10-05 in New Outlook for Windows; Windows test cleanup is complete. See the [2026-12-06 execution record](../../docs/execution/SPEC-10-2026-12-06-windows-outlook.md).

**Dependencies:** 06, 07, 09  
**Scope:** R10, C15  
**Test contract:** [TEST-10](../tests/TEST-10-workspace-clipboard.md)

Đọc [README](../README.md) trước. Các quyết định chi tiết trong SPEC là đề xuất kỹ thuật cho agent, không phải chính sách khách sạn đã duyệt. Không tự mở rộng scope hoặc bypass release gates.

**Quy tắc production/test:** Production clipboard chỉ nhận nội dung từ nguồn đã được owner duyệt. TEST-10 có thể dùng synthetic payload fixtures trong môi trường cô lập để kiểm tra Clipboard API thật của browser; không dùng PII và không đưa fixture output vào production/release.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Ubuntu GNOME và browser local chỉ hỗ trợ dev/E2E; Outlook rich clipboard phải test trên Windows/Outlook mục tiêu. Playwright package/browser chưa được bootstrap; cài phần thiếu sau khi kiểm tra. Secure context localhost/HTTPS.

### UI and clipboard
- SPA routes `/login`, `/`, `/email`, `/cfm`, `/settings`, `/admin/*`; desktop-first 1366x768, responsive 390px; keyboard focus/labels, clear loading/empty/error states. Dashboard có lối vào Email Composer và Quick CFM, không invent KPI/booking history. Email/CFM hiển thị property, language và date/variant đang chọn ngay dưới page heading; `/settings` hiện empty/unconfigured state cho đến SPEC-11. User menu có logout. Form + preview 2 panes trên desktop, stack trên mobile. UI dùng Svelte 5/shadcn-svelte/Tailwind, không duplicate state.
- R10/C15: Email Composer và Quick CFM copy subject riêng và toàn bộ body; Clipboard API `navigator.clipboard.write` với `ClipboardItem` text/html + text/plain, trực tiếp từ click user, secure context HTTPS. Fallback `writeText` (plain) khi browser không hỗ trợ/permission denied, nếu không được thì chọn nội dung thủ công. Hiển thị rõ copy HTML vs plain, chỉ success sau Promise resolve. Không đọc clipboard nền, không lưu clipboard history.
- HTML từ template đã sanitize phía server; nếu nhân viên sửa body dạng plain text, BRT escape markup thành text trước khi tạo HTML clipboard và giữ line breaks. Không diễn giải markup người dùng, không CSS external. Preview dùng renderer an toàn. Copy disabled khi preview chưa ready hoặc đã stale.
- Acceptance Outlook thực tế: classic Outlook Windows và Outlook mới nếu môi trường dùng; paste ở chế độ HTML, kiểm tra bảng, accent, chữ ký, dòng điều khoản. Nếu paste plain hoặc mất table, đánh dấu limitation, không cam kết HTML tương thích mọi version. Không có Outlook API/plugin.

### Definition of done
- Implement code + migration/contracts/UI liên quan đúng phạm vi; cập nhật README dev nếu có thay đổi thao tác.
- Bỏ generation response cũ nếu người dùng đổi booking/context khi Generate đang chạy, để preview và clipboard không trở lại với thông tin cũ.
- Chạy TEST-10, ghi evidence từng case và blocker; T10-05 là gate manual trên Windows/Outlook, không đánh dấu PASS khi chưa thử thực tế.
- Không regress SPEC đã hoàn thành; không commit secret, PII, bank data hoặc generated guest documents.

### Ảnh hưởng tới nghiệm thu downstream
- Browser Clipboard API tests verify only Chromium behavior. They do not close Windows/Outlook paste compatibility.
- SPEC-12 T12-06 clipboard/privacy acceptance and SPEC-13 T13-09 production release approval remain DEFERRED until the remaining owner/proxy/backup reviews are complete. T10-05 has passed on New Outlook for Windows and local test-artifact cleanup is complete.
