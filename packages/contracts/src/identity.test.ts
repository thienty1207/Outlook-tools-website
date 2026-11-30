import { describe, expect, test } from "bun:test";
import { createAdminUserSchema, initialAdminSchema } from "./identity";

describe("SPEC-03 account input contracts", () => {
  test("normalizes email and rejects malformed or unexpected account fields", () => {
    expect(createAdminUserSchema.parse({
      name: "  Synthetic test editor  ",
      email: "EDITOR@example.invalid",
      password: "synthetic-test-password",
      role: "editor",
    })).toEqual({
      name: "Synthetic test editor",
      email: "editor@example.invalid",
      password: "synthetic-test-password",
      role: "editor",
    });
    expect(createAdminUserSchema.safeParse({
      name: "Synthetic",
      email: "not-an-email",
      password: "short",
      role: "root",
      disabled: false,
    }).success).toBe(false);
  });

  test("requires a longer password when creating the first administrator", () => {
    const base = { name: "Synthetic administrator", email: "admin@example.invalid" };
    expect(initialAdminSchema.safeParse({ ...base, password: "test-short-password" }).success).toBe(true);
    expect(initialAdminSchema.safeParse({ ...base, password: "short" }).success).toBe(false);
  });
});
