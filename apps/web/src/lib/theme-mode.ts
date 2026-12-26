import { useEffect, useSyncExternalStore } from "react";

import type { ThemeMode } from "#/lib/theme.ts";

const modeListeners = new Set<() => void>();

function subscribeToMode(listener: () => void) {
  modeListeners.add(listener);
  return () => {
    modeListeners.delete(listener);
  };
}

function readStoredMode(): ThemeMode {
  const stored = window.localStorage.getItem("theme");
  if (stored === "light" || stored === "dark" || stored === "auto") {
    return stored;
  }

  return "auto";
}

function applyThemeMode(mode: ThemeMode) {
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const resolved = mode === "auto" ? (prefersDark ? "dark" : "light") : mode;

  document.documentElement.classList.remove("light", "dark");
  document.documentElement.classList.add(resolved);

  if (mode === "auto") {
    delete document.documentElement.dataset.theme;
  } else {
    document.documentElement.dataset.theme = mode;
  }

  document.documentElement.style.colorScheme = resolved;
}

export function setThemeMode(mode: ThemeMode) {
  window.localStorage.setItem("theme", mode);
  applyThemeMode(mode);
  for (const listener of modeListeners) {
    listener();
  }
}

export function useThemeMode() {
  const mode = useSyncExternalStore<ThemeMode>(subscribeToMode, readStoredMode, () => "auto");

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- applies the stored mode to the page
  useEffect(() => applyThemeMode(readStoredMode()), []);

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- follows the system theme in auto mode
  useEffect(() => {
    if (mode !== "auto") {
      // oxlint-disable-next-line unicorn/no-useless-undefined -- the other path returns a function
      return undefined;
    }

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyThemeMode("auto");

    media.addEventListener("change", onChange);
    return () => {
      media.removeEventListener("change", onChange);
    };
  }, [mode]);

  return mode;
}
