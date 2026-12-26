import { useEffect, useSyncExternalStore } from "react";

type ThemeMode = "light" | "dark" | "auto";

const listeners = new Set<() => void>();
const prefersDark = window.matchMedia("(prefers-color-scheme: dark)");

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function readMode(): ThemeMode {
  const stored = window.localStorage.getItem("theme");
  return stored === "light" || stored === "dark" ? stored : "auto";
}

export function setThemeMode(mode: ThemeMode) {
  window.localStorage.setItem("theme", mode);
  for (const listener of listeners) {
    listener();
  }
}

/** The theme that the user chose. The page has it while a component uses this. */
export function useThemeMode() {
  const mode = useSyncExternalStore(subscribe, readMode);

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- follows the choice, and the theme of the system
  useEffect(() => {
    const apply = () => {
      const isDark = mode === "auto" ? prefersDark.matches : mode === "dark";
      document.documentElement.classList.toggle("dark", isDark);
      document.documentElement.style.colorScheme = isDark ? "dark" : "light";
    };
    apply();
    prefersDark.addEventListener("change", apply);
    return () => prefersDark.removeEventListener("change", apply);
  }, [mode]);

  return mode;
}
