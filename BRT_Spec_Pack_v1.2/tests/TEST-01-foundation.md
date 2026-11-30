# TEST-01 — Khởi tạo monorepo và development workflow

**Linked spec:** [SPEC-01](../specs/SPEC-01-foundation.md)  
**Current status (30/11/2026):** T01-01–T01-07 PASS. T01-02 đã xác nhận với PostgreSQL thật trong container tạm; T01-04 được chạy lại từ Git clone sạch sau các cập nhật cuối; T01-05 có `bun audit` sạch; T01-07 là accessibility audit có phạm vi cho app shell, không phải chứng nhận tuân thủ WCAG toàn diện. Xem evidence addendum cuối tài liệu.
**Dependencies:** Không
**Test fixtures:** Synthetic business fixtures and test accounts are allowed only in isolated test environments. Database integration tests use real PostgreSQL; fixture rows are automatically cleaned. Never use real customer, personal, payment, or other sensitive data as test input. Test records must not enter production migrations/seeds, production UI, or release artifacts. Synthetic fixtures verify technical behavior; they do not certify owner approval of production business content.

**Ranh giới nghiệp vụ:** BRT chỉ hỗ trợ soạn email và thư CFM. Không tính giá phòng, tổng tiền booking/phụ thu, thuế, VAT, chiết khấu hoặc công nợ; không suy diễn giá hay tự tạo dữ liệu thiếu. Giá phòng do nhân viên nhập, giá phụ thu từ catalog đã cấu hình. UI foundation không thêm business workflow ngoài 42 chức năng.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Kiểm tra Bun của user (`$HOME/.bun/bin/bun` nếu PATH chưa nạp), Git, Docker Engine/Compose và dung lượng trước khi bootstrap repo. Reuse host tools; chỉ cài project dependencies và Playwright prerequisites thiếu. Không cài Node.js/npm hay Docker Desktop mặc định. Ghi phiên bản thực tế và blocker.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Synthetic business fixtures và test accounts chỉ được tạo trong isolated test environment; database tests dùng PostgreSQL thật và tự cleanup; không dùng customer/PII/payment data thật hoặc để test rows vào production/release artifacts. Payload validation/security chỉ là test kỹ thuật, không phải business record và không được persist.
- UNIT: Bun Test cho logic thuần. INT: Bun Test + Hono request + PostgreSQL test database cô lập; test-only fixtures được phép và phải tự cleanup, tuyệt đối không chạy trên production/shared DB. E2E có thể dùng synthetic test accounts trong môi trường cô lập. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: ghi kết quả thực tế, không fake pass; synthetic fixtures không thay thế production/release approval.
- Test files executable đề xuất: `tests/unit/foundation.test.ts`, `tests/integration/foundation.test.ts`, `tests/e2e/foundation.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T01-01 | UNIT | Env thiếu DATABASE_URL/AUTH_SECRET ở production, dùng secret placeholder hoặc secret ngắn hơn 32 ký tự | Startup fail rõ lý do, không in giá trị secret; secret hợp lệ được trim whitespace ngoài. |
| T01-02 | INT | DB đang hoạt động / dừng DB | Live 200 cả hai; ready 200 / 503; không leak cấu hình. |
| T01-03 | INT | GET /api/unknown và GET /cfm trên production build | API 404 JSON; /cfm phục vụ SPA; asset sai 404. |
| T01-04 | CI | Host preflight; clean checkout, install --frozen-lockfile, typecheck, build | Preflight có evidence; các lệnh build/check exit 0; lockfile không thay đổi. |
| T01-05 | SEC | Scan repo và build artifacts | Không chứa secret/dump/template private; không chứa source map public nếu không cần. |
| T01-06 | UNIT | Theme preference hợp lệ/không hợp lệ, system fallback, chuyển light/dark | Chọn đúng theme, invalid preference không gây lỗi; toggle chỉ đổi giữa light và dark. |
| T01-07 | REVIEW | App shell, split-pane, keyboard focus, responsive layout, color contrast và reduced motion | Có cấu trúc ngữ nghĩa và accessible names, theme control dùng được bằng keyboard, layout dùng được ở viewport hẹp, không có dashboard KPI; ghi rõ kiểm tra thủ công và phần chưa đo. |

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- T01-06 chạy tự động bằng Bun Test. T01-07 cần browser/accessibility tooling và checklist thủ công; ghi rõ phạm vi, thiết bị/trạng thái chưa đo và không diễn đạt kết quả scoped thành chứng nhận WCAG toàn diện.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.

## Execution evidence — 29/11/2026 (historical snapshot)

| ID | Status | Command / environment evidence |
|---|---|---|
| T01-01 | PASS | `bun run test:unit` — 10 tests pass (15 assertions); missing settings, secret redaction, placeholder/short secret rejection, and trimming verified. |
| T01-02 | BLOCKED | `bun run test:integration` — outage path through real Bun SQL returns live 200 / ready 503 without leaking connection details. Live-ready scenario NOT RUN: PostgreSQL inactive and Docker socket access denied. Callback tests are route behavior only, not live DB evidence. |
| T01-03 | PASS | `bun run test:e2e` — production build, Bun HTTP routing test passes; Playwright Chromium 4/4 passes for SPA, static/API 404, keyboard theme, invalid-theme system fallback, and desktop/mobile layout. |
| T01-04 | BLOCKED | `bun install --frozen-lockfile`, typecheck, and build pass in the workspace and a fresh source export. `bun.lock` SHA-256 stayed `bcc7ee18fcf0d81d2b7d9c0c11924baeaf2aa718cd6ed09c57e296c03b3a8a73`. This directory has no `.git`, so Git clean-checkout behavior was not tested. |
| T01-05 | PASS | Credential-pattern scan over source/build had no matches; `.env` absent; no public build source maps, private templates, dumps, or guest documents found. `bun pm untrusted` found 0 untrusted lifecycle scripts. Dependency CVE scan NOT RUN: `bun pm scan` reports no scanner configured. |
| T01-06 | PASS | Included in `bun run test:unit` and Playwright suite; valid/invalid saved theme, system fallback, and light/dark keyboard toggle pass. |
| T01-07 | PASS (scoped review) | Playwright verified keyboard focus and 390px layout; source review checked semantic headings/labels, visible focus, reduced-motion handling, and contrast against light/dark surfaces. No full WCAG audit or additional browser matrix was run. |

Final workspace run at that time: unit 10/10, integration 8/8, built-server HTTP 1/1, Playwright 4/4; `bun run typecheck`, `bun run lint`, and `bun run build` exit 0. Both T01-02 and T01-04 were blocked in this 29/11 snapshot.

## Evidence addendum — 30/11/2026

| ID | Status | Command / environment evidence |
|---|---|---|
| T01-02 | PASS | Docker access works (`docker info`, client/server `29.10.1`). Started a temporary `postgres:16-alpine` container with no volume and loopback-only port `127.0.0.1:54329`; started the API on `127.0.0.1:4581` using an isolated database with no business rows. `GET /api/health/live` returned HTTP 200 `{"status":"ok"}` and `GET /api/health/ready` returned HTTP 200 `{"status":"ready"}`. The container was stopped and auto-removed after the check. The existing Bun SQL outage-path test remains covered by the integration suite. |
| T01-04 | PASS | Revalidated from a fresh GitHub clone of final source commit `5d2dd3f968f32120a6c3937a85b97208b09c579f`. `bun install --frozen-lockfile`, `bun run test`, `bun run typecheck`, `bun run lint`, and `bun run build` all exit 0. `bun.lock` SHA-256 stayed `b64e3b7aa9c0ffd49591f28f93c6f0172bbee9ad1b95d07271aa88b00ec7831a`; Git working tree stayed clean after checks. |

| T01-05 | PASS | `bun audit` reports 0 advisories across 283 locked packages; `bun pm untrusted` reports 0 untrusted lifecycle scripts. App/package source and production build have no credential-pattern matches, `.env` is absent, and no public source maps, dumps, private templates, or guest files were found. The only credential-pattern matches in tests are technical configuration sentinels used for auth-validation checks; no business records are present. |
| T01-07 | PASS (scoped accessibility audit) | axe-core 4.14.0 on the production bundle, with WCAG 2.0 A/AA, WCAG 2.1 A/AA and WCAG 2.2 AA tags, found 0 violations and 0 incomplete checks in four contexts: light/dark at 1440×1000 and light/dark at 390×844, all with reduced motion enabled. Playwright also verified keyboard focus order, Enter activation of the theme control, the named workbench group and 390px reflow. This is scoped to the foundation shell; no screen-reader/device matrix or full WCAG conformance audit was performed. |

Follow-up verification (30/11/2026): `bun run test` — unit 10/10, integration 8/8, built-server HTTP 1/1, Playwright 4/4; `bun run typecheck`, `bun run lint`, and `bun run build` pass. `bun audit` finds no vulnerabilities. All TEST-01 acceptance cases pass with the scoped accessibility limits recorded above; SPEC-01 acceptance is complete. SPEC-02 remains out of scope.
