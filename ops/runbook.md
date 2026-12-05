# BRT deployment and operations runbook

This runbook describes the BRT project boundary only. It does not provision or change the shared proxy, database, tunnel, DNS, host firewall, host permissions, or any other application. Production deployment remains blocked until the owner approves the actual host, origin, proxy, storage, data sources, templates, rates, backup destination, and release checklist.

## Prerequisites

- Use the existing Bun 1.4.5 / PostgreSQL 16 stack. Do not install another runtime or database for BRT.
- The shared infrastructure owner must already provide the external Docker networks named by `BRT_INGRESS_NETWORK` and `BRT_DATABASE_NETWORK`. Attach the approved Caddy service only to the BRT ingress network; the connector/proxy must not join the database network.
- The shared PostgreSQL service must be reachable only on the private database network. Create a BRT database with separate least-privilege app and migration roles. The app role must not have database or schema `CREATE`; the migration role must not be a superuser.
- Verify the stable socket peer address that BRT sees from the ingress proxy. Set `BRT_PRODUCTION_TRUSTED_PROXY_ADDRESSES` only to observed, approved addresses. Do not guess a proxy IP or route around a missing allowlist.
- Confirm enough disk and memory for the image and shared services. Preserve at least the approved free-space guardrail; do not prune shared Docker resources.
- SPEC-08 Reservation shorthand compatibility and SPEC-10 T10-05 Windows/Outlook paste remain unaccepted. Their dependent operational checks stay deferred.

## Local preflight and image build

Use an isolated checkout and Docker context. Production configuration and secret files must not be copied into CI or a test environment. Copy `.env.example` to `.env` as the starting point. The production origin and trusted proxy fields are intentionally blank; keep them blank until the owner approves the origin and the actual ingress peer has been observed. Do not substitute a guessed or example address.

## Secret files

Create the `secrets/` directory on the deployment host only. Store these files outside Git with mode `0400`, owned by the non-root container UID `1000`:

- `database_url`: PostgreSQL URL for the BRT application role.
- `migration_database_url`: PostgreSQL URL for the separate BRT migration role.
- `auth_secret`: randomly generated authentication secret of at least 32 characters.

Never put real values in command arguments, shell history, CI, `.env.example`, issue reports, or logs. `.gitignore` and `.dockerignore` exclude the secrets directory. Rotate credentials if exposed. The container receives only the secret files explicitly mounted for that service; its application process runs as UID/GID 1000 with a read-only root filesystem and dropped Linux capabilities.

After owner-approved origin/proxy values and all required secret files exist, validate and build the BRT image:

```sh
docker compose config --quiet
docker compose build --pull
```

`docker compose config` checks syntax, interpolation and secret-file paths. It does not prove a live route, proxy identity or public isolation.

## Schema migration and application start

Back up the BRT database to the previously approved encrypted destination before each production migration. Do not use the business settings export as a PostgreSQL backup. Run the one-off migrator first; it validates the separate app/migrator roles, applies schema-only migrations, grants `USAGE` on `public`, and applies explicit least-privilege table grants for the operations BRT needs. The app role receives no `CREATE` privilege or `DELETE` on users/signatures; the utility revokes stale direct DELETE grants on those tables. When a migration adds an application table, update the grant allowlist in the migration utility; it does not grant broad default privileges to future tables. Then provision the first owner-supplied administrator through the database-only operations service:

```sh
docker compose --profile operations run --rm migrator
docker compose --profile operations run --rm -it admin-provisioner
docker compose up -d --no-deps app
docker compose ps
docker compose logs --tail=100 app
```

The `provision-admin` command prompts for the administrator name and email, then reads and confirms a 16–128 character password without echoing it. It creates no default account or credentials and closes once any user row exists. The one-off provisioner joins only the private database network and uses the application role. Keep the interactive session attached to a trusted terminal.

The app has no published host port. The pre-existing ingress proxy reaches the `brt-app:3000` alias on its dedicated external network. The database and one-off migrator use only the private database network. Do not add a direct host route, public port, wildcard origin, or database/proxy admin endpoint.

Verify `/api/health/live` and `/api/health/ready` through the approved internal route. Readiness queries the migrated `user` table using the app role, so `SELECT 1` alone cannot report a fresh or permission-broken database as ready. Confirm HTTPS and authentication from an approved external test client, and verify an unknown host returns 404. Local Compose success does not prove public routing or TLS.

## Restart, rollback, and outage

- Inspect `docker compose ps`, health status, and bounded app logs. The health check contains no business payload. Do not enable request-body logging or collect guest content in traces.
- Restart only BRT with `docker compose restart app`. Do not restart shared Caddy, Cloudflare Tunnel, PostgreSQL, or other application services for a BRT issue.
- Roll back by setting `BRT_IMAGE` to the last approved immutable image tag, then recreate only the BRT app. Do not roll back a schema migration by deleting tables or volumes; use an owner-approved restore plan.
- If the app is down, first check the BRT app health and the existing shared service status. Report network, power, database, or tunnel outage separately; local health checks do not establish public uptime.
- Revoke leaked credentials and rotate the auth/database secret through the approved owner process. Do not print secrets while investigating.

## PostgreSQL backup and restore

Use `pg_dump --format=custom` against the BRT database and store the encrypted result on an approved destination separate from the server SSD. Do not copy the live PostgreSQL data directory and do not include other applications' databases. The schedule, retention, backup target, RPO/RTO, and restore approval are not configured by this repository.

Restore only into a separate, isolated BRT test database first. Compare schema and row/revision counts without copying customer data into test output; run the approved restore checklist and clean up the isolated database afterward. A successful local dump is not a production restore test.

## Release gates still open

- SPEC-08 real Reservation shorthand: a complete synthetic example and delimiter must be supplied and tested before claiming compatibility.
- SPEC-10 T10-05: real paste behavior must be checked on the target Windows/Outlook client. Browser clipboard tests do not satisfy this gate.
- SPEC-12 T12-06 and clipboard-related acceptance remain deferred until the Outlook gate, proxy review, owner approval, and backup policy are complete.
- SPEC-13 host restart, public HTTPS/4G route, trusted-proxy spoof checks, shared-app isolation, backup/restore, performance, laptop power/reboot checks, and owner release sign-off require the approved live environment and remain unrun here.
- Production remains unconfigured until approved templates and business configuration are entered by an administrator. Migrations and a fresh production database contain schema only and no business rows or demo accounts.
