import {
  AUTH_HINT_COOKIE,
  HINT_COOKIE_OPTIONS,
  type AuthHintUser,
  type ThemeMode,
  serializeAuthHint,
  THEME_HINT_COOKIE,
} from "#/lib/ui-hints.ts";

export function writeClientAuthHint(user: AuthHintUser) {
  if (typeof document === "undefined") {
    return;
  }

  const value = encodeURIComponent(serializeAuthHint(user));
  document.cookie = `${AUTH_HINT_COOKIE}=${value}; Path=/; Max-Age=${HINT_COOKIE_OPTIONS.maxAge}; SameSite=Lax`;
}

export function clearClientAuthHint() {
  if (typeof document === "undefined") {
    return;
  }

  document.cookie = `${AUTH_HINT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
}

export function writeClientThemeHint(mode: ThemeMode) {
  if (typeof document === "undefined") {
    return;
  }

  document.cookie = `${THEME_HINT_COOKIE}=${mode}; Path=/; Max-Age=${HINT_COOKIE_OPTIONS.maxAge}; SameSite=Lax`;
}
