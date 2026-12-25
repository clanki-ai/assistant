import { getCookie, setCookie } from "@tanstack/react-start/server";

import {
  AUTH_HINT_COOKIE,
  HINT_COOKIE_CLEAR_OPTIONS,
  HINT_COOKIE_OPTIONS,
  type AuthHintUser,
  type ThemeMode,
  parseThemeHint,
  resolveThemeClass,
  serializeAuthHint,
  THEME_HINT_COOKIE,
} from "#/lib/ui-hints.ts";

export function readServerThemeMode(): ThemeMode {
  return parseThemeHint(getCookie(THEME_HINT_COOKIE)) ?? "auto";
}

export function readServerThemeClass(): "light" | "dark" {
  return resolveThemeClass(readServerThemeMode());
}

export function setAuthHintCookie(user: AuthHintUser) {
  setCookie(AUTH_HINT_COOKIE, serializeAuthHint(user), {
    ...HINT_COOKIE_OPTIONS,
    httpOnly: false,
  });
}

export function clearAuthHintCookie() {
  setCookie(AUTH_HINT_COOKIE, "", {
    ...HINT_COOKIE_CLEAR_OPTIONS,
    httpOnly: false,
  });
}

export function readServerSidebarOpen(): boolean {
  return getCookie("sidebar_state") !== "false";
}
