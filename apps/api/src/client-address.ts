import { isIP } from "node:net";

const forwardedClientIpHeader = "cf-connecting-ip";

export function parseTrustedProxyAddresses(raw: string | undefined): string[] {
  if (!raw?.trim()) return [];
  const addresses = raw.split(",").map((address) => address.trim());
  if (addresses.some((address) => !address || isIP(address) === 0)) {
    throw new Error("Invalid trusted proxy address list.");
  }
  return [...new Set(addresses)];
}

export function resolveClientAddress(
  request: Request,
  socketAddress: string | undefined,
  trustedProxyAddresses: ReadonlySet<string> | readonly string[],
): string {
  const peerAddress = socketAddress?.trim();
  if (!peerAddress || isIP(peerAddress) === 0) {
    throw new Error("Client socket address is unavailable.");
  }
  const trusted = trustedProxyAddresses instanceof Set
    ? trustedProxyAddresses
    : new Set(trustedProxyAddresses);
  if (!trusted.has(peerAddress)) return peerAddress;

  const forwardedAddress = request.headers.get(forwardedClientIpHeader)?.trim();
  if (forwardedAddress && isIP(forwardedAddress) !== 0) return forwardedAddress;
  throw new Error("Trusted ingress proxy did not provide a valid client IP.");
}
