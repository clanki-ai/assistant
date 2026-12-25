import { z } from "zod";

export const AUTH_HINT_COOKIE = "ontology_auth_hint";
export const THEME_HINT_COOKIE = "ontology_theme";

export const themeModeSchema = z.enum(["light", "dark", "auto"]);
export type ThemeMode = z.infer<typeof themeModeSchema>;

export type AuthHintUser = {
  name: string;
  email: string;
  image?: string | undefined;
};

type AuthHint = {
  v: 1;
  signedIn: true;
  user: AuthHintUser;
};

export function parseThemeHint(value: string | undefined | null): ThemeMode | null {
  if (!value) {
    return null;
  }

  const parsed = themeModeSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function serializeAuthHint(user: AuthHintUser): string {
  const payload: AuthHint = {
    v: 1,
    signedIn: true,
    user,
  };

  return JSON.stringify(payload);
}

export function resolveThemeClass(mode: ThemeMode, prefersDark = false): "light" | "dark" {
  if (mode === "auto") {
    return prefersDark ? "dark" : "light";
  }

  return mode;
}

export const HINT_COOKIE_OPTIONS = {
  path: "/",
  sameSite: "lax" as const,
  maxAge: 60 * 60 * 24 * 365,
};

export const HINT_COOKIE_CLEAR_OPTIONS = {
  path: "/",
  sameSite: "lax" as const,
  maxAge: 0,
};
