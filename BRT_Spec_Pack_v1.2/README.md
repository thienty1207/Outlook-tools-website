# Baron Reservation Toolkit (BRT)

**Project specification pack · v1.2 · 28/11/2026**
**Trạng thái (04/12/2026):** SPEC-01–SPEC-07 giữ nghiệm thu theo scope đã ghi. SPEC-06 T06-07 đóng sau khi người dùng chọn `wordBWPtemplates/Final Confirmation Templates.docx`; production database vẫn rỗng tới khi admin cấu hình nội dung được duyệt. **SPEC-08 PARTIAL:** T08-01–T08-11 automated PASS với grammar có nhãn do BRT quy định; shorthand/delimiter hiện tại của Reservation chưa được cung cấp hoặc kiểm chứng. **SPEC-09 T09-01P PASS** cho luồng parse → review → generate dùng grammar BRT; kết quả này không đóng gate Reservation của SPEC-08. **SPEC-10 PARTIAL:** T10-01–04/T10-06 automated PASS, T10-05 Windows/Outlook thật NOT RUN. SPEC-11 transfer/audit đã chạy test PostgreSQL và browser; SPEC-12 hardening đã chạy kiểm tra local nhưng production-origin/log review và T12-06 còn deferred. SPEC-13 đã có Docker/Compose, CI workflow và runbook; image/Compose được kiểm tra local, GitHub Actions chưa chạy và deployment lên host/proxy/public route chưa thực hiện. Những ảnh hưởng downstream từ SPEC-08/10 được ghi ngay trong TEST-11/12/13: import aliases không xác nhận Reservation shorthand; Chromium không thay Outlook; T12-06/T13-09 chưa nghiệm thu. Full regression mới nhất: **259 passed, 0 failed** (139 unit, 17 database/migration, 66 integration, 1 built-server smoke, 36 Playwright). Xem [SPEC-08 evidence](../docs/execution/SPEC-08-2026-12-03.md), [SPEC-09 evidence](../docs/execution/SPEC-09-2026-12-03.md), [SPEC-10 evidence](../docs/execution/SPEC-10-2026-12-02.md), [SPEC-11 evidence](../docs/execution/SPEC-11-2026-12-04.md), [SPEC-12 evidence](../docs/execution/SPEC-12-2026-12-04.md), [SPEC-13 evidence](../docs/execution/SPEC-13-2026-12-04.md).
**Cập nhật 30/11/2026:** Production cấm dữ liệu nghiệp vụ giả; synthetic fixtures/test accounts được phép trong môi trường kiểm thử cô lập theo [chính sách dữ liệu toàn dự án](#no-mock-business-data). Xem [evidence cập nhật](../docs/execution/no-mock-business-data-2026-11-30.md).
**Ngôn ngữ:** tài liệu tiếng Việt; code, identifiers và commit message nên dùng tiếng Anh.

## 1. Mục tiêu

BRT là công cụ hỗ trợ Reservation soạn email và thư booking confirmation (CFM), không phải booking engine, pricing engine hay hệ thống quản lý đặt phòng. Nhân viên vẫn đọc và gửi thư thủ công qua Outlook. BRT dùng quy tắc xác định, mẫu, từ điển và nội dung được duyệt; không cần AI API, không tự xác nhận booking. Public URL cho truy cập từ xa, nhưng nội dung nghiệp vụ phải đăng nhập. Dự án không có demo public hay demo mode.

**Hai luồng chính:**

1. Smart Email Composer: nhân viên đọc email đang xử lý → chọn topic từ Knowledge Base đã duyệt → điền context → generate → review/edit → copy Outlook.
2. Quick CFM: nhân viên nhập thông tin từ booking đang xử lý → parse → review/bổ sung → chọn một trong bốn mẫu CFM đã được duyệt → copy Outlook. Giá phòng do nhân viên nhập trực tiếp; giá phụ thu lấy từ catalog đã cấu hình và được duyệt. BRT chỉ nhận diện, kiểm tra hợp lệ, chuẩn hóa định dạng và chèn dữ liệu vào template; không tự suy diễn hoặc tạo dữ liệu còn thiếu.

## Quy tắc dữ liệu toàn dự án <a id="no-mock-business-data"></a>

### Production

- Không dùng dữ liệu nghiệp vụ giả, không seed business rows, không demo accounts, không tự bịa giá/chính sách/template/nội dung khách sạn và không có fallback business content. Quy tắc này áp dụng cho production code, migrations, production seed, production UI và release artifacts.
- Database mới phải rỗng dữ liệu nghiệp vụ. Migration nâng cấp giữ nguyên giá trị đã duyệt và không thêm bản ghi giả. Thiếu dữ liệu được duyệt thì hiển thị empty/unconfigured state và chặn flow phụ thuộc.
- Không dùng thông tin khách hàng, cá nhân, thanh toán hoặc dữ liệu nhạy cảm thật trong fixture, Git, log, screenshot, trace, report hay build artifact.

### Testing

- Cho phép synthetic fixtures và test accounts chỉ trong môi trường kiểm thử cô lập; database integration tests bắt buộc dùng PostgreSQL thật, không dùng SQLite/in-memory DB.
- Có thể dùng synthetic property, room code, service code, date, rate, revision và identity/RBAC records. Không dùng thông tin khách hàng hoặc dữ liệu nhạy cảm thật để thay thế fixture.
- Fixture rows chỉ được tạo trong test database và phải tự động cleanup bằng transaction, teardown hoặc disposable database/container. Fixture builders nằm dưới test-only paths và không được import vào production code.
- Không đưa fixture records vào production migrations, production seed, production UI hoặc release artifacts. Test output chứa synthetic values chỉ được giữ trong môi trường test, không phát hành.
- Với browser tests, tắt trace/screenshot/video và page snapshots khi có thể lộ input; log/assertion/error/report không chứa dữ liệu private. Nếu thiếu owner-approved production content thì release/content-correctness gate vẫn `BLOCKED`; synthetic fixtures chỉ chứng minh hành vi kỹ thuật.

PDF `BRT_Final_Project_Specification_v1.2.pdf` hiện chỉ là thông báo rút bản cũ; bộ Markdown này là toàn bộ specification hiện hành.

### Ranh giới nghiệp vụ bắt buộc

- Không triển khai tính toán giá phòng, tổng tiền booking, tổng phụ thu, thuế/VAT, chiết khấu hoặc công nợ; không nhân đơn giá với số đêm/số lượng và không cộng gộp khoản tiền.
- Giá phòng là giá nhân viên nhập trực tiếp và xác nhận. Giá dịch vụ phụ thu là đơn giá đã duyệt trong catalog. BRT chỉ được chuẩn hóa cách hiển thị một giá trị nhân viên đã nhập rõ; không tạo hay tính ra giá mới.
- Nếu template đang dùng yêu cầu tổng tiền hoặc một khoản tiền khác, chỉ nhận giá trị nhân viên nhập trực tiếp; kiểm tra và chuẩn hóa định dạng nhưng giữ nguyên giá trị số khi chèn. Nếu chưa có giá trị, báo thiếu trường và không cho thư ở trạng thái sẵn sàng; tuyệt đối không tự tính hoặc điền mặc định. Không bổ sung module/field tài chính ngoài phạm vi 42 chức năng.
- Parser không đoán giá, mã, số lượng hay thông tin thiếu. Số đêm chỉ có thể được xác định từ ngày đến/ngày đi hợp lệ theo grammar đã duyệt; không dùng số đêm để tính tiền.

## 2. Phạm vi đã chốt

42 chức năng: R01–R12 (Email), C01–C15 (CFM), S01–S15 (Knowledge Base & Settings). Trong PDF chốt có 23 mục được đánh giá có hướng triển khai rõ, 19 cần kiểm chứng; đây không phải kết quả test. Infrastructure/auth/ops là yêu cầu kỹ thuật bổ sung, không tính vào 42 chức năng.

Ngoài v1: AI/LLM, đọc/gửi Outlook tự động, Outlook plugin/API, Opera/V5 migration, tìm giá phòng, booking/pricing engine, tính tổng hoặc các khoản tài chính, phân tích hợp đồng, export Word/PDF, Redis/Kafka/microservices, native desktop, lưu lịch sử khách mặc định. Không thêm module khi chưa được duyệt.

## 3. Tech stack

| Layer | Công nghệ |
|---|---|
| Frontend | Svelte 5 + Vite (SPA) |
| UI | shadcn-svelte + Tailwind CSS |
| Backend | Hono |
| Runtime | Bun |
| Language | TypeScript strict |
| Database | PostgreSQL |
| ORM/driver | Drizzle ORM + Bun SQL (kiểm chứng adapter trước) |
| API | Hono RPC + Zod |
| Template/search | Nunjucks (trusted templates only) + Fuse.js |
| Auth | Better Auth with PostgreSQL Drizzle adapter |
| Test | Bun Test + Playwright |
| Architecture | Modular Monolith, Bun workspace |
| CI/CD | GitHub Actions, manual release ban đầu |
| OS | **Ubuntu Desktop 26.04.1 LTS AMD64 + GNOME** |
| Host | Acer Aspire 7 A715-42G, Ryzen 5 5500U, 16GB RAM, GTX1650, SSD 512GB (CPU/SSD xác minh) |
| Deployment | Docker Engine + Docker Compose |
| Gateway | Cloudflare Tunnel + DNS + HTTPS + Caddy (shared reverse proxy) |
| Operations | OpenSSH LAN, UFW, Uptime Kuma private, pg_dump + Restic; Portainer optional/private |

**OS cập nhật sau PDF:** Ubuntu Desktop thay Ubuntu Server. Đây là quyết định mới nhất của cuộc trao đổi. Không cần GPU rời cho BRT. BRT giữ Hono + Bun, không chuyển Rust/Axum. Caddy là reverse proxy dùng chung cho nhiều website; Portainer tùy chọn và chỉ quản trị private. Xem mục 3B về phân tách ứng dụng. Xem mục 3A về trạng thái cài đặt thực tế cần xác minh.

```mermaid
flowchart TD
    U[Browser - public URL] --> CF[Cloudflare DNS HTTPS Access optional]
    CF --> T[cloudflared outbound tunnel]
    subgraph Laptop[Acer Aspire 7 - Ubuntu Desktop - Docker Compose]
        T --> P[Caddy shared reverse proxy]
        P --> A[BRT - Hono + Bun - Svelte static build]
        P -. future .-> X[Other website]
        A --> D[(PostgreSQL - brt_db / separate roles)]
        X -. future .-> D
    end
    D --> B[Encrypted backup to separate approved storage]
```

- Hono và Svelte chung origin. Không Vite dev server ở production.
- Không publish 5432/SSH trực tiếp Internet. Laptop phải luôn có điện/mạng; mất điện/mạng = downtime. Không hứa uptime SLA.
- Dùng mạng cá nhân được phép, không tunnel từ mạng khách sạn khi chưa duyệt. Không đưa PII, payment details hoặc nội dung nghiệp vụ vào Git hay AI coding tools. Chỉ xử lý trên ứng dụng khi nguồn dữ liệu và hạ tầng được owner phê duyệt.

## 3A. Host environment inventory — source of truth

**Snapshot:** 29/11/2026. The bootstrap script's full successful execution is still not demonstrated by a complete log. The live checks below were run in the project session without elevated privileges; unverified bootstrap expectations remain expectations, not evidence.

| Item | Baseline / observed status |
|---|---|
| Target host | Acer Aspire 7 A715-42G, 16 GB RAM, GTX 1650; Ryzen 5 5500U and physical SSD 512 GB from earlier hardware description, verify locally |
| OS target | Ubuntu Desktop 26.04.1 LTS AMD64 + GNOME; exact running release/kernel verify with `/etc/os-release` and `uname -r` |
| Ubuntu disk allocation | 75 GB chosen by owner; actual partition size/free space verify with `df -h /` and `lsblk` |
| Local account/hostname | Terminal transcript showed `ty@HoThienTy`; use `$USER`/`$HOME`/`hostname`, never assume `baron` or `baron-server` |
| Bootstrap | `baron-ubuntu-setup.sh`, designed for Ubuntu 24.04/26.04 amd64; local desktop user, not root or SSH; requires ≥12 GiB free on `/` before installation |
| Bootstrap evidence | `~/baron/logs/setup-YYYYMMDD-HHMMSS.log`; exit 0 = base and selected optional steps completed; exit 3 = base completed with optional warnings; other nonzero = inspect failure. No complete log available here |

### Current observed session (29/11/2026)

| Check | Observed result |
|---|---|
| OS / kernel / architecture | Ubuntu 26.04.1 LTS, kernel `7.0.0-44-generic`, `x86_64` |
| Disk / memory | Root filesystem 69 GiB total, 46 GiB free; physical NVMe device reported as 476.9 GB; memory 14 GiB total / 11 GiB available |
| Bun / Git | Bun 1.4.5; Git 2.53.0. Git executable is installed, but this project directory has no `.git` metadata. A clean source export passed frozen install, typecheck and build; Git checkout behavior was not tested. |
| Docker | Docker 29.10.1 and Compose 5.8.1 installed; `docker` and `containerd` services active. The current user cannot access `/var/run/docker.sock` (`permission denied`); no sudo or group change was attempted. |
| PostgreSQL | Host service inactive; `psql` is not installed. No active PostgreSQL test database was available. |
| Other checked tools | `ssh` active; `cloudflared` 2026.11.2, Restic 0.18.1, rsync 3.4.1, btop, htop, VS Code, DBeaver CE, Bruno and system Firefox are present. Node.js, npm and Caddy were not found on PATH. |
| Project/browser dependencies | Workspace dependencies are local and locked by `bun.lock`; Playwright Chromium was downloaded to the current user's browser cache for TEST-01. No OS packages or system settings were changed. |

At the 29/11 snapshot, the PostgreSQL-active readiness case was blocked and the database-down case was exercised against a refused loopback connection. **Update 30/11/2026:** Docker access now works for the current user (`docker info` reports 29.10.1). An isolated, temporary PostgreSQL 16 container passed the live readiness check and was removed after the test; no OS or permission settings changed. The current test evidence is in [TEST-01](tests/TEST-01-foundation.md).

### Host packages expected from bootstrap (verify before reuse)

| Category | Exact packages / commands |
|---|---|
| APT base/build | `ca-certificates`, `curl`, `wget`, `gnupg`, `git`, `unzip`, `zip`, `build-essential`, `jq`, `shellcheck` |
| Network/security | `ufw`, `openssh-server`, `dnsutils`, `iproute2`, `iputils-ping`, `traceroute`, `ethtool`, `openssl`, `unattended-upgrades` |
| Monitoring/hardware | `htop`, `btop`, `lm-sensors`, `smartmontools` |
| Backup | `restic`, `rsync` |
| Docker signed APT repository | `docker-ce`, `docker-ce-cli`, `containerd.io`, `docker-buildx-plugin`, `docker-compose-plugin`; repository `/etc/apt/sources.list.d/docker.sources`, key `/etc/apt/keyrings/docker.asc` |
| Bun | Normal-user installer, `$HOME/.bun/bin/bun`; PATH in `.bashrc` if needed; not system-wide, verify version |
| Cloudflare | APT `cloudflared`; repository `/etc/apt/sources.list.d/cloudflared.list`, key `/etc/apt/keyrings/cloudflare-main.gpg`; binary only, no configured tunnel |
| Optional desktop apps | Snap `code` (classic), `dbeaver-ce` (classic), `bruno`; existing commands reused where detected, may be skipped by `--no-gui` or failed optional install |

### Host services and settings expected (not verified)

- `docker.service`, `containerd.service`, `ssh.service` enabled and started; `apt-daily.timer` and `apt-daily-upgrade.timer` enabled and started. Docker group membership is **not** granted; use `sudo docker ...` and `sudo docker compose ...` with owner approval. Do not silently grant root-equivalent privileges.
- UFW enabled if previously inactive (deny incoming / allow outgoing); existing active firewall policies preserved. Script never adds allow rules; SSH service running does not imply reachable from another machine. Do not modify existing rules or open ports automatically.
- GNOME current user only: disable AC automatic suspend and set screen blank after 300 seconds if session/schema available; battery suspend/low-battery protection preserved. Lid behavior unchanged; keep lid open and test AC idle/reboot before production.
- Directories: `$HOME/baron/projects`, `$HOME/baron/deployments`, `$HOME/baron/backups`, `$HOME/baron/logs`. Suggested checkout `$HOME/baron/projects/BRT`; respect existing repository path, never move or overwrite automatically.
- Script does not change hostname, IP, GPU driver, partitions, reboot, set up public routing, create backup target/schedule, or install project source. No domain/IP/credentials are specified here. No assumption that Node.js, npm, global Playwright, Caddy, PostgreSQL server or Redis are installed.

### Project/deployment components not provisioned by bootstrap

| Component | Provisioning rule |
|---|---|
| Svelte 5, Vite, shadcn-svelte, Tailwind, Hono, Zod, Drizzle, Bun SQL adapter, Better Auth, Nunjucks, Fuse.js, Playwright | Project-local dependencies via Bun and pinned lockfile; validate versions/adapter; browser binaries and OS libraries separately if missing. Bun Test is part of Bun. |
| PostgreSQL | Shared production Compose `db` service with persistent named volume; BRT database/roles riêng. Dev/test PostgreSQL isolated. No host PostgreSQL or public 5432. `pg_dump`/`pg_restore` from matching container/client. DBeaver is only a client. |
| Caddy | Shared Compose reverse proxy for production hostname routing; not installed by bootstrap. Tunnel routes only to Caddy; no parallel direct public route to BRT. |
| Portainer / Uptime Kuma | Optional private Compose management/monitoring services; not installed by bootstrap; Portainer has privileged Docker access, never expose public dashboard or Docker socket to app. |
| Cloudflare Tunnel | Host `cloudflared` binary expected, no tunnel configured. Default shared infrastructure uses one Compose connector routing to Caddy; host connector alternative only with approval and loopback Caddy origin. Never run both by default. |
| Redis / Valkey / Kafka / RabbitMQ / Nginx / Kubernetes | Outside scope; no installation or dependency unless owner changes spec. |
| GitHub Actions / backup schedule / domain / HTTPS / auth secrets | Not provisioned; configure only after explicit approval and relevant security tests. |

### Required agent preflight (read-only; run on actual Ubuntu host, not blindly in cloud sandbox)

```bash
cat /etc/os-release
uname -m; uname -r; hostname; id -un
free -h; df -h /; lsblk -o NAME,SIZE,FSTYPE,MOUNTPOINTS
for cmd in bun git docker cloudflared restic rsync btop htop code dbeaver-ce bruno; do
  command -v "$cmd" || printf 'MISSING OR NOT ON PATH: %s\n' "$cmd"
done
[ ! -x "$HOME/.bun/bin/bun" ] || "$HOME/.bun/bin/bun" --version
for cmd in git cloudflared restic; do command -v "$cmd" >/dev/null && "$cmd" --version; done
sudo docker version
sudo docker compose version
sudo docker ps --format '{{.Names}} {{.Status}} {{.Ports}}'
systemctl is-active docker containerd ssh
systemctl is-enabled docker containerd ssh apt-daily.timer apt-daily-upgrade.timer
sudo ufw status verbose
snap list
ls -ld "$HOME/baron"/{projects,deployments,backups,logs}
ls -t "$HOME"/baron/logs/setup-*.log 2>/dev/null | head -1
```

Run sudo commands only with owner's authorization; if privilege unavailable, record BLOCKED, never try to escalate. Inspect the latest setup log locally for `FAILED`, `Optional items requiring attention`, `Base setup completed`; do not upload raw logs, machine/network identifiers, secrets, environment values or guest data. Check project directory and existing Compose containers before installing or deploying. If tools already present and compatible, reuse them; if missing or incompatible, report exact blocker and request targeted remediation rather than re-running bootstrap or upgrading system blindly. Never assume the coding agent's own sandbox is the Acer host. Record observed versions, available disk/RAM, missing tools, date, commands and statuses in a sanitized local environment report. Maintain this section when the real host changes.

**Capacity/safety:** 75 GB is an allocation, not guaranteed free space. Check Docker image/build cache, volume, logs and free disk before builds; keep backups on a separate approved target, rotate logs, avoid destructive prune or volume deletion. No public deployment or real hotel data until authorization and release gates pass.

## 3B. Multi-application home server — deployment contract v1.2

**Decision:** retain Bun/Hono/TypeScript; no Rust migration, no additional runtime requirement. BRT is the first independent app. Future websites are outside the 42-feature scope. Shared infrastructure is not part of the BRT domain code.

- Shared infrastructure Compose project (`~/baron/infrastructure`, suggested path): `caddy`, `cloudflared`, `db` (PostgreSQL), optional private `uptime-kuma` and `portainer`. Separate Compose project per app, e.g. `brt`, containing `app` and one-off migration. Do not recreate infrastructure or restart unrelated websites during BRT deploy. Existing project paths/resources must be discovered and reused if compatible.
- Public route: named Tunnel → `http://caddy:8080` with explicit hostname routes → BRT `app:3000`. Preserve trusted public Host, configure APP_ORIGIN and forwarded HTTPS correctly; no wildcard fallback, unmatched host returns 404. Do not expose Caddy admin API, Docker socket, DB or monitoring dashboards. Caddy and cloudflared share an ingress network; Caddy joins app-specific ingress networks (unique aliases, e.g. `brt-app`); only app/migrator and PostgreSQL join private DB network. A shared DB network may be used with role isolation; never claim network-level tenant isolation for shared DB. No public host ports; local dev loopback only.
- The API trusts `CF-Connecting-IP` for login throttling only when the socket peer exactly matches an operator-configured `TRUSTED_PROXY_ADDRESSES` IP. Production must configure the observed stable proxy peer address(es), restrict the app network to ingress, and verify proxy header behavior; do not guess addresses. Missing/invalid proxy identity fails closed with 503. `X-Forwarded-For` is not used. Validate the full route and spoof rejection in T13-03 before public release.
- Production DB defaults to shared PostgreSQL instance; `brt_db` and distinct least-privilege login/migration roles, revoke unintended PUBLIC CONNECT on app DBs and schema CREATE, explicitly grant intended roles. No superuser or other app credentials in BRT. Other apps must have separate DB/roles; stronger isolation may require dedicated instance. Dev/test use separate PostgreSQL instance or isolated environment, not production. Migration and backups scoped to BRT DB; preserve other apps and volumes. Never `docker compose down -v` on shared/production infrastructure.
- Pin images and Bun lockfile, restart policies, healthchecks, non-root app; set bounded app connection pool (start 5, tune), log rotation and cache budget. Check actual available RAM/disk before builds/deploys; 75 GB Ubuntu allocation, 16 GB RAM. Target >=10 GiB free before deploy/build (proposed guardrail); if insufficient, stop/report, do not blindly prune shared images or delete volumes. Monitor aggregate CPU/RAM/disk and per-app stats; backup encrypted off-host, restore test separately. No promise of website count or uptime. Expand SSD allocation if needed.
- Uptime Kuma recommended private; Portainer optional private only, privileged; never publish admin dashboards through public tunnel. No Redis/Valkey, Kafka, RabbitMQ, Nginx, Kubernetes or Rust dependency for BRT. GitHub Actions validates code; manual approved release, no public SSH. Chỉ dùng dữ liệu nghiệp vụ khi owner duyệt; không cung cấp public demo hoặc demo mode.
- Suggested layout: `~/baron/infrastructure/compose.yaml`, `~/baron/infrastructure/caddy/`, `~/baron/projects/BRT/`, `~/baron/projects/<other-app>/`, `~/baron/backups/`, `~/baron/logs/`. Domain/credentials/ports/paths are examples until verified and approved.

## 4. Thứ tự triển khai và file index

Đọc SPEC và TEST theo cặp. Dependency là điều kiện để triển khai/test phần tích hợp, không phải yêu cầu đợi trước khi đọc. SPEC-01–06 nền tảng, 07–10 nghiệp vụ, 11–12 quản trị/bảo mật, 13 deploy. Security phải áp dụng ngay từ SPEC-01, không trì hoãn đến SPEC-12.

| ID | Specification | Test plan | Depends on | Scope |
|---|---|---|---|---|
| 01 | [Khởi tạo monorepo và development workflow](specs/SPEC-01-foundation.md) | [TEST-01](tests/TEST-01-foundation.md) | Không | Nền tảng kỹ thuật (bổ sung) |
| 02 | [Schema và migration (không seed dữ liệu)](specs/SPEC-02-database.md) | [TEST-02](tests/TEST-02-database.md) | 01 | Hạ tầng dữ liệu cho S01–S15, R01–R12, C01–C15 (không phải owner chức năng) |
| 03 | [Đăng nhập, session và RBAC](specs/SPEC-03-identity.md) | [TEST-03](tests/TEST-03-identity.md) | 01, 02 | S15 (quyền); yêu cầu public bổ sung |
| 04 | [Knowledge Base, chính sách và workflow duyệt](specs/SPEC-04-knowledge-base.md) | [TEST-04](tests/TEST-04-knowledge-base.md) | 02, 03 | S01, S02, S05, S06, S07 |
| 05 | [Danh mục phòng, dịch vụ và giá phụ thu](specs/SPEC-05-catalog.md) | [TEST-05](tests/TEST-05-catalog.md) | 02, 03, 04 | S03, S04 |
| 06 | [Template Engine, bốn mẫu CFM, payment và chữ ký](specs/SPEC-06-templates.md) | [TEST-06](tests/TEST-06-templates.md) | 02, 03, 04, 05 | S09–S12; T06-01–07 accepted. Selected Word source field mapping verified; production stays unconfigured until admin setup. |
| 07 | [Smart Email Composer](specs/SPEC-07-email-composer.md) | [TEST-07](tests/TEST-07-email-composer.md) | 03, 04, 05, 06 | R01, R02, R03, R04, R05, R06, R07, R08, R09, R11, R12 (R10 ở SPEC-10) |
| 08 | [Parser booking một dòng](specs/SPEC-08-booking-parser.md) | [TEST-08](tests/TEST-08-booking-parser.md) | 03, 04, 05 | C01–C07, C13; PARTIAL. T08-01–11 automated PASS using BRT-defined labelled input; Reservation shorthand/delimiter compatibility NOT RUN. |
| 09 | [Quick CFM Generator và review form](specs/SPEC-09-quick-cfm.md) | [TEST-09](tests/TEST-09-quick-cfm.md) | 03, 05, 06, 08 | C08–C14; technical parser-to-generation PASS using BRT's labelled format. Reservation shorthand compatibility remains the SPEC-08 operational gate and affects real staff use/release. |
| 10 | [Giao diện nghiệp vụ và clipboard Outlook](specs/SPEC-10-workspace-clipboard.md) | [TEST-10](tests/TEST-10-workspace-clipboard.md) | 06, 07, 09 | R10, C15 automated scope PASS; PARTIAL until T10-05 real Windows/Outlook paste is run. |
| 11 | [Settings, import/export nghiệp vụ và audit](specs/SPEC-11-settings-transfer.md) | [TEST-11](tests/TEST-11-settings-transfer.md) | 03, 04, 05, 06 | T11-01–06 PASS; aliases can be transferred but Reservation shorthand remains unverified; production content needs owner approval. |
| 12 | [An toàn dữ liệu và production hardening](specs/SPEC-12-privacy-security.md) | [TEST-12](tests/TEST-12-privacy-security.md) | 01, 02, 03, 07, 09, 10, 11 | PARTIAL; local automated scope run, production review/T12-06 deferred by SPEC-10 T10-05 and missing owner/proxy/backup review. |
| 13 | [Laptop server, Docker Compose, Cloudflare Tunnel và vận hành](specs/SPEC-13-deployment-operations.md) | [TEST-13](tests/TEST-13-deployment-operations.md) | 01–12 | Local artifacts validated; live host/release remains unrun. SPEC-08 shorthand and SPEC-10 Outlook gates affect operational acceptance. |

## 5. Traceability — tất cả 42 chức năng

| ID | Chức năng | Owner SPEC / TEST |
|---|---|---|
| R01 | Tìm từ khóa | SPEC-07 / TEST-07 |
| R02 | Gợi ý khi gõ | SPEC-07 / TEST-07 |
| R03 | Ghép nhiều chủ đề | SPEC-07 / TEST-07 |
| R04 | Tạo email hoàn chỉnh | SPEC-07 / TEST-07 |
| R05 | Điền thông tin bổ sung | SPEC-07 / TEST-07 |
| R06 | Áp dụng điều kiện | SPEC-07 / TEST-07 |
| R07 | Chọn ngôn ngữ | SPEC-07 / TEST-07 |
| R08 | Chỉnh sửa nội dung | SPEC-07 / TEST-07 |
| R09 | Xem trước email | SPEC-07 / TEST-07 |
| R10 | Sao chép sang Outlook | SPEC-10 / TEST-10 |
| R11 | Chữ ký tự động | SPEC-07 / TEST-07 |
| R12 | Mẫu yêu thích | SPEC-07 / TEST-07 |
| C01 | Nhập một dòng booking | SPEC-08 / TEST-08 |
| C02 | Nhận diện tên khách | SPEC-08 / TEST-08 |
| C03 | Nhận diện ngày lưu trú | SPEC-08 / TEST-08 |
| C04 | Nhận diện mã hạng phòng | SPEC-08 / TEST-08 |
| C05 | Nhận diện số phòng | SPEC-08 / TEST-08 |
| C06 | Đọc giá viết tắt | SPEC-08 / TEST-08 |
| C07 | Nhận diện mã phụ thu | SPEC-08 / TEST-08 |
| C08 | Lấy giá phụ thu đã lưu | SPEC-09 / TEST-09 |
| C09 | Lấy điều khoản tương ứng | SPEC-09 / TEST-09 |
| C10 | Chọn Resort / Villa | SPEC-09 / TEST-09 |
| C11 | Chọn Anh / Việt | SPEC-09 / TEST-09 |
| C12 | Tạo thư theo mẫu CFM | SPEC-09 / TEST-09 |
| C13 | Cảnh báo thiếu thông tin | SPEC-09 / TEST-09 |
| C14 | Xem trước và chỉnh sửa | SPEC-09 / TEST-09 |
| C15 | Sao chép toàn bộ thư | SPEC-10 / TEST-10 |
| S01 | Kho thông tin khách sạn | SPEC-04 / TEST-04 |
| S02 | Kho chính sách | SPEC-04 / TEST-04 |
| S03 | Bảng giá dịch vụ / phụ thu | SPEC-05 / TEST-05 |
| S04 | Từ điển mã hạng phòng | SPEC-05 / TEST-05 |
| S05 | Từ điển mã dịch vụ | SPEC-04 / TEST-04 |
| S06 | Ngày hiệu lực | SPEC-04 / TEST-04 |
| S07 | Thêm, sửa, duyệt dữ liệu | SPEC-04 / TEST-04 |
| S08 | Sao lưu kho thông tin | SPEC-11 / TEST-11 |
| S09 | Quản lý mẫu email | SPEC-06 / TEST-06 |
| S10 | Quản lý 4 mẫu CFM | SPEC-06 / TEST-06 |
| S11 | Thông tin thanh toán | SPEC-06 / TEST-06 |
| S12 | Quản lý chữ ký | SPEC-06 / TEST-06 |
| S13 | Xử lý trên server riêng | SPEC-12 / TEST-12 |
| S14 | Không lưu lịch sử khách | SPEC-12 / TEST-12 |
| S15 | Bảo vệ dữ liệu nội bộ | SPEC-03 / TEST-03 |

## 6. Coding agent contract

1. Đọc toàn bộ README (đặc biệt mục 3A) và SPEC/TEST liên quan trước khi code; chạy host preflight trên đúng máy nếu có quyền, không tự cài lại tool đã có. Kiểm tra repo hiện tại; không xóa công việc đã có. Nếu repo trống, khởi tạo theo SPEC-01. Tạo implementation plan và báo assumptions/blockers.
2. Làm từng SPEC theo thứ tự dependency; thêm test executable tương ứng (test Markdown là contract, không phải code). Chạy test thực tế và ghi status từng test ID. Database integration dùng PostgreSQL thật nhưng chỉ trên database kiểm thử cô lập, không gọi tài nguyên production. Synthetic fixtures/test accounts được phép trong test environment và phải tự cleanup; tuyệt đối không dùng customer/PII/payment data thật. Không đưa fixture records vào production migrations/seeds/UI/release artifacts; production empty/unconfigured state vẫn cần kiểm tra riêng. Không tự sửa tiêu chí để pass hoặc đánh PASS cho gate chưa chạy.
3. Hợp đồng API chung: JSON, same-origin, authenticated trừ health/login/landing; Zod validate server. HTTP 400 malformed, 401 unauthenticated, 403 unauthorized/CSRF, 404 unknown, 409 conflict, 413 oversized request, 422 business validation, 429 rate limit, 500 generic, 503 not ready. Error `{error:{code,message,issues?:[{field,code,message}]},requestId}`; không echo raw PII. Generate blocked có thể trả 422 kèm draft safe chỉ trong response no-store, UI không copy khi ready=false.
4. Business logic thuần deterministic; user input không tin cậy, no arbitrary templates/code execution. BRT chỉ hỗ trợ soạn email/CFM, không phải booking/pricing engine; tuyệt đối không tính giá phòng, tổng booking/phụ thu, thuế/VAT, chiết khấu hoặc công nợ. Giá phòng do nhân viên nhập; giá dịch vụ lấy từ catalog đã duyệt. Chỉ validate, chuẩn hóa định dạng và chèn giá trị có nguồn rõ vào template; parser không suy diễn hay tự điền dữ liệu thiếu. Nếu field tiền bắt buộc thiếu, trả missing field và không ready. Policy/price/template version có approval & effective date; thiếu hoặc mơ hồ phải báo rõ. Giá VND integer, dates ISO DATE, timezone business Asia/Ho_Chi_Minh. Không tự bịa số tiền, tên phòng, điều khoản, mã xác nhận.
5. Cấu trúc repo đề xuất:

```text
apps/web/             # Svelte SPA
apps/api/             # Hono routes, middleware, services
packages/contracts/   # Zod + shared types
packages/domain/      # parser, rules, rendering interfaces
packages/db/          # schema, migrations, repositories
specs/                # 13 specs (pack này)
tests/                # 13 test plans + executable unit/integration/e2e
ops/                  # runbook, compose, backup scripts
.github/workflows/    # CI
README.md
```

6. Dependencies phải pin lockfile, xác minh API và compatibility theo tài liệu chính thức/pinned version; không tự đoán version. Nếu stack không tương thích, báo nguyên nhân và lựa chọn sửa nhỏ nhất; không tự chuyển SQLite/Node/React hoặc cloud hosting.
7. Sau mỗi SPEC: báo file thay đổi, test command + kết quả, case chưa chạy, migration và rủi ro. Không tự commit/push/deploy khi chưa được yêu cầu. Không tạo credentials thật hoặc domain/tunnel tự động. Không đánh dấu project ready khi chưa test.

### Prompt khởi động (copy cho AI coding agent)

```text
Read README.md and every SPEC/TEST pair. Implement BRT incrementally in dependency order, starting SPEC-01 and TEST-01. Preserve the chosen stack, 42-function scope, and security constraints. In production, never use fabricated business data, seed rows, demo accounts, invented hotel content, or fallback records; a fresh database remains empty and missing approved data yields an empty/unconfigured state. Synthetic fixtures and test accounts are allowed only in isolated test environments backed by real PostgreSQL; use no actual customer or sensitive data and automatically clean all fixture rows. Keep fixtures out of production migrations/seeds, production UI, and release artifacts. First read section 3A, inspect the actual host and existing repository, reuse verified installed tools, report missing prerequisites without reinstalling or modifying the OS automatically, list assumptions and blockers, and write an implementation plan. For each spec, implement production code and executable tests, run them, report actual evidence per test ID, and keep manual/deferred gates NOT RUN until verified. Do not invent production hotel policies, prices, bank details, credentials, or test results. Do not deploy, push, or expose a service without explicit approval. Do not start the next spec with failing prerequisite automated tests unless the owner accepts the blocker.
```

## 7. Open decisions / release gates

- Reservation xác nhận room/service dictionary, chính sách, đơn vị giá, ngày hiệu lực, biến bắt buộc, và 4 mẫu CFM từ nguồn thật đã duyệt trước production. Automated tests vẫn dùng synthetic fixtures cô lập; không dùng dữ liệu khách hàng/nhạy cảm thật hoặc đưa fixtures vào production/release.
- Grammar v1, role matrix, API names, schema, limits, retention, performance target và deployment runbook là thiết kế đề xuất, cần review trước production. Không có test code chạy sẵn trong pack. Số lượng user, tải thực và uptime chưa đo.
- Xác minh laptop/Ubuntu Desktop/Docker/driver/network; không format trước backup. Domain chưa chọn, tunnel chưa tạo. Kiểm thử Outlook rich clipboard thực tế, backup restore, HTTPS 4G, reboot/recovery, authorization, no PII persistence.
- Mọi xử lý dữ liệu thật và production release cần owner duyệt. Nếu chưa được duyệt, không thay nội dung production bằng dữ liệu demo/synthetic; chức năng liên quan ở trạng thái unconfigured và release bị chặn. Điều này không hạn chế synthetic fixtures trong isolated tests theo chính sách ở đầu README.

## 8. Nguồn và tài liệu kỹ thuật

- Phạm vi chức năng: `BRT_Final_Project_Specification_v1.2.pdf` (28/11/2026). Trang đính chính ở đầu file có hiệu lực từ 30/11/2026 và thay thế toàn bộ hướng dẫn demo/seed cùng dữ liệu minh họa ở các trang cũ; README này và các SPEC/TEST là nguồn hiện hành.
- Bốn mẫu CFM Word đã đối chiếu cấu trúc bảng (không đóng gói file gốc, không sao chép bank details): Resort EN/VI, Villa EN/VI. Wording/layout phải được Reservation nghiệm thu.
- Docs tham khảo cho agent khi triển khai: https://svelte.dev/docs/svelte/overview · https://hono.dev/docs/ · https://bun.sh/docs · https://orm.drizzle.team/docs/overview · https://www.postgresql.org/docs/ · https://www.better-auth.com/docs · https://docs.docker.com/compose/ · https://developers.cloudflare.com/tunnel/ · https://playwright.dev/docs/intro . Không coi links là bằng chứng compatibility đã test.

- Host baseline source: `baron-ubuntu-setup.sh` (script supplied to owner; SHA-256 `992fc53c3f47345de1453836e72117e8f7fd3e50766e77c22e5a846cca2e9462`). Inventory is derived from script contents, not a successful execution log.
