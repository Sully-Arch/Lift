export type ThemeChoice = "system" | "light" | "dark";

const KEY = "lift-theme";
const COLORS = { light: "#f5f5f3", dark: "#0c0c0d" } as const;

/**
 * Runs inline in <head> before the first paint so there's no flash of the
 * wrong theme. Kept tiny and dependency-free on purpose.
 */
export const themeBootScript = `try{var t=localStorage.getItem("${KEY}");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

export function getTheme(): ThemeChoice {
  try {
    const t = localStorage.getItem(KEY);
    return t === "light" || t === "dark" ? t : "system";
  } catch {
    return "system";
  }
}

export function setTheme(choice: ThemeChoice) {
  const root = document.documentElement;
  if (choice === "system") {
    localStorage.removeItem(KEY);
    delete root.dataset.theme;
  } else {
    localStorage.setItem(KEY, choice);
    root.dataset.theme = choice;
  }
  syncThemeColor(choice);
}

/** Keep the iOS status bar / browser chrome in step with the chosen theme. */
export function syncThemeColor(choice: ThemeChoice = getTheme()) {
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    const isDarkTag = (m.getAttribute("media") ?? "").includes("dark");
    const color = choice === "system" ? (isDarkTag ? "dark" : "light") : choice;
    m.setAttribute("content", COLORS[color]);
  });
}
