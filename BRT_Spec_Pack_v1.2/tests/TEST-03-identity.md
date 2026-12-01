# TEST-03 — Đăng nhập, session và RBAC

**Linked spec:** [SPEC-03](../specs/SPEC-03-identity.md)  
**Status (01/12/2026):** Accepted for SPEC-03 scope. Final current-worktree Codex Security diff scan `9f03719e-93ff-4ef2-a7d9-2cd3b92626b2` reviewed 53/53 files with 0 findings. SPEC-04, SPEC-06 and SPEC-07 endpoint integration gates have since been executed by their owning specs; production ingress remains deferred to SPEC-13.
**Dependencies:** 01, 02
**Test fixtures:** Synthetic business fixtures and test accounts are allowed only in isolated test environments. Database integration tests use real PostgreSQL; fixture rows are automatically cleaned. Never use real customer, personal, payment, or other sensitive data as test input. Test records must not enter production migrations/seeds, production UI, or release artifacts. Synthetic fixtures verify technical behavior; they do not certify owner approval of production business content.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Better Auth là dependency repo, không phải Ubuntu service; không dùng Active Directory. PostgreSQL private, secrets do owner cấp. SPEC-03 không thay đổi host/network permissions hoặc cài thêm service.

## Setup và test implementation

- Dùng PostgreSQL thật trong disposable loopback-only test container, không đụng shared/production DB hoặc volume. Migration/fixture role và app role phải khác nhau; không cấp app role database/schema `CREATE` hay quyền đọc payment profile. Chỉ grant CRUD trên auth tables và `INSERT` trên `audit_events` cần cho SPEC-03.
- `bun run test:database` chỉ chạy trên PostgreSQL `_test` mới, với `BRT_TEST_DATABASE_URL` (migration role) và `BRT_TEST_APP_DATABASE_URL` (app role). Test T02-07 tạo DB tạm, migrate từ 0001 lên 0002 và kiểm tra giữ nguyên synthetic property row; DB tạm tự drop.
- Sau migration, test identity cần grants dành riêng cho test DB:

```sql
GRANT USAGE ON SCHEMA public TO brt_test_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public."user", public.session, public.account, public.verification, public.auth_login_limits
TO brt_test_app;
GRANT INSERT ON TABLE public.audit_events TO brt_test_app;
```

- `bun run test:identity` fail nếu thiếu hai loopback role URLs cùng trỏ đến database `_test`; fixtures dùng migration role writer và app role runtime. Test tự cleanup account, session, audit và login-limit rows.
- `bun run test:e2e` cần cả hai role URLs và `BRT_TEST_AUTH_SECRET` dài ít nhất 32 ký tự. Playwright chỉ dùng synthetic user/admin accounts, cùng một worker để xác nhận cleanup tuần tự; trace/screenshot/video đều tắt.
- Test code: `apps/api/tests/auth-middleware.test.ts`, `apps/api/tests/app-security.test.ts`, `apps/api/tests/client-address.test.ts`, `packages/contracts/src/identity.test.ts`, `tests/integration/identity.test.ts`, `tests/e2e/auth.spec.ts` và `tests/e2e/identity-fixtures.ts`. Không đưa test fixture modules vào production code.

## Test cases

| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T03-01 | INT | Anonymous GET `/api/kb`, POST `/api/cfm/generate`, GET `/api/me`, GET `/api/admin/users`; thử public email sign-up | Protected requests trả generic 401, không lộ data; public sign-up bị từ chối, không insert account. |
| T03-02 | UNIT/SEC | Test-only Hono harness: user/editor/admin gọi admin-only/content-editor middleware; giả mạo role header | Role matrix trả 403/200 đúng; client header không đổi role. Approval/payment endpoint acceptance được ghi riêng tại TEST-04/06. |
| T03-03 | UNIT/SEC | Owner, account khác, resource thiếu, admin override và `allowAdmin:false` trên middleware harness | Owner được phép; account khác 403, missing 404, repository lỗi generic 503; private ownership có thể cấm admin bypass. Endpoint checks được thực thi riêng trong TEST-06 T06-06 và TEST-07 T07-06. |
| T03-04 | INT | Bootstrap account, login/logout; admin tạo user, đổi role, disable/enable, reset password | Bootstrap chỉ thành công một lần khi user table rỗng; logout/role change/disable/password reset revoke session; disabled account không sign in; self-demotion/disable bị từ chối. |
| T03-05 | INT/SEC | Missing/mismatched Origin trên POST/PUT/PATCH/DELETE; login sai với account tồn tại/không tồn tại; body quá 16 KiB; 6th account attempt và 61st attempt từ cùng client address; trusted proxy thiếu/sai IP; retry sau khi đã bị khóa | Mutation sai Origin 403; known/unknown failure body giống nhau; body quá lớn 413; peer bị block trước khi body được đọc; 5 attempts/account hoặc 60/client address trong 15 phút thì 429; blocked retries không tiếp tục ghi tăng counter; raw email/IP không được lưu. Proxy chỉ được dùng khi socket peer khớp allowlist; thiếu/sai peer/header trả 503 trước khi limiter chạy. Actual production routing is a SPEC-13 gate. |
| T03-06 | E2E | User vào protected/admin route, đăng nhập, xem menu, logout; admin vào user management và tạo account; setup fixture dừng lỗi giữa chừng | User được đưa tới login rồi workspace, không thấy admin nav; admin thấy trang và thao tác thật; loading/error/empty states rõ; backend vẫn là quyền cuối cùng; fixture tạo dở được xóa tự động. |
| T03-07 | INT/SEC | Kiểm tra cookie production, code/config/build/migration và secret patterns | Production Set-Cookie Secure/HttpOnly/SameSite=Lax; không có default account/password hoặc committed secret; test fixtures không vào production build/migrations. |

