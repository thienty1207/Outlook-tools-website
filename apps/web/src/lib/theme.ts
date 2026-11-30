export type Theme = "light" | "dark";

export function resolveTheme(savedPreference: string | null, systemPreference: Theme): Theme {
  return savedPreference === "light" || savedPreference === "dark"
    ? savedPreference
    : systemPreference;
}

export function nextTheme(currentTheme: Theme): Theme {
  return currentTheme === "light" ? "dark" : "light";
}
