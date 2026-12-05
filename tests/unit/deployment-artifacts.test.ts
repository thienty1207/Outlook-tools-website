import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";

const read = (path: string) => readFile(new URL(path, import.meta.url), "utf8");

describe("SPEC-13 deployment artifacts", () => {
  test("builds a pinned multi-stage image and runs as a non-root user", async () => {
    const dockerfile = await read("../../Dockerfile");

    expect(dockerfile).toContain("oven/bun:1.4.5-alpine");
    expect(dockerfile).toMatch(/FROM .* AS build/);
    expect(dockerfile).toMatch(/USER bun/);
    expect(dockerfile).toContain("--production");
    expect(dockerfile).toContain("/app/apps/api/dist");
    expect(dockerfile).toContain("/app/apps/web/dist");
  });

  test("packages Bun workspace dependency links and the one-time admin bootstrap command", async () => {
    const dockerfile = await read("../../Dockerfile");
    const entrypoint = await read("../../ops/docker-entrypoint.sh");
    const compose = await read("../../compose.yaml");
    const runbook = await read("../../ops/runbook.md");

    expect(dockerfile).toContain("/app/apps/api/node_modules");
    expect(dockerfile).toContain("/app/packages/db/node_modules");
    expect(dockerfile).toContain("/app/apps/api/src ./apps/api/src");
    expect(entrypoint).toContain("provision-admin");
    expect(compose).toContain("admin-provisioner:");
    expect(compose).toMatch(/admin-provisioner:[\s\S]*?networks:\s*- database/);
    expect(runbook).toContain("admin-provisioner");
    expect(runbook).toContain("`provision-admin` command");
    expect(runbook).toContain("explicit least-privilege table grants");
    expect(runbook).toContain("app role receives no `CREATE` privilege");
  });

  test("keeps Compose internal, isolated, secret-backed and migrator separate", async () => {
    const compose = await read("../../compose.yaml");

    expect(compose).not.toMatch(/^\s*ports\s*:/m);
    expect(compose).toMatch(/ingress:[\s\S]*?external:\s*true/);
    expect(compose).toMatch(/database:[\s\S]*?external:\s*true/);
    expect(compose).toContain("brt-app");
    expect(compose).toContain("read_only: true");
    expect(compose).toContain("cap_drop:");
    expect(compose).toContain("migrator:");
    expect(compose).toContain("profiles:");
    expect(compose).toContain("brt_database_url");
    expect(compose).toContain("brt_migration_database_url");
    expect(compose).toContain("brt_auth_secret");
  });

  test("keeps test fixtures, local secrets and private templates out of the image", async () => {
    const ignore = await read("../../.dockerignore");

    expect(ignore).toContain("tests/");
    expect(ignore).toContain("**/*.test.ts");
    expect(ignore).toContain("**/*.spec.ts");
    expect(ignore).toContain(".env");
    expect(ignore).toContain("secrets/");
    expect(ignore).toContain("BRT_Spec_Pack_v1.2/");
    expect(ignore).toContain(".superpowers/");
  });

  test("documents empty production configuration and CI gates", async () => {
    const env = await read("../../.env.example");
    const workflow = await read("../../.github/workflows/ci.yml");
    const runbook = await read("../../ops/runbook.md");

    expect(env).toContain("BRT_PRODUCTION_APP_ORIGIN=");
    expect(env).toContain("BRT_PRODUCTION_TRUSTED_PROXY_ADDRESSES=");
    expect(env).not.toMatch(/(?:password|token|secret)[ \t]*=[ \t]*\S+/im);
    for (const gate of ["test:unit", "test:database", "test:integration", "test:e2e:browser", "typecheck", "lint", "build"]) {
      expect(workflow).toContain(gate);
    }
    expect(workflow).toContain("postgres:");
    expect(workflow).toContain("postgres:16.16-alpine");
    expect(workflow).toContain("bun-version: 1.4.5");
    expect(workflow).toContain("127.0.0.1:5432:5432");
    expect(workflow).toContain("playwright install --with-deps chromium");
    expect(runbook).toContain("docker compose --profile operations run --rm migrator");
    expect(runbook).toContain("pg_dump");
    expect(runbook).toContain("T10-05");
    expect(runbook).toContain("Reservation");
  });
});