## Integration gates thuộc SPEC sau

| Owner | Acceptance gate | Status |
|---|---|---|
| SPEC-04 / TEST-04 | User/editor/admin gọi draft create/edit/approve/retire; chỉ role phù hợp được phép; denied writes không đổi revision/audit; user không đọc draft | **CLOSED — PASS** in TEST-04 T04-06 against the PostgreSQL-backed endpoints. |
| SPEC-06 / TEST-06 | Chỉ admin quản lý payment profile; signature chỉ owner đọc/sửa; private ownership dùng `allowAdmin:false` trừ khi policy khác được duyệt | **CLOSED — PASS** in TEST-06 T06-05/T06-06 against the PostgreSQL-backed endpoints. |
| SPEC-07 / TEST-07 | Favorite create/delete chỉ owner; admin không truy cập chéo khi chưa được policy cho phép | **CLOSED — PASS** in TEST-07 T07-06; user/editor/admin cross-account denial leaves the favorite row unchanged. |
| SPEC-13 / TEST-13 | Production proxy chỉ trusted khi socket peer khớp `TRUSTED_PROXY_ADDRESSES`; kiểm tra header client IP, chống spoof từ peer khác, xác minh API chỉ nhận traffic qua ingress proxy và rate-limit theo client IP thực | **DEFERRED** tới T13-03; chưa có production tunnel/Caddy hoặc địa chỉ proxy đã triển khai để xác minh. |

Các endpoint gate được nghiệm thu tại TEST của spec sở hữu, không tính thay cho T03 middleware tests và không tạo endpoint nghiệp vụ giả để hoàn thành TEST-03. T13-03 vẫn là production-only gate.

## Kết quả thực thi — 01/12/2026

Môi trường nghiệm thu: Bun 1.4.5; PostgreSQL 16 disposable Docker container, bind loopback `127.0.0.1:55436`, database `_test`, không volume. Migration role là non-superuser có CREATEDB để dựng database nâng cấp tạm; app role riêng non-superuser không có database/schema `CREATE`. Không sử dụng shared/production service. Container tự xóa qua shell `trap`; upgrade database tạm được drop; test fixtures được SQL-count kiểm tra bằng `0` trước cleanup. Secret/credentials synthetic được tạo trong shell và không in ra output.

| ID | Status | Evidence |
|---|---|---|
| T03-01 | PASS | `bun run test:identity`: anonymous `/api/kb`, `/api/cfm/generate`, `/api/me`, `/api/admin/users` returned generic 401; public sign-up returned 400 and inserted no user. |
| T03-02 | PASS (middleware only) | Unit Hono harness covers user/editor/admin admin/content role matrix and ignores forged `x-user-role`; approval/payment endpoint gates remain deferred. |
| T03-03 | PASS (middleware only) | Unit harness covers owner match/mismatch, missing resource, resolver error, admin review bypass, and explicit `allowAdmin:false`; endpoint integrations are separately accepted by TEST-06 T06-06 and TEST-07 T07-06. |
| T03-04 | PASS | Isolated PostgreSQL: concurrent initial bootstrap created exactly one admin; no plaintext password stored; admin user create/list, role change, disable/enable and password reset exercised. Logout and every role/disable/reset change invalidated prior sessions; disabled login and self-demotion rejected. Teardown confirmed auth/audit rows `0`. |
| T03-05 | PASS — application scope | PostgreSQL verifies generic known/unknown failures, 6th account attempt blocked, 61st peer attempt blocked, five novel emails after peer block create no account rows, and stored HMACs contain no raw identifiers. Unit/API tests verify exact Origin, trusted/untrusted/spoofed proxy addresses, absent socket/header fail-closed 503, body unread on peer block, 16 KiB cap, and generic body-read 400. A production-mode `startApi()` test confirms 503 occurs before rate-limit rows change. Actual production proxy routing remains deferred to T13-03. |
| T03-06 | PASS | Playwright 7/7: user protected-route login/denial/logout; admin login, user list and account creation; login loading/error, API error state, workspace empty state, keyboard access, responsive layout, and malicious encoded-backslash `next` redirect rejection. Synthetic accounts and created account auto-cleaned; SQL counts zero. |
| T03-07 | PASS | Integration inspected production Set-Cookie for Secure, HttpOnly and SameSite=Lax. Source/config review and secret scan found no committed auth/database credentials; fixture sentinels absent from production `apps/web/dist` and `apps/api/dist`; migration SQL contains no user/data inserts. |

Chạy trên disposable PostgreSQL loopback container: `bun run test:database` — 10 passed, 0 failed, 115 assertions; `bun run test:identity` — 9 passed, 0 failed, 88 assertions; full `bun run test` — unit 40/40 (259 assertions), integration 17/17 (134 assertions), built-server HTTP 1/1 (11 assertions), Playwright 7/7. `bun run typecheck`, `bun run lint`, `bun run build`, and `bun audit` passed; `svelte-check` reported 0 errors and warnings, and audit found no vulnerabilities across 283 packages. Final current-worktree security scan `9f03719e-93ff-4ef2-a7d9-2cd3b92626b2` reviewed all 53 changed files with 0 findings. Assertion counts and evidence are recorded in [SPEC-03 execution evidence](../../docs/execution/SPEC-03-2026-12-01.md).

Hướng dẫn local khởi chạy PostgreSQL, migrate, nhập admin đầu tiên và đăng nhập localhost được lưu trong [README — Local SPEC-03 login setup](../../README.md#local-spec-03-login-setup). Không có default credential; bootstrap CLI chỉ hoạt động khi bảng user rỗng.
