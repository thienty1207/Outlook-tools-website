# TEST-10 — Giao diện nghiệp vụ và clipboard Outlook

**Linked spec:** [SPEC-10](../specs/SPEC-10-workspace-clipboard.md)  
**Status:** PASS — T10-01–06 checks pass, including the Windows New Outlook paste. The draft is absent; the app, browser, and PostgreSQL 16 server are stopped; session credentials are cleared; and the exact temporary PostgreSQL test-artifact paths were verified absent after cleanup. See [Windows execution evidence](../../docs/execution/SPEC-10-2026-12-06-windows-outlook.md).

**Dependencies:** 06, 07, 09
**Test fixtures:** Synthetic business fixtures and test accounts are allowed only in isolated test environments. Database integration tests use real PostgreSQL; fixture rows are automatically cleaned. Never use real customer, personal, payment, or other sensitive data as test input. Test records must not enter production migrations/seeds, production UI, or release artifacts. Synthetic fixtures verify technical behavior; they do not certify owner approval of production business content.

**Host baseline (verified 02/12/2026):** Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle. Bun 1.4.5, Playwright 1.65.0, Chromium headless, Docker 29.10.1, and PostgreSQL 16 were available and reused. Browser E2E ran on `http://127.0.0.1:4179` (secure-context localhost), using a disposable loopback-only PostgreSQL container with tmpfs storage. Local Chromium does not substitute for Windows/Outlook acceptance; T10-05 remains a manual gate on the intended Outlook client.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Synthetic business fixtures và test accounts chỉ được tạo trong isolated test environment; database tests dùng PostgreSQL thật và tự cleanup; không dùng customer/PII/payment data thật hoặc để test rows vào production/release artifacts. Payload validation/security chỉ là test kỹ thuật, không phải business record và không được persist.
- UNIT: Bun Test cho logic thuần. INT: Bun Test + Hono request + PostgreSQL test database cô lập; test-only fixtures được phép và phải tự cleanup, tuyệt đối không chạy trên production/shared DB. E2E có thể dùng synthetic test accounts trong môi trường cô lập. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: ghi kết quả thực tế, không fake pass; synthetic fixtures không thay thế production/release approval.
- Executable E2E coverage lives in `tests/e2e/quick-cfm.spec.ts` and `tests/e2e/email-composer.spec.ts`; the feature is client-side and required no new API/database endpoint or migration. No synthetic fixture is included in production artifacts.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T10-01 | E2E | Dùng Clipboard API thật của browser với synthetic generated test content | Cả hai MIME chứa đúng nội dung mới nhất; success chỉ sau resolve; fixture chỉ tồn tại trong isolated test. Không mock Clipboard API. |
| T10-02 | E2E | Clipboard write reject hoặc không hỗ trợ ClipboardItem | Fallback plain, thông báo đúng; nếu cả hai fail hiển thị manual. |
| T10-03 | E2E | Generate có missingFields; sửa booking sau generate; đổi guest/context khi Generate request còn chờ | Copy disabled; preview response cũ không được hiện lại, không copy stale. |
| T10-04 | E2E | Desktop 1366x768, mobile 390px, Tab từ preview body qua subject/body copy, active property/language scope | Không overflow ngang ngoài vùng table cho phép; Tab đi đúng thứ tự, labels và scope hiện rõ. |
| T10-05 | MANUAL | Paste CFM table + tiếng Việt + signature vào Outlook Windows được dùng | Bảng và chữ đúng; ghi rõ client/version, paste mode và khác biệt. |
| T10-06 | SEC | Preview/edit có script/handler/remote image | Không chạy JS/gọi remote resource; clipboard HTML sanitize. |

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.

**Supplementary Outlook Web/Linux check (2026-12-05):** PASS for Outlook Web only; see [execution evidence](../../docs/execution/SPEC-10-2026-12-05-outlook-web-linux.md). The separate Windows T10-05 gate passed on 2026-12-06; see [Windows evidence](../../docs/execution/SPEC-10-2026-12-06-windows-outlook.md).

**Downstream impact:** Windows T10-05 passed. T12-06 clipboard/privacy acceptance and SPEC-13 production release T13-09 remain DEFERRED until the remaining owner/proxy/backup gates are complete.

## Kết quả chạy 02/12/2026 và Windows follow-up 06/12/2026

| ID | Result | Evidence |
|---|---|---|
| T10-01 | PASS | Playwright dùng Clipboard API thật trên localhost: CFM và Email ghi đúng `text/html` + `text/plain`; subject được copy riêng bằng `writeText`; nội dung sửa mới nhất và tiếng Việt được giữ. Trên Windows, assertion chuẩn hóa CRLF/CR thành LF trước khi so sánh text/plain với preview. Targeted Email composer và full browser suite 36/36 pass. |
| T10-02 | PASS | Xóa hỗ trợ `ClipboardItem` trong browser context để đi qua `writeText` thật; test Chrome permission deny cho cả hai write paths xác nhận manual-selection fallback và thông báo rõ ràng. |
| T10-03 | PASS | CFM template fixture có required `totalAmountManual` bị thiếu làm cả nút copy subject/body disabled; đổi booking detail sau generate làm preview CFM/Email stale. Response Email được giữ lại trong test, sau khi đổi guest thì response cũ không khôi phục subject/body preview hoặc copy controls. |
| T10-04 | PASS | Playwright xác nhận CFM layout không tràn ở 1366×768 và 390×844; Email preview đã sẵn sàng không tràn ở 390px. Dùng Tab thật từ preview body tới Copy subject rồi Copy body trên cả hai trang; property, language, date/variant scope hiển thị trên page heading. |
| T10-05 | PASS | New Outlook for Windows 1.2026.1026.100 rendered the copied CFM as rich HTML: aligned table rows/columns, Vietnamese text, policy, and synthetic signature were visible. The subject matched, To was empty, and nothing was sent. The exact test draft is absent from Drafts. App and PostgreSQL test server are stopped, and temporary test files were removed and verified absent. See [Windows Outlook evidence](../../docs/execution/SPEC-10-2026-12-06-windows-outlook.md). |
| T10-06 | PASS | Synthetic template chứa script, event handler và remote image được sanitizer phía server loại bỏ; markup do người dùng sửa được escape trong rich clipboard; browser không chạy script hoặc gửi request tới remote test URL. |

Full suite/tool output from the prior regression: [2026-12-02 execution evidence](../../docs/execution/SPEC-10-2026-12-02.md). Windows paste and clipboard normalization evidence: [2026-12-06 execution record](../../docs/execution/SPEC-10-2026-12-06-windows-outlook.md). T10-05 verifies New Outlook build 1.2026.1026.100 with one synthetic sample; it does not certify other Outlook clients or versions.
