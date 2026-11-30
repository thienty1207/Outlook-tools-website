# TEST-13 — Laptop server, Docker Compose, Cloudflare Tunnel và vận hành

**Linked spec:** [SPEC-13](../specs/SPEC-13-deployment-operations.md)  
**Status:** NOT RUN — đây là test plan cho AI coding agent, chưa phải test code hay kết quả test.  
**Dependencies:** 01–12

**Host baseline (v1.2):** Đọc [README — Host environment inventory](../README.md#3a-host-environment-inventory--source-of-truth). Bootstrap dự kiến đã chuẩn bị tool; kết quả thực tế chưa xác minh. Stack giữ nguyên Svelte 5 + Hono + Bun + PostgreSQL + Drizzle; đọc README 3B về multi-app hosting, không chuyển Rust/Axum. Reuse tool đã kiểm tra, không tự cài lại OS/package hoặc thay đổi quyền/mạng. Reuse Docker/Compose, cloudflared binary, UFW, SSH, Restic, rsync và monitoring tools sau preflight; không chạy lại installer. Caddy shared chưa provision; Uptime Kuma private, Portainer optional/private chưa provision. Dùng actual hostname/user/path và 75 GB allocation, giữ lid mở vì script không chỉnh lid; chỉ cấu hình tunnel/backup sau approval.

## Setup và test implementation
- Preflight: ghi tool versions và trạng thái môi trường theo README 3A; nếu thiếu prerequisite, ghi BLOCKED/NOT RUN cho case phụ thuộc, không fake PASS hoặc tự sửa host. Dùng môi trường test riêng, không đụng production containers/volumes.
- Đọc spec liên kết và quy ước test trong README. Tạo fixtures giả lập, không dùng dữ liệu/mẫu/ngân hàng thật.
- UNIT: Bun Test, pure functions. INT: Bun Test + Hono request + PostgreSQL test database riêng; migrate/seed trước, isolate data giữa case. E2E: Playwright, browser context riêng, synthetic user. SEC: automated assertions khi có thể + manual checklist. CI/OPS/PERF/MANUAL: script hoặc biên bản thực tế, không fake pass.
- Test files executable đề xuất: `tests/unit/deployment-operations.test.ts`, `tests/integration/deployment-operations.test.ts`, `tests/e2e/deployment-operations.spec.ts` (chỉ tạo loại áp dụng). Không overwrite file Markdown này. Không chạy destructive tests lên production.

## Test cases
| ID | Level | Input / thao tác | Expected result |
|---|---|---|---|
| T13-01 | OPS | Host preflight; validate shared/app Compose; build/up demo; migrate BRT; synthetic second site with different hostname/DB role | Config valid; Caddy routes each host correctly, unknown host 404; app ready, DB private, volumes persist; BRT role cannot connect to other DB; admin private, one connector; disk guardrail checked. |
| T13-02 | OPS | Restart host/services; simulate DB unavailable; redeploy BRT independently | Restart recovery; ready 503 khi DB down; dữ liệu còn nguyên; BRT-only redeploy không restart shared services/second app. |
| T13-03 | SEC | Từ mạng ngoài truy cập HTTPS domain, probe 5432/SSH/origin | Web TLS hợp lệ, auth yêu cầu, secure cookies/CSRF; không public DB/SSH/origin/Caddy admin/Docker socket/monitoring. |
| T13-04 | OPS | Tắt tunnel rồi bật lại, test bằng 4G | Website unavailable khi tunnel down; recover khi up; ghi downtime. |
| T13-05 | OPS | pg_dump + Restic, restore vào DB test riêng | Row counts/revisions đúng; đo RTO; restore BRT riêng, không đụng database/volume app khác hoặc production. |
| T13-06 | CI | PR test pipeline trên synthetic DB | Lint/typecheck/unit/int/e2e/build pass; không production secrets. |
| T13-07 | PERF | 5 concurrent synthetic users, 100 generate requests | Ghi p50/p95, CPU/RAM/disk per-app và aggregate, log/cache growth; p95 <=500ms target, no OOM; nếu không đạt ghi blocker. |
| T13-08 | MANUAL | Host mở nắp, AC idle/screen blank, LAN, nhiệt/pin; reboot (test đóng nắp chỉ nếu owner yêu cầu) | Không sleep; tunnel/app tự lên; nếu hardware/BIOS không hỗ trợ ghi limitation. |
| T13-09 | MANUAL | Production release checklist | Không đưa dữ liệu thật khi thiếu signoff/approved templates/restore/Outlook test. |

## Gate và evidence
- Case automated phải assert kết quả, status, side effects, DB/state khi liên quan; test lỗi không chỉ happy path.
- Khi implement, ghi theo từng ID: PASS / FAIL / BLOCKED / NOT RUN, command, môi trường, evidence và nguyên nhân. Không suy diễn PASS từ code review.
- Case MANUAL/OPS/PERF chưa có server/Outlook/approval vẫn BLOCKED hoặc NOT RUN; liệt kê trong release report. Chỉ mark SPEC done khi automated pass và manual gate cần thiết được xử lý đúng phase.
