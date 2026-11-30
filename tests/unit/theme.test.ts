import { describe, expect, test } from "bun:test";
import { nextTheme, resolveTheme } from "../../apps/web/src/lib/theme";

describe("theme preference", () => {
  test("uses a valid saved preference before the operating system setting", () => {
    expect(resolveTheme("dark", "light")).toBe("dark");
    expect(resolveTheme("light", "dark")).toBe("light");
  });

  test("uses the operating system setting when the saved value is missing or invalid", () => {
    expect(resolveTheme(null, "dark")).toBe("dark");
    expect(resolveTheme("system", "light")).toBe("light");
  });

  test("toggles between light and dark", () => {
    expect(nextTheme("light")).toBe("dark");
    expect(nextTheme("dark")).toBe("light");
  });
});
