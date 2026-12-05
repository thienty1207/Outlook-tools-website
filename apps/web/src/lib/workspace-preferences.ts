export type WorkspaceLocale = "vi" | "en";
export type WorkspacePreferences = { version: 1; propertyId: string; locale: WorkspaceLocale };

function storageKey(userId: string): string {
  return `brt.workspace-preferences.v1.${userId}`;
}

export function readWorkspacePreferences(userId: string): WorkspacePreferences | null {
  if (!userId) return null;
  try {
    const value = localStorage.getItem(storageKey(userId));
    if (!value) return null;
    const parsed = JSON.parse(value) as Partial<WorkspacePreferences>;
    if (parsed.version !== 1 || typeof parsed.propertyId !== "string" || (parsed.locale !== "vi" && parsed.locale !== "en")) return null;
    return { version: 1, propertyId: parsed.propertyId, locale: parsed.locale };
  } catch {
    return null;
  }
}

export function preferredWorkspaceProperty<T extends { id: string }>(properties: T[], userId: string, fallback = ""): string {
  const preferences = readWorkspacePreferences(userId);
  if (!preferences) return properties.some(({ id }) => id === fallback) ? fallback : "";
  return properties.some(({ id }) => id === preferences.propertyId) ? preferences.propertyId : "";
}

export function preferredWorkspaceLocale(userId: string, fallback: ""): WorkspaceLocale | "";
export function preferredWorkspaceLocale(userId: string, fallback: WorkspaceLocale): WorkspaceLocale;
export function preferredWorkspaceLocale(userId: string, fallback: WorkspaceLocale | ""): WorkspaceLocale | "" {
  return readWorkspacePreferences(userId)?.locale ?? fallback;
}

export function saveWorkspacePreferences(userId: string, preferences: WorkspacePreferences): void {
  localStorage.setItem(storageKey(userId), JSON.stringify(preferences));
}
