type Theme = "light" | "dark";

const THEME_KEY = "nexly-theme";

/** Восстанавливает выбранную тему или берёт системную. */
export function initTheme(): void {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(THEME_KEY);
  } catch {
    // В приватном режиме хранилище может быть недоступно.
  }
  document.documentElement.dataset.theme = saved === "light" || saved === "dark"
    ? saved
    : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/**
 * Переключает тему Nexly и сохраняет выбор.
 * @returns Новая тема.
 */
export function toggleTheme(): Theme {
  const root = document.documentElement;
  const theme = root.dataset.theme === "dark" ? "light" : "dark";
  root.dataset.theme = theme;
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Тема действует до перезагрузки, если хранилище закрыто.
  }
  document.dispatchEvent(new CustomEvent("theme-changed", { detail: theme }));
  return theme;
}
