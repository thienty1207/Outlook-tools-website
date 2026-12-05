# TEST-12 — An toàn dữ liệu và production hardening

**Linked spec:** [SPEC-12](../specs/SPEC-12-privacy-security.md)  
**Status:** **PARTIAL** — local automated checks pass for the executed scope; production-origin review and T12-06 remain DEFERRED.
**Dependencies:** 01, 02, 03, 07, 09, 10, 11
**Deferred dependency:** SPEC-10 T10-05 real Windows/Outlook paste is NOT RUN. Keep clipboard-related T12-06 acceptance DEFERRED until the target client is available; do not treat Chromium clipboard tests as a substitute.
**Test fixtures:** Synthetic business fixtures and test accounts are allowed only in isolated test environments. Database integration tests use real PostgreSQL; fixture rows are automatically cleaned. Never use real customer, personal, payment, or other sensitive data as test input. Test records must not enter production migrations/seeds, production UI, or release artifacts. Synthetic fixtures verify technical behavior; they do not certify owner approval of production business content.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. UFW mặc định không thêm allow rule, Docker published ports có thể bypass; SSH không public, cloudflared chưa cấu hình. Shared Caddy/Tunnel route explicit hostname; deny cross-app DB access, không expose admin/DB, không tự sửa host firewall hay cấp Docker group. Kiểm tra secret/PII trên cấu hình và nguồn thật được phép; không có môi trường demo.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Synthetic business fixtures và test accounts chỉ được tạo trong isolated test environment; database tests dùng PostgreSQL thật và tự cleanup; không dùng customer/PII/payment data thật hoặc để test rows vào production/release artifacts. Payload validation/security chỉ là test kỹ thuật, không phải business record và không được persist.
- UNIT: Bun Test cho logic thuần. INT: Bun Test + Hono request + PostgreSQL test database cô lập; test-only fixtures được phép và phải tự cleanup, tuyệt đối không chạy trên production/shared DB. E2E có thể dùng synthetic test accounts trong môi trường cô lập. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: ghi kết quả thực tế, không fake pass; synthetic fixtures không thay thế production/release approval.
- Test files executable đề xuất: `tests/unit/privacy-security.test.ts`, `tests/integration/privacy-security.test.ts`, `tests/e2e/privacy-security.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T12-01 | SEC | Inject XSS/SQLi/template payload qua booking/name/search | Không execute, không query ngoài scope, trả safe error. |
| T12-02 | SEC | Kiểm tra logs + DB + browser storage + URL sau CFM bằng synthetic test payload trong môi trường cô lập | Không persist guest/input/preview; no-store header. Báo cáo không chứa raw fixture values; fixture tự cleanup. |
| T12-03 | SEC | Unauthorized request, CSRF, login burst, and per-user CFM/email generation burst | 401/403/429 đúng; generation mặc định tối đa 60 requests/user/minute, không lộ metadata nội bộ. |
| T12-04 | SEC | Inspect production response headers and origin access | CSP/frame/no-store đúng; origin/DB không public. |
| T12-05 | SEC | Scan git history/build/env sample for secrets | Không credentials thật; error không leak connection string. |
| T12-06 | MANUAL | Review Cloudflare/proxy, owner approval, backup and clipboard policy; consume SPEC-10 T10-05 evidence | T10-05 must be run on the intended Windows/Outlook client before clipboard-related SPEC-12 acceptance; other missing production approvals keep the real-data/release gate blocked. Do not substitute browser tests or synthetic data. |

## Actual execution — 2026-12-04

| ID | Result | Evidence and limit |
|---|---|---|
| T12-01 | PARTIAL | Existing template sanitizer, escaped edited markup, and unapproved/oversized request tests pass in `bun run test`; a dedicated SQLi/XSS attack matrix for every field has not run. |
| T12-02 | PARTIAL | Playwright confirms synthetic guest/input sentinels are absent from URL and browser storage; PostgreSQL audit checks omit guest content and the local API has no request-body logging path. Production log retention and every DB/log layer were not inspected. |
| T12-03 | PASS — automated scope | Unit tests prove both authenticated generation routes are blocked before body parsing and return 429/Retry-After; isolated PostgreSQL verifies the per-user HMAC counter and configurable cap. Login/RBAC, Origin/CSRF, body-limit and trusted-proxy fail-closed checks also pass. No live proxy was involved. |
| T12-04 | PARTIAL | API errors and static SPA shell pass header checks for CSP, frame denial, no-referrer and no-store. Production origin exposure and live TLS/HSTS routing were not tested. |
| T12-05 | PARTIAL | `bun audit` and artifact checks pass; the production image excludes tests/spec docs and `.env.example` has blank production origin/proxy values. A dedicated full Git-history secret scan has not been run. |
| T12-06 | DEFERRED | SPEC-10 T10-05 Windows/Outlook paste remains NOT RUN; owner, proxy, backup and production logging approvals are also not available here. |

Commands and results: full isolated `bun run test` — 139 unit, 17 database/migration, 66 PostgreSQL/API integration, 1 built-server smoke and 36 Playwright tests passed (259 total); `bun run typecheck`, `bun run lint`, `bun run build`, Docker image build and `docker compose config --quiet` passed. `bun audit` checked 296 packages with no vulnerabilities; details are in [SPEC-12 execution evidence](../../docs/execution/SPEC-12-2026-12-04.md).

**Upstream dependency:** SPEC-08 Reservation shorthand is still unverified. These checks use documented BRT formats and synthetic test data, so they do not validate real Reservation input or authorize production data processing.

## Independent regression recheck — 2026-12-05

**Follow-up:** `minimatch` upgraded 11.0.9 → 11.0.10 in the local lockfile. `bun audit` reports no vulnerabilities in 296 packages; lint and typecheck pass. Full Git-history secret scan and production gates remain open, so T12-05 and SPEC-12 remain PARTIAL.

- Full isolated suite: **260 passed, 0 failed** (140 unit, 17 database/migration, 66 PostgreSQL/API integration, 1 built-server HTTP smoke, 36 Playwright). The focused API security test passed **12/12**. The static-shell unit assertion now uses a temporary isolated static root, so it passes from a clean checkout without a pre-built `apps/web/dist`.
- `bun run typecheck`, `bun run lint`, `bun run build`, Docker artifact/runtime checks, Compose syntax validation, and `git diff --check` passed. Post-run check confirmed all 21 business/auth/audit tables empty.
- `bun audit` found one low-severity development dependency alert: [GHSA-3924-r96c-gp9w](https://github.com/advisories/GHSA-3924-r96c-gp9w), resolved `minimatch@11.0.9`, patched upstream at `11.0.10`. It is transitive from root development lint/typecheck tools and is absent from the production image. `bun.lock` was not changed during this verification-only request; T12-05 remains PARTIAL pending remediation and a full Git-history secret scan.
- `gitleaks` and `trufflehog` are unavailable in this environment. No production origin/log/TLS review was performed. T12-06 remains DEFERRED for T10-05 plus owner/proxy/backup review; TEST-12 remains PARTIAL.

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.
