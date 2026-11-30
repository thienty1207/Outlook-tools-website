# TEST-03 — Đăng nhập, session và RBAC

**Linked spec:** [SPEC-03](../specs/SPEC-03-identity.md)  
**Status (30/11/2026):** Partial. T03-01 và nhánh login/logout của T03-04 PASS trên PostgreSQL test cô lập; T03-02–T03-03, T03-05–T03-07 NOT RUN. SPEC-03 chưa được nghiệm thu.
**Dependencies:** 01, 02
**Test fixtures:** Synthetic business fixtures and test accounts are allowed only in isolated test environments. Database integration tests use real PostgreSQL; fixture rows are automatically cleaned. Never use real customer, personal, payment, or other sensitive data as test input. Test records must not enter production migrations/seeds, production UI, or release artifacts. Synthetic fixtures verify technical behavior; they do not certify owner approval of production business content.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Better Auth là dependency repo, không phải Ubuntu service; không dùng Active Directory. PostgreSQL private, secrets do owner cấp. UFW/SSH không thay thế session/RBAC, không mở port để test.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Synthetic business fixtures và test accounts chỉ được tạo trong isolated test environment; database tests dùng PostgreSQL thật và tự cleanup; không dùng customer/PII/payment data thật hoặc để test rows vào production/release artifacts. Payload validation/security chỉ là test kỹ thuật, không phải business record và không được persist.
- Trước `bun run test:identity`, migrate database kiểm thử bằng migration role qua `bun run test:database`. Trên test database đó, cấp cho app role quyền CRUD chỉ trên auth tables để kiểm tra login/session; không cấp database/schema `CREATE` hoặc quyền payment profile. Ví dụ cho role `brt_test_app`:

```sql
GRANT USAGE ON SCHEMA public TO brt_test_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public."user", public.session, public.account, public.verification
TO brt_test_app;
```

- Những grants trên dành riêng cho isolated test DB; production grants vẫn là gate của SPEC-13. `bun run test:identity` yêu cầu hai role URL riêng cùng trỏ vào loopback PostgreSQL database kết thúc `_test`.
- UNIT: Bun Test cho logic thuần. INT: Bun Test + Hono request + PostgreSQL test database cô lập; test-only fixtures được phép và phải tự cleanup, tuyệt đối không chạy trên production/shared DB. E2E có thể dùng synthetic test accounts trong môi trường cô lập. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: ghi kết quả thực tế, không fake pass; synthetic fixtures không thay thế production/release approval.
- Chạy `bun run test:identity` với `BRT_TEST_DATABASE_URL` và `BRT_TEST_APP_DATABASE_URL` trỏ tới PostgreSQL loopback cô lập có tên kết thúc `_test`, dùng hai role riêng; lệnh từ chối chạy nếu thiếu cả hai. Không chạy destructive tests lên production.
- Test code: `tests/integration/identity.test.ts`. Không overwrite file Markdown này.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T03-01 | INT | Anonymous GET /api/kb, POST /api/cfm/generate, GET /api/me; thử public email sign-up | Các route cần phiên trả 401 không lộ dữ liệu; public sign-up bị từ chối. |
| T03-02 | INT | User gọi approve, editor gọi approve/payment write | 403; DB không đổi. |
| T03-03 | INT | Synthetic test account sửa signature/favorite thuộc synthetic account khác trong isolated test DB | 403/404; DB không đổi; fixture accounts tự cleanup. |
| T03-04 | INT | Đăng nhập rồi logout/disable hoặc đổi role | Session cũ mất hiệu lực hoặc quyền được kiểm tra lại ngay. |
| T03-05 | SEC | Cross-origin mutation kèm cookie; login sai vượt ngưỡng | 403 CSRF; 429 sau ngưỡng, không leak account tồn tại. |
| T03-06 | E2E | User mở route admin trực tiếp | Không hiện dữ liệu; điều hướng phù hợp, backend vẫn chặn. |
| T03-07 | SEC | Inspect cookies và repo | Secure/HttpOnly/SameSite đúng production; không hardcode secret. |

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.

## Kết quả thực thi 30/11/2026

Môi trường: Bun 1.4.5; PostgreSQL 16.16 disposable container, loopback-only `127.0.0.1:55432`, database `_test`, không volume, không dùng shared/production DB. Auth test dùng app role riêng không superuser/CREATE, chỉ được cấp quyền cần thiết trên bảng auth; không có quyền payment-profile. Fixture writer dùng migration role riêng. Secret và account synthetic chỉ tồn tại trong process/test DB. Sau cả TEST-02 và TEST-03, teardown và SQL count xác nhận business/auth rows bằng `0`; container được tự động xóa.

| ID | Status | Evidence |
|---|---|---|
| T03-01 | PASS | `bun run test:identity`: anonymous GET `/api/kb`, POST `/api/cfm/generate`, and GET `/api/me` returned 401 with generic error/request ID; Better Auth public email sign-up returned 400 and created no account. |
| T03-02 | NOT RUN | Approval/payment endpoints do not yet exist. |
| T03-03 | NOT RUN | Ownership handlers and synthetic cross-account fixtures are not implemented yet. |
| T03-04 | PASS (login/logout path) | A synthetic user/account signed in through Better Auth, `/api/me` returned the PostgreSQL role despite a forged `x-user-role: admin` header, and sign-out made the session return 401. Disable and role-change cases remain untested. |
| T03-05 | NOT RUN | Login throttling and mutation CSRF/Origin behavior have not been acceptance-tested. |
| T03-06 | NOT RUN | Admin UI routes and role-aware navigation have not been implemented. |
| T03-07 | NOT RUN | Test-environment sign-in cookie was inspected for HttpOnly/SameSite=Lax; Secure-on-production cookie emission and the repository secret scan have not been verified as this acceptance case. |

T03-01 and the tested login/logout path of T03-04 are verified slices only. No remaining test status is inferred from implementation or configuration review.
