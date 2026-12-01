# TEST-05 — Danh mục phòng, dịch vụ và giá phụ thu

**Linked spec:** [SPEC-05](../specs/SPEC-05-catalog.md)  
**Status:** EXECUTED — automated current-scope acceptance PASS (2026-12-01); owner/production gates are deferred below.
**Dependencies:** 02, 03, 04
**Test fixtures:** Synthetic business fixtures and test accounts are allowed only in isolated test environments. Database integration tests use real PostgreSQL; fixture rows are automatically cleaned. Never use real customer, personal, payment, or other sensitive data as test input. Test records must not enter production migrations/seeds, production UI, or release artifacts. Synthetic fixtures verify technical behavior; they do not certify owner approval of production business content.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Catalog production lưu PostgreSQL Compose; không suy luận giá hoặc code phòng từ OS và không seed production data. Automated tests được dùng synthetic fixtures trong test DB cô lập. Không thêm Redis hay database thứ hai.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Synthetic business fixtures và test accounts chỉ được tạo trong isolated test environment; database tests dùng PostgreSQL thật và tự cleanup; không dùng customer/PII/payment data thật hoặc để test rows vào production/release artifacts. Payload validation/security chỉ là test kỹ thuật, không phải business record và không được persist.
- UNIT: Bun Test cho logic thuần. INT: Bun Test + Hono request + PostgreSQL test database cô lập; test-only fixtures được phép và phải tự cleanup, tuyệt đối không chạy trên production/shared DB. E2E có thể dùng synthetic test accounts trong môi trường cô lập. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: ghi kết quả thực tế, không fake pass; synthetic fixtures không thay thế production/release approval.
- Test files executable đề xuất: `tests/unit/catalog.test.ts`, `tests/integration/catalog.test.ts`, `tests/e2e/catalog.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T05-01 | INT | Synthetic room codes có label khác nhau theo property trong isolated test DB | Trả đúng label theo property; không dùng fallback chéo; cleanup fixture rows. |
| T05-02 | INT | Synthetic service-rate revisions được truy vấn trong/ngoài effective range | Trong range trả đúng đơn giá, unit và provenance; ngoài range warning/block; không tạo thành tiền; cleanup fixture rows. |
| T05-03 | INT | Stay qua boundary 2 rate revisions hoặc có quantity | Báo conflict; không tự chọn giá, nhân đơn giá với số đêm/số lượng, cộng phụ thu hoặc tạo tổng. |
| T05-04 | INT | Editor tạo draft rate rồi user query | Không thấy draft; admin approve mới thấy. |
| T05-05 | UNIT | Kiểm tra ranh giới/ràng buộc integer theo schema đã duyệt | Giá ngoài ràng buộc bị reject; không cần tạo business record giả. |
| T05-06 | INT | Deactivate room code đang được sử dụng | Không xóa revision; lookup mới không chọn mã inactive. |
| T05-07 | E2E | Tạo 101 synthetic rate revisions trong PostgreSQL test cô lập, tải các trang lịch sử qua UI | Trang đầu giữ 100 revision mới nhất; nhân viên tải được trang cũ hơn và xem revision đầu tiên. Fixture tự cleanup. |

## Execution results — 2026-12-01

| ID | Result | Executed evidence |
|---|---|---|
| T05-01 | PASS | `tests/integration/catalog.test.ts`: fresh migrated catalog is empty; room labels and alias lookup remain property/locale scoped. Browser confirms empty/unconfigured states before configuration. |
| T05-02 | PASS | PostgreSQL/API tests verify approved rate inside its effective window, explicit date/stay window, no stale fallback, and no amount for missing/conflicting windows. |
| T05-03 | PASS | Unit and PostgreSQL tests verify half-open boundary behavior, partial/multiple-window conflict without amount, overlap rejection, and unchanged draft/audit state on conflict. |
| T05-04 | PASS | PostgreSQL/API and Playwright verify editor drafts remain hidden from user lookup until admin approval; retirement records reason and preserves the immutable revision. |
| T05-05 | PASS | `tests/unit/catalog.test.ts` verifies strict integer VND grammar, `0` and `10^12` boundaries, and rejects decimal, exponent, negative, leading-zero and over-limit values. |
| T05-06 | PASS | PostgreSQL/API and Playwright verify soft deactivation, preserved mapping/revision history, and exclusion of inactive room codes from public lookup. |
| T05-07 | PASS | `tests/e2e/catalog.spec.ts` inserts 100 synthetic older revisions beside revision 1 (101 total), verifies the newest 100 render, then loads and sees revision 1. Teardown removes the property, codes, revisions, audit rows and identities. |

Full-suite evidence: disposable loopback PostgreSQL 16, Bun 1.4.5 and Playwright Chromium. `bash .superpowers/sdd/2026-12-01-spec-04-knowledge-base/run-test.sh env BRT_REQUIRE_CATALOG_TEST_DB=1 bun run test` passed 57 unit tests (307 assertions), 37 integration tests (245 assertions), one built-server HTTP test and 10 Playwright scenarios. `... bun run test:database` passed 12 migration/schema tests (124 assertions) against a pristine isolated database. `bun run typecheck`, `bun run lint`, `bun run build`, `bun audit` (284 packages, no vulnerabilities) and `git diff --check` passed. See [execution evidence](../../docs/execution/SPEC-05-2026-12-01.md) for environment, cleanup, and scan scope.

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Synthetic fixtures and test accounts existed only in an isolated loopback `_test` database and were automatically cleaned; no customer or sensitive data was used. Fresh schema migration produced no business rows.
- The reviewed independent alias concern is resolved by the approved SPEC-04 contract: ambiguous aliases return every candidate for explicit staff selection (`T04-01/S05`); Catalog does not auto-select a service. Enforcing unique aliases would contradict this contract.

## Deferred acceptance gates

- **NOT RUN — owner approval of actual property codes, labels, service amounts, inclusions, policy references, and aliases.** These production values must come from the approved owner source; synthetic tests do not certify business content.
- **DEFERRED — production role grants, ingress/TLS, backup/restore and release operations** to SPEC-13. No production deployment was inspected or changed.
- **Closed for technical CFM consumption by SPEC-09:** the real PostgreSQL generator resolves approved service rates and preserves unit/revision without calculating totals; see TEST-09 T09-02 and SPEC-09 evidence. This does not approve production rate values or close the SPEC-08 parser gate. No fake downstream endpoint was introduced.
