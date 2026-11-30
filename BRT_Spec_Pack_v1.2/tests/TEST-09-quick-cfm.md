# TEST-09 — Quick CFM Generator và review form

**Linked spec:** [SPEC-09](../specs/SPEC-09-quick-cfm.md)  
**Status:** NOT RUN — đây là test plan cho AI coding agent, chưa phải test code hay kết quả test.  
**Dependencies:** 03, 05, 06, 08
**Test fixtures:** Synthetic business fixtures and test accounts are allowed only in isolated test environments. Database integration tests use real PostgreSQL; fixture rows are automatically cleaned. Never use real customer, personal, payment, or other sensitive data as test input. Test records must not enter production migrations/seeds, production UI, or release artifacts. Synthetic fixtures verify technical behavior; they do not certify owner approval of production business content.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. CFM dùng catalog/template trong PostgreSQL, chạy bằng Bun; không cần Word/PDF server hoặc Outlook API. Không đưa dữ liệu khách thật vào log hoặc test.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Synthetic business fixtures và test accounts chỉ được tạo trong isolated test environment; database tests dùng PostgreSQL thật và tự cleanup; không dùng customer/PII/payment data thật hoặc để test rows vào production/release artifacts. Playwright trace/screenshot/video và automatic page snapshot phải tắt; không dùng screenshot/page-snapshot matchers; assertion/error/report không được chứa giá trị business thật. Payload validation/security chỉ là test kỹ thuật, không phải business record và không được persist.
- UNIT: Bun Test cho logic thuần. INT: Bun Test + Hono request + PostgreSQL test database cô lập; test-only fixtures được phép và phải tự cleanup, tuyệt đối không chạy trên production/shared DB. E2E có thể dùng synthetic test accounts trong môi trường cô lập. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: ghi kết quả thực tế, không fake pass; synthetic fixtures không thay thế production/release approval.
- Test files executable đề xuất: `tests/unit/quick-cfm.test.ts`, `tests/integration/quick-cfm.test.ts`, `tests/e2e/quick-cfm.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T09-01 | E2E | Parse synthetic booking fixture, review từng field, chọn synthetic approved-template fixture và generate | Preview chỉ hiển thị đúng fixture values; không tính room total/booking total/tax/VAT/discount/debt; ready chỉ khi field bắt buộc có dữ liệu; fixtures tự cleanup. |
| T09-02 | INT | Tamper roomLabel, service unit rate, service revision, bank profile trong payload; gửi roomRateVnd staff-supplied hợp lệ | Reject unknown fields hoặc bỏ qua theo schema; server resolve room/service labels, service rate và revision canonical; chỉ validate/chèn roomRateVnd do staff nhập, không lấy giá phòng từ catalog. |
| T09-03 | INT | Rate hết hạn, stay cắt 2 mức, policy thiếu context | 422 blocking; không output ready, không tự chọn/nhân/cộng rate hoặc tạo total. |
| T09-04 | E2E | Đổi Resort sang Villa hoặc EN sang VI sau parse | Revalidate và chọn đúng template; preview cũ invalidated. |
| T09-05 | INT | Ngày checkout <= checkin hoặc unknown service khi bypass parser | 422; server không tin parser client. |
| T09-06 | E2E | Edit text preview rồi sửa ngày booking | Modified indicator; sửa ngày invalidate preview, phải generate lại. |
| T09-07 | SEC | Inspect DB, logs, browser storage sau generate/reload | Không lưu guestName/input/preview. |
| T09-08 | E2E/INT | Synthetic test account đăng nhập vào môi trường cô lập có business tables rỗng, không có property/catalog/template/policy; thử generate/copy và gọi API trực tiếp | UI báo empty/unconfigured, không có default property/room/service/rate/template; Generate/Copy unavailable. API chặn và `ready=false`, không tạo preview/draft/fallback. Diagnostic output generic; test account tự cleanup. |

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.
