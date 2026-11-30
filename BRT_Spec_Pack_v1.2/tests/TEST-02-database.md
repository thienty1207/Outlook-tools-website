# TEST-02 — Schema và migration (không seed dữ liệu)

**Linked spec:** [SPEC-02](../specs/SPEC-02-database.md)  
**Status (30/11/2026):** Partial — isolated PostgreSQL implementation checks ran; source-dependent and later-phase cases remain BLOCKED.
**Dependencies:** 01
**No-mock data:** Bắt buộc theo [quy tắc dữ liệu toàn dự án](../README.md#no-mock-business-data). Không tạo business fixtures, seed records, demo payloads hoặc synthetic users; business-data tests chỉ dùng nguồn thật được owner duyệt, đặt ngoài Git và chạy trong môi trường cô lập; thiếu nguồn thì `BLOCKED`/`NOT RUN`.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Dùng PostgreSQL Compose shared production với brt_db và role riêng, dev/test PostgreSQL cô lập; không coi DBeaver là server DB, không cài PostgreSQL host hoặc publish 5432. Kiểm tra volume/disk 75 GB và Bun SQL adapter; chạy pg tools trong container phù hợp.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes. `bun run test:database` chỉ chạy trên database mới: chưa có bảng trong `public` và chưa có schema journal `drizzle`.
- Đọc spec liên kết và quy ước test trong README. Không tạo fixture business data hoặc test user giả; bảo vệ nguồn dữ liệu được owner duyệt khỏi log và artefact. Payload validation/security chỉ là test kỹ thuật, không phải business record và không được persist.
- UNIT: Bun Test cho logic thuần. INT: Bun Test + Hono request + PostgreSQL test database cô lập; chỉ migrate schema, không seed business rows. Mọi case cần business data phải dùng nguyên trạng nguồn thật được owner duyệt ngoài Git; thiếu nguồn thì `BLOCKED`/`NOT RUN`, không thay bằng dữ liệu tự tạo. E2E dùng tài khoản đã được owner duyệt, không tạo synthetic user. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: ghi kết quả thực tế, không fake pass.
- Test files executable đề xuất: `tests/unit/database.test.ts`, `tests/integration/database.test.ts`, `tests/e2e/database.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T02-01 | INT | Migrate DB rỗng hai lần, đếm business rows sau mỗi lần | Không lỗi; schema ổn định; các bảng nghiệp vụ vẫn rỗng sau cả hai lần, không có lệnh nạp dữ liệu. |
| T02-02 | INT | Insert duplicate room code cùng property, cùng code khác property | Cùng property bị reject, khác property hợp lệ. |
| T02-03 | INT | Hai approval song song với range chồng nhau | Tối đa một commit; không có 2 active revision overlap. |
| T02-04 | INT | Gửi giá vi phạm ràng buộc, effective_to <= from, FK không tồn tại | DB hoặc transactional service reject; không ghi nửa chừng hay lưu business record giả. |
| T02-05 | UNIT | Serialize giá trị VND và DATE lấy từ nguồn thật được owner duyệt | Không mất chính xác; không đổi ngày theo timezone; nếu chưa có source record thì case BLOCKED. |
| T02-06 | SEC | Inspect schema và audit events sau generate CFM | Không có bảng/lưu payload khách hoặc derived booking amounts; service rates chỉ là đơn giá nguồn; app DB role không superuser. |
| T02-07 | INT | Nâng cấp DB từ schema revision trước có business rows thật đã được owner duyệt, ngoài Git | Rows và giá trị đã duyệt được giữ nguyên; migration chỉ thay đổi schema, không chèn dữ liệu business mới. Thiếu nguồn đã duyệt thì `BLOCKED`; không tạo records thay thế. |

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.

## Kết quả thực thi 30/11/2026

Môi trường: Bun 1.4.5; PostgreSQL 16.16 trong container tạm `postgres:16-alpine`, chỉ bind `127.0.0.1:55432`, không gắn volume và không dùng shared/production service. Database `_test` mới; role migration và app riêng, đều không phải superuser; app role không có `CREATE` trên database/schema hoặc quyền đọc/ghi payment profile. Migration và test chỉ tạo schema hoặc bảng kỹ thuật rollback; không chèn business rows. `bun run test:database` chạy 5 test, 96 assertions.

| ID | Status | Evidence |
|---|---|---|
| T02-01 | PASS | `bun run test:database`: trên DB mới, hai migration process cùng lúc được giữ tại advisory lock rồi chạy tuần tự; lần chạy tiếp theo idempotent; business/auth tables vẫn rỗng và migration journal chỉ có một entry. |
| T02-02 | PARTIAL / BLOCKED | PASS: PostgreSQL catalog xác nhận unique index `(property_id, code)` cho room/service và các FK. BLOCKED: không thử insert duplicate với valid property/room business rows vì không có nguồn được owner duyệt. |
| T02-03 | PARTIAL / BLOCKED | PASS: catalog có exclusion constraints cho approved content/rate/payment ranges. BLOCKED: concurrency approval chưa chạy vì cần valid approved rows; chưa tuyên bố race behavior đã acceptance-tested. |
| T02-04 | PARTIAL / BLOCKED | PASS: check/FK definitions được introspect; migration lỗi giữa chừng rollback toàn bộ DDL trong test kỹ thuật riêng. BLOCKED: không insert invalid domain rows có valid parent records vì sẽ phải tạo business fixtures. |
| T02-05 | BLOCKED | Chưa có VND/date record từ nguồn được owner duyệt; không thay bằng giá/ngày tự tạo. BigInt và PostgreSQL DATE column mappings có trong schema source. |
| T02-06 | PARTIAL / BLOCKED | PASS: schema scan không thấy bảng/column booking, guest, preview, generated email hoặc total amount; app role test không superuser/không có CREATE. BLOCKED: audit sau CFM chưa thể chạy vì SPEC-09 chưa triển khai; production shared-role grants chưa được provision/review. |
| T02-07 | BLOCKED | Chưa có database revision trước chứa business rows đã được owner duyệt để kiểm preservation; SPEC-01 không tạo schema nghiệp vụ. |

Command chính: `bun run test:database` với `BRT_TEST_DATABASE_URL` và `BRT_TEST_APP_DATABASE_URL` trỏ tới loopback PostgreSQL cô lập có tên kết thúc `_test`. Runner `db:migrate` cũng được thử với superuser; command từ chối trước khi migrate. Full tool versions, command logs summary và hạn chế acceptance nằm tại [SPEC-02 execution evidence](../../docs/execution/SPEC-02-2026-11-30.md).
