# TEST-02 — Schema và migration (không seed production data)

**Linked spec:** [SPEC-02](../specs/SPEC-02-database.md)  
**Status (01/12/2026):** SPEC-02 acceptance PASS for applicable scope; the T02-06 SPEC-09 CFM audit subcase now PASSes in the SPEC-09 isolated PostgreSQL suite; SPEC-13 production-operation subcases remain DEFERRED; T02-07 passed in the first real schema upgrade (recorded below).
**Dependencies:** 01
**Test fixtures:** Synthetic business fixtures and test accounts are allowed only in isolated test environments. Database integration tests use real PostgreSQL; fixture rows are automatically cleaned. Never use real customer, personal, payment, or other sensitive data as test input. Test records must not enter production migrations/seeds, production UI, or release artifacts. Synthetic fixtures verify technical behavior; they do not certify owner approval of production business content.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Dùng PostgreSQL Compose shared production với brt_db và role riêng, dev/test PostgreSQL cô lập; không coi DBeaver là server DB, không cài PostgreSQL host hoặc publish 5432. Kiểm tra volume/disk 75 GB và Bun SQL adapter; chạy pg tools trong container phù hợp.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes. `bun run test:database` chỉ chạy trên database mới: chưa có bảng trong `public` và chưa có schema journal `drizzle`.
- Đọc spec liên kết và quy ước test trong README. Synthetic business fixtures và test accounts chỉ được tạo trong isolated test environment; database tests dùng PostgreSQL thật và tự cleanup; không dùng customer/PII/payment data thật hoặc để test rows vào production/release artifacts. Payload validation/security chỉ là test kỹ thuật, không phải business record và không được persist.
- UNIT: Bun Test cho logic thuần. INT: Bun Test + Hono request + PostgreSQL test database cô lập; test-only fixtures được phép và phải tự cleanup, tuyệt đối không chạy trên production/shared DB. E2E có thể dùng synthetic test accounts trong môi trường cô lập. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: ghi kết quả thực tế, không fake pass; synthetic fixtures không thay thế production/release approval.
- Test files executable đề xuất: `tests/unit/database.test.ts`, `tests/integration/database.test.ts`, `tests/e2e/database.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T02-01 | INT | Migrate DB rỗng hai lần, đếm business rows sau mỗi lần | Không lỗi; schema ổn định; các bảng nghiệp vụ vẫn rỗng sau cả hai lần, không có lệnh nạp dữ liệu. |
| T02-02 | INT | Trong test transaction, insert cùng synthetic room code hai lần cho cùng property rồi dùng mã đó ở property khác | Duplicate cùng property bị reject; cùng mã ở property khác hợp lệ; rollback không để lại fixture rows. |
| T02-03 | INT | Hai transaction PostgreSQL đồng thời approve synthetic revisions có effective range chồng nhau cho cùng logical key | Tối đa một commit; transaction còn lại bị reject sau khi chờ; không có hai approved revisions overlap; cleanup test DB loại bỏ records. |
| T02-04 | INT | Với synthetic parent records hợp lệ, gửi amount âm, effective_to <= effective_from và FK không tồn tại | DB reject từng write; không có failed row/partial state sau rollback. |
| T02-05 | INT | Round-trip synthetic `BIGINT` VND value và PostgreSQL `DATE` qua Drizzle schema | Không mất precision, trả `bigint` chính xác và ISO calendar date không đổi theo timezone; fixture transaction rollback. |
| T02-06 | SEC | Inspect schema, test app role và audit events sau CFM generation ở SPEC-09 | SPEC-02 schema/app-role criteria PASS; SPEC-09 audit subcase PASS theo bằng chứng bên dưới. Production role grants and backup/restore remain deferred to SPEC-13. |
| T02-07 | INT | Nâng cấp DB từ schema revision trước có business rows | N/A cho migration đầu tiên: SPEC-01 không tạo schema nghiệp vụ hoặc migration tiền nhiệm. Bảo toàn synthetic rows sẽ là acceptance gate khi có schema-upgrade migration thực sự; không tạo migration giả để ép PASS. |

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.

## Kết quả thực thi 30/11/2026

Môi trường nghiệm thu: Bun 1.4.5; PostgreSQL 16.16 trong disposable container chỉ bind loopback, không gắn volume và không dùng shared/production service. Database `_test` mới; migration và app là hai role riêng, đều không superuser. App role không có `CREATE`; runtime DML được cấp bằng allowlist tường minh và không có `DELETE` trên `user`, `signatures`, hoặc `payment_profiles`. Synthetic fixtures chỉ được tạo trong isolated test database/transaction rồi cleanup; suite kết thúc với các bảng business/auth rỗng. Container tự động bị xóa sau run.

| ID | Status | Evidence |
|---|---|---|
| T02-01 | PASS | Pristine database migrated concurrently and repeatedly; advisory locking serialized migration runners, the second run was idempotent, migration journal had one entry, and all business/auth tables remained empty. |
| T02-02 | PASS | PostgreSQL rejected a duplicate room code within one synthetic property, accepted the same code under a second property, and the enclosing transaction rolled back. |
| T02-03 | PASS | Two concurrent synthetic revision approvals overlapped. The second transaction was observed waiting on a PostgreSQL lock; after the first committed, the second was rejected by the exclusion constraint. Cleanup removed both revisions and all test parents/accounts. |
| T02-04 | PASS | PostgreSQL rejected a negative rate, an empty effective window, and a missing service FK with expected constraint SQLSTATEs; savepoint checks and transaction rollback left no invalid rows. |
| T02-05 | PASS | Drizzle round-tripped `999999999999n` as `bigint` and `2030-03-10` unchanged under `Pacific/Honolulu`; fixture writes and cleanup ran in one transaction. |
| T02-06 / SPEC-02 subcase | PASS | Catalog scan found no booking/guest/preview/derived amount schema; app role is non-superuser, lacks database/schema CREATE, has only explicit table grants, and cannot DELETE user, signature, or payment-profile rows. Payment-profile SELECT/INSERT/UPDATE are limited to application operations. |
| T02-06 / SPEC-09 CFM audit | PASS (01/12/2026) | SPEC-09 generated a ready CFM against isolated PostgreSQL. The audit row records actor, CFM action, template id/revision, timestamp and empty `changed_fields`; assertions confirmed guest/booking data is absent. See [current SPEC-09 evidence](../../docs/execution/SPEC-09-2026-12-03.md). |
| T02-06 / SPEC-13 live production grants and backup/restore | DEFERRED | Local allowlist and privilege regression passed; application to live production roles and backup/restore remain SPEC-13 operations gates. |
| T02-07 | N/A (initial migration) | SPEC-01 had no previous BRT business schema revision. Preserve synthetic fixtures during the first real schema-upgrade migration; no synthetic migration was added. |

Command chính: `bun run test:database` với `BRT_TEST_DATABASE_URL` và `BRT_TEST_APP_DATABASE_URL` trỏ tới loopback PostgreSQL cô lập có tên kết thúc `_test`. Credential tổng hợp chỉ được dùng bên trong disposable container và không ghi ra test output. Xem [SPEC-02 execution evidence](../../docs/execution/SPEC-02-2026-11-30.md) để biết trạng thái hiện tại và các gate deferred.

## Follow-up T02-07 — migration nâng cấp đầu tiên (01/12/2026)

Trạng thái ban đầu **N/A** vẫn đúng tại ngày 30/11: khi đó chưa có schema-upgrade migration nào. SPEC-03 sau đó bổ sung migration `0002_spec03_identity.sql`; acceptance gate T02-07 nay đã chạy trên PostgreSQL cô lập từ schema 0001 có một synthetic property row. Migration 0002 giữ nguyên row đó và tạo thêm cột `user.disabled` cùng bảng `auth_login_limits`; database nâng cấp tạm tự động bị drop.

Evidence ngày 04/12: allowlist cấp `SELECT/INSERT/UPDATE` cho `user` và `signatures`, không cấp `DELETE`; chạy lại grant utility cũng thu hồi quyền `DELETE` cũ. PostgreSQL xác minh quyền hiệu lực. `bun run test:database`: **17 passed, 0 failed, 151 assertions**. Full regression đạt **259 passed** (139 unit, 17 database/migration, 66 integration, 1 HTTP smoke, 36 Playwright). SPEC-02 schema behavior và business-function scope không đổi; kết quả migration T02-07 được ghi riêng tại [SPEC-03 execution evidence](../../docs/execution/SPEC-03-2026-12-01.md). T02-06/SPEC-09 audit evidence được ghi tại [current SPEC-09 execution evidence](../../docs/execution/SPEC-09-2026-12-03.md).
