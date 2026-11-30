import { describe, expect, test } from "bun:test";
import { parseTrustedProxyAddresses, resolveClientAddress } from "../src/client-address";

describe("trusted proxy client address resolution", () => {
  test("fails when the server cannot identify a socket peer", () => {
    const request = new Request("http://localhost/");
    expect(() => resolveClientAddress(request, undefined, [])).toThrow(
      "Client socket address is unavailable.",
    );
  });

  test("parses only valid, explicit IP literals without duplicates", () => {
    expect(parseTrustedProxyAddresses(undefined)).toEqual([]);
    expect(parseTrustedProxyAddresses(" 172.20.0.8, 2001:db8::8,172.20.0.8 ")).toEqual([
      "172.20.0.8",
      "2001:db8::8",
    ]);
    expect(() => parseTrustedProxyAddresses("172.20.0.8,not-an-ip")).toThrow(
      "Invalid trusted proxy address list.",
    );
  });

  test("uses the socket peer unless its exact address is explicitly trusted", () => {
    const request = new Request("http://localhost/", {
      headers: { "cf-connecting-ip": "198.51.100.17", "x-forwarded-for": "203.0.113.55" },
    });

    expect(resolveClientAddress(request, "172.20.0.8", [])).toBe("172.20.0.8");
    expect(resolveClientAddress(request, "172.20.0.8", ["172.20.0.9"])).toBe("172.20.0.8");
    expect(resolveClientAddress(request, "172.20.0.8", ["172.20.0.8"])).toBe("198.51.100.17");
  });

  test("rejects absent, malformed, or comma-separated addresses from a trusted proxy", () => {
    for (const forwardedAddress of [undefined, "", "not-an-ip", "198.51.100.17, 203.0.113.55"]) {
      const request = new Request("http://localhost/", {
        headers: forwardedAddress ? { "cf-connecting-ip": forwardedAddress } : {},
      });
      expect(() => resolveClientAddress(request, "172.20.0.8", ["172.20.0.8"])).toThrow(
        "Trusted ingress proxy did not provide a valid client IP.",
      );
    }
  });

  test("uses IPv4 and IPv6 literals supplied by the trusted proxy", () => {
    for (const forwardedAddress of ["198.51.100.17", "2001:db8::17"]) {
      const request = new Request("http://localhost/", {
        headers: { "cf-connecting-ip": forwardedAddress },
      });
      expect(resolveClientAddress(request, "172.20.0.8", ["172.20.0.8"])).toBe(forwardedAddress);
    }
  });
});
