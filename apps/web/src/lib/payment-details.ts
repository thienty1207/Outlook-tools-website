export function parsePaymentProfileDetailsInput(source: string): Record<string, string> | null {
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    return null;
  }

  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const entries = Object.entries(value);
  if (entries.length < 1 || entries.length > 20) return null;

  const result: Record<string, string> = {};
  for (const [key, fieldValue] of entries) {
    if (!/^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(key) || typeof fieldValue !== "string") return null;
    const normalized = fieldValue.trim();
    if (normalized.length < 1 || normalized.length > 240) return null;
    result[key] = normalized;
  }

  return result;
}
