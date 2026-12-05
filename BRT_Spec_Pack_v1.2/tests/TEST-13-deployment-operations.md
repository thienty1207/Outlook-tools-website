# TEST-13 — Laptop server, Docker Compose, Cloudflare Tunnel và vận hành

**Linked spec:** [SPEC-13](../specs/SPEC-13-deployment-operations.md)  
**Status:** **PARTIAL** — local image/Compose/artifact and regression checks pass; live-host, public ingress, backup, performance and owner-release gates remain NOT RUN or DEFERRED.
**Dependencies:** 01–12
**Test fixtures:** Synthetic business fixtures and test accounts are allowed only in isolated test environments. Database integration tests use real PostgreSQL; fixture rows are automatically cleaned. Never use real customer, personal, payment, or other sensitive data as test input. Test records must not enter production migrations/seeds, production UI, or release artifacts. Synthetic fixtures verify technical behavior; they do not certify owner approval of production business content.

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Reuse Docker/Compose, cloudflared binary, UFW, SSH, Restic, rsync và monitoring tools sau preflight; không chạy lại installer. Caddy shared chưa provision; Uptime Kuma private, Portainer optional/private chưa provision. Dùng actual hostname/user/path và 75 GB allocation, giữ lid mở vì script không chỉnh lid; chỉ cấu hình tunnel/backup sau approval.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Synthetic business fixtures và test accounts chỉ được tạo trong isolated test environment; database tests dùng PostgreSQL thật và tự cleanup; không dùng customer/PII/payment data thật hoặc để test rows vào production/release artifacts. Payload validation/security chỉ là test kỹ thuật, không phải business record và không được persist.
- UNIT: Bun Test cho logic thuần. INT: Bun Test + Hono request + PostgreSQL test database cô lập; test-only fixtures được phép và phải tự cleanup, tuyệt đối không chạy trên production/shared DB. E2E có thể dùng synthetic test accounts trong môi trường cô lập. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: ghi kết quả thực tế, không fake pass; synthetic fixtures không thay thế production/release approval.
- Test files executable đề xuất: `tests/unit/deployment-operations.test.ts`, `tests/integration/deployment-operations.test.ts`, `tests/e2e/deployment-operations.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T13-01 | OPS | Host preflight; validate shared/app Compose; deploy BRT; migrate schema-only; provision first admin interactively; verify routing/isolation against another existing app authorized by owner; check fresh-install and applicable upgrade paths separately | Config valid; Caddy routes each host correctly, unknown host 404; fresh DB has empty business tables. When a prior BRT schema exists, upgrade test uses synthetic fixture rows in a disposable test DB and confirms preservation/no added business rows; no prior schema means N/A. DB private; app role has required DML but no CREATE and cannot connect to another DB; admin bootstrap is private and creates no default credentials; one connector; disk guardrail checked. If no authorized second app exists, the separate-app check is BLOCKED. |
| T13-02 | OPS | Restart host/services; simulate DB unavailable; redeploy BRT independently | Restart recovery; ready 503 khi DB down; dữ liệu còn nguyên; BRT-only redeploy không restart shared services/second app. |
| T13-03 | SEC | Từ mạng ngoài truy cập HTTPS domain, probe 5432/SSH/origin; kiểm tra API socket peer và `CF-Connecting-IP` từ ingress proxy và peer giả mạo | Web TLS hợp lệ, auth yêu cầu, secure cookies/CSRF; login limit tách theo client IP thật; missing/invalid trusted proxy address fails closed; spoofed forwarded header từ peer khác bị bỏ qua; API không public ngoài ingress; không public DB/SSH/Caddy admin/Docker socket/monitoring. |
| T13-04 | OPS | Tắt tunnel rồi bật lại, test bằng 4G | Website unavailable khi tunnel down; recover khi up; ghi downtime. |
| T13-05 | OPS | pg_dump + Restic, restore vào DB test riêng | Row counts/revisions đúng; đo RTO; restore BRT riêng, không đụng database/volume app khác hoặc production. |
| T13-06 | CI | PR test pipeline trên PostgreSQL test DB cô lập, migration trên DB mới và upgrade path nếu áp dụng | Lint/typecheck/unit/int/e2e/build pass, including Playwright Chromium installation; CI database binds loopback only; DB mới không có business rows; upgrade không thêm rows giả và bảo toàn approved rows; fixtures cleanup sau test; production migrations/UI/release artifacts không chứa test rows hoặc secrets. Synthetic fixtures không thay thế production approval gates. |
| T13-07 | PERF | Mục tiêu 5 synthetic test accounts, 100 generate requests trên synthetic fixtures trong môi trường cô lập | Ghi p50/p95, CPU/RAM/disk per-app và aggregate, log/cache growth; p95 <=500ms target, no OOM; không dùng customer data/PII; cleanup toàn bộ test accounts/fixtures sau run. |
| T13-08 | MANUAL | Host mở nắp, AC idle/screen blank, LAN, nhiệt/pin; reboot (test đóng nắp chỉ nếu owner yêu cầu) | Không sleep; tunnel/app tự lên; nếu hardware/BIOS không hỗ trợ ghi limitation. |
| T13-09 | MANUAL | Production release checklist | Không đưa dữ liệu thật khi thiếu signoff/approved templates/restore/Outlook test. |

## Actual execution — 2026-12-04

| ID | Result | Evidence and limit |
|---|---|---|
| T13-01 | PARTIAL | `docker compose config --quiet` passed with synthetic secret files, reserved documentation origin/IP values and existing external-network declarations. Multi-stage image built successfully. No external networks, shared proxy/DB, second app or live deployment was changed or verified. |
| T13-02 | NOT RUN | No host/service restart, DB outage or live redeploy was performed. |
| T13-03 | PARTIAL | Automated trusted-proxy parser, spoof rejection and fail-closed tests passed in the full suite. Public HTTPS, origin isolation, real proxy socket peer, external port probes and 4G checks were not run. |
| T13-04 | NOT RUN | No Cloudflare Tunnel or external client session was available. |
| T13-05 | NOT RUN | No production backup target is approved; no production dump or restore was attempted. |
| T13-06 | PARTIAL | Local full test gates passed; local Docker image build and non-root/release-content checks passed. GitHub Actions has not run remotely, and no actionlint/YAML parser is installed here. |
| T13-07 | NOT RUN | No 5-user/100-request performance run or resource measurement was performed. |
| T13-08 | NOT RUN | Laptop power, lid, thermal and reboot behavior were not exercised. |
| T13-09 | BLOCKED | Owner sign-off, approved real business configuration/templates, live ingress, backup/restore and T10-05 Outlook evidence are outstanding. Do not load real production data. |

Local evidence: `bun test tests/unit/deployment-artifacts.test.ts` — 5 passed / 53 assertions; `docker compose config --quiet` — exit 0 with temporary synthetic secret files that were removed; `docker build --tag brt-ci:local .` — success; runtime check confirmed UID 1000, admin bootstrap and built SPA present, and `/app/tests`, `/app/BRT_Spec_Pack_v1.2`, Playwright and workspace lockfile absent. PostgreSQL tests verify no app-role `DELETE` on users/signatures/payment profiles and revoke stale direct user/signature grants. Full suite: 259 passed / 0 failed. Details are in [SPEC-13 execution evidence](../../docs/execution/SPEC-13-2026-12-04.md).

**Deferred upstream gates:** SPEC-08 Reservation shorthand/delimiter remains unverified and affects real booking operation. SPEC-10 T10-05 remains NOT RUN and affects T12-06/T13-09 clipboard and release acceptance. Local browser, Compose and image checks do not close either gate.

## Independent regression/artifact recheck — 2026-12-05

**Follow-up:** A disposable PostgreSQL 16 instance passed a synthetic two-row `pg_dump -Fc`/`pg_restore` smoke check (count 2, revision sum 10). A separate temporary Restic repository backed up and restored a synthetic file successfully. Both environments were removed. T13-05 remains NOT RUN for the complete BRT database backup/restore and approved destination/RTO gate.

- On a new isolated PostgreSQL 16 database, the complete local suite passed **260 tests, 0 failures**: 140 unit, 17 database/migration, 66 PostgreSQL/API integration, 1 built-server HTTP smoke, and 36 Playwright tests. All 21 business/auth/audit tables were empty after fixture cleanup.
- `docker compose config --quiet` passed with only temporary synthetic secret files plus reserved `.invalid` origin/loopback proxy values. The fresh production image passed non-root and release-content checks; test sources/specs/Playwright/lockfile are excluded and the runtime image contains no `minimatch` package. No service was started or deployed.
- Typecheck, lint, build and diff check passed. `bun audit` has one low development-only minimatch alert; see TEST-12/SPEC-12. The fix has not been applied in this verification-only task.
- The published baseline's GitHub Actions run was checked and failed because a unit security test expected a pre-built web `dist` directory. The test now uses an isolated temporary static shell and passes in the local full suite, but the correction is not pushed and remote CI has not rerun; T13-06 remains PARTIAL.
- Live host restart/outage, public HTTPS/proxy/port probes, tunnel/4G, backup/restore, 5-user/100-request performance, reboot, owner approval and production release remain NOT RUN/BLOCKED. SPEC-13 remains PARTIAL.

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.
