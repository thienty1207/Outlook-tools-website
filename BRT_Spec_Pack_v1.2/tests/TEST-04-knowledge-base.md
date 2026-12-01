# TEST-04 — Knowledge Base, chính sách và workflow duyệt

**Linked spec:** [SPEC-04](../specs/SPEC-04-knowledge-base.md)  
**Status:** PASS — current automated scope executed 2026-12-01. Production owner approval and later-spec gates remain deferred.
**Dependencies:** 02, 03
**Test fixtures:** Synthetic business fixtures and test accounts are allowed only in isolated test environments. Database integration tests use real PostgreSQL; fixture rows are automatically cleaned. Never use real customer, personal, payment, or other sensitive data as test input. Test records must not enter production migrations/seeds, production UI, or release artifacts. Synthetic fixtures verify technical behavior; they do not certify owner approval of production business content.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Knowledge Base production chạy trên Bun/Hono/PostgreSQL đã chọn và không seed; automated tests dùng synthetic fixture trong PostgreSQL test database cô lập. Không cài search service/Redis.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Synthetic business fixtures và test accounts chỉ được tạo trong isolated test environment; database tests dùng PostgreSQL thật và tự cleanup; không dùng customer/PII/payment data thật hoặc để test rows vào production/release artifacts. Payload validation/security chỉ là test kỹ thuật, không phải business record và không được persist.
- UNIT: Bun Test cho logic thuần. INT: Bun Test + Hono request + PostgreSQL test database cô lập; test-only fixtures được phép và phải tự cleanup, tuyệt đối không chạy trên production/shared DB. E2E có thể dùng synthetic test accounts trong môi trường cô lập. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: ghi kết quả thực tế, không fake pass; synthetic fixtures không thay thế production/release approval.
- Test files executable đề xuất: `tests/unit/knowledge-base.test.ts`, `tests/integration/knowledge-base.test.ts`, `tests/e2e/knowledge-base.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result | Result / evidence |
|---|---|---|---|
| T04-01 | UNIT/INT | Tìm alias/code, trùng kết quả, Unicode/Vietnamese fold và service-code alias | Exact canonical trước fuzzy; trả mọi kết quả; nhân viên tự chọn; không có business records production. | PASS — 6 unit tests; PostgreSQL service/topic alias search returns ambiguous candidates without selecting. |
| T04-02 | INT | Approved VI, draft EN, expired VI và property khác | Chỉ approved còn hạn đúng property/locale được trả. | PASS — isolated PostgreSQL test verifies approval, effective dates, property and locale filters. |
| T04-03 | INT | Edit approved revision, tạo revision đồng thời, sửa aliases nháp | Revision đã duyệt bất biến; revision numbers duy nhất; alias nháp không thay đổi search tới khi được duyệt. | PASS — 4 PostgreSQL cases including 8 concurrent creates, aliases-only PATCH, before/after-approval search, and audit rows. |
| T04-04 | INT | Approve range overlap hoặc condition invalid | 422/409; không publish, không ghi audit thành công. | PASS — PostgreSQL verifies DRAFT state and unchanged audit counts after rejection. |
| T04-05 | UNIT | Child policy cần tuổi nhưng tuổi chưa nhập | MISSING_CONTEXT; không tự suy luận; không eval code. | PASS — unit tests verify missing context, declared ranges and exact-match conditions. |
| T04-06 | INT/E2E/SEC | User/editor/admin qua API thật; Origin sai; UUID sai; approve/retire; user search; keyboard/mobile UI | Chỉ editor/admin quản lý draft; chỉ admin approve/retire; user không đọc draft; denied writes không đổi state; explicit selection; responsive navigation. | PASS — real PostgreSQL user/editor/admin sessions, API Origin/RBAC/date/bounds/UUID/audit checks, plus 9 Playwright tests including 2 Knowledge Base flows. |

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.

### Execution evidence — 2026-12-01

- Environment: Bun 1.4.5, PostgreSQL 16.16 in an ephemeral loopback-only Docker container; separate non-superuser migration/app roles; random synthetic accounts and business fixtures; each TEST-04 API integration suite creates and force-drops its own `_test` database. E2E fixtures are automatically deleted. No customer or sensitive data was used.
- `bash .superpowers/sdd/2026-12-01-spec-04-knowledge-base/run-test.sh bun run test`: unit 46/46 (276 assertions), integration 27/27 (195 assertions), browser foundation 1/1, Playwright 9/9. The suite includes web/API builds.
- `bash .superpowers/sdd/2026-12-01-spec-04-knowledge-base/run-test.sh bun run test:database`: PostgreSQL migration/schema tests 11/11 (119 assertions), including fresh-database emptiness, previous-spec upgrade preservation, and legacy alias backfill.
- `bun run typecheck`: pass, 0 errors and 0 warnings. `bun run lint`: pass. `bun audit`: no vulnerabilities in 284 packages. The web build transformed 4,749 modules; API build bundled 771 modules.
- Independent code review found no remaining concrete correctness/security risk. The initial security pass found a low-severity draft-alias approval-boundary issue; it was fixed by storing alias sets per revision and verified with PostgreSQL tests. Final snapshot review reported no findings.
- Fresh production databases remain empty. Migration only copies existing topic aliases to associated revisions to preserve existing data; it adds no business seed rows.

### Deferred gates at owning phases

- Property-owner approval and entry of real property policies remain an operational gate; missing approved records remain empty/unconfigured.
- Canonical service-code/rate lifecycle remains SPEC-05-owned. SPEC-04 alias maintenance/search was verified against an existing synthetic service-code row in isolated PostgreSQL; this does not mark SPEC-05 acceptance.
- Downstream correspondence/CFM generation remains SPEC-09-owned and was not stubbed with a fake endpoint.
- Production runtime-role grants, ingress/deployment and backup/restore remain SPEC-13-owned. README contains least-privilege local development grants only; no production database was used.

### SPEC-03 authorization integration gate

Closed by TEST-04: real user/editor/admin sessions exercised draft create/edit, approve, retire, and public search against isolated PostgreSQL. Denied roles leave revisions and audit state unchanged. This closes the endpoint gate without changing the independent SPEC-03 middleware evidence.
