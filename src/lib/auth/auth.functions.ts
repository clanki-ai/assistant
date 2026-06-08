import { createServerFn } from "@tanstack/react-start";

import { clearSessionCookie, readSessionToken } from "#/lib/auth/session-cookie.ts";
import { getSessionByToken, revokeSessionByToken } from "#/lib/auth/sessions.ts";

import type { AuthUser } from "#/lib/auth/types.ts";

export const getAuthUser = createServerFn({ method: "GET" }).handler(
  async (): Promise<AuthUser | null> => {
    const token = readSessionToken();
    if (!token) return null;

    const session = await getSessionByToken(token);
    return session?.user ?? null;
  },
);

export const logout = createServerFn({ method: "POST" }).handler(async () => {
  const token = readSessionToken();
  if (token) {
    await revokeSessionByToken(token);
  }

  clearSessionCookie();
  return { ok: true as const };
});
