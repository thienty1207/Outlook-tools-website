# SPEC-03 identity completion — design

## Intent

Complete identity, authorization, account lifecycle, and login UI without starting SPEC-04. Preserve SPEC-01 and SPEC-02 accepted behavior, the 42 business functions, and the locked Bun/Svelte/Hono/PostgreSQL/Drizzle/Better Auth stack.

## Approaches

1. **Chosen: extend the current Better Auth + Hono implementation.** Add one SPEC-03 migration, PostgreSQL-backed login throttling, shared Hono auth/RBAC/ownership middleware, and a one-time provisioning command. This reuses the selected stack, makes security decisions testable, and works without adding a service or dependency.
2. Use Better Auth's admin plugin and in-memory throttling. Rejected because it would introduce a second role model and lose rate-limit state on restart or across processes.
3. Add a separate identity service/cache. Rejected because it changes the locked stack and adds deployment/operations work unrelated to the requested scope.

## Behavior

- Public sign-up stays disabled. Initial administrator provisioning is an explicit command that requires supplied email/password, succeeds only while the user table is empty, takes a PostgreSQL advisory lock, and never prints the password.
- Admins can create users, change roles, disable/enable users, and reset passwords. There are no default users/passwords. Self-disable/self-demotion is rejected. Password/role/disable changes revoke every session for the affected account transactionally.
- Every protected API uses one session middleware. Role checks are server-side. Resource ownership middleware receives the owner ID from its actual feature repository; until those feature APIs exist, TEST-03 exercises the middleware against test-only harness routes, never production business endpoints.
- Same-origin mutations require an exact configured Origin. Login is throttled for normalized account and client address using HMAC-derived keys in PostgreSQL; the peer budget is checked before reading the body, sign-in bodies are capped at 16 KiB, and a blocked peer causes no new account-scope rows. Production requires an exact `TRUSTED_PROXY_ADDRESSES` allowlist; only the matching socket peer may supply one valid `CF-Connecting-IP` address. Missing/invalid client or socket addresses fail closed with 503, and `X-Forwarded-For` is ignored. The real proxy and ingress isolation are deferred to SPEC-13/T13-03.
- Cookies remain HttpOnly and SameSite=Lax, and Secure in production. A database migration adds account disable state and login-limit storage without rewriting existing SPEC-02 rows.
- Svelte provides real login/logout, authenticated workspace loading/error/empty states, role-aware navigation, and client-side guards for workspace/admin paths; API middleware remains the security boundary. Admin user controls use real admin endpoints.
- Login redirect targets are parsed as URLs against the current origin and rejected if URL normalization changes the origin.
- SPEC-04 approval, SPEC-06 payment/signature, and SPEC-07 favorite ownership behavior remains owned by those specifications. Add explicit integration acceptance gates there.

## Non-goals and constraints

- No SPEC-04 implementation, approval workflow, catalog/payment endpoint, email/CFM feature, invented business payload, mock production endpoint, demo account, or fixture in production source/build.
- Synthetic users and business-shaped rows exist only in isolated PostgreSQL tests and are automatically removed.
- Production admin bootstrap values are supplied by the operator at execution time; no credential is committed or included in examples.

## Verification

Each component is implemented test-first. TEST-03 uses real isolated PostgreSQL for auth and account lifecycle, test-only Hono middleware harnesses for independent authorization/ownership checks, and Playwright against the real UI. Finish with SPEC-01/02 regression, typecheck, lint, web/API builds, code review, and Codex Security diff review. Record any later-spec integration checks as gates in the owning spec/test.
