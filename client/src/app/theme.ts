export type Theme = "default" | "light" | "dark";

export const themePreferenceKey: string = "ai-persona.theme";

export function readTheme(): Theme {
  try {
    const saved: string | null = window.localStorage.getItem(themePreferenceKey);
    return saved === "light" || saved === "dark" ? saved : "default";
  } catch {
    return "default";
  }
}

export function applyTheme(theme: Theme): void {
  if (theme === "default") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}

export function saveTheme(theme: Theme): void {
  applyTheme(theme);
  try {
    window.localStorage.setItem(themePreferenceKey, theme);
  } catch {
    // The active theme still works if browser storage is disabled.
  }
}
