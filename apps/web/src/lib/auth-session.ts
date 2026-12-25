import { getConfig } from "#/config/index.ts";
import { getDb } from "#/db/index.ts";
import { readSessionCookie } from "#/lib/auth/cookie.ts";
import { findSession, type Session } from "#/lib/auth/sessions.ts";

export async function getSessionFromRequest(request: Request): Promise<Session | null> {
  const token = readSessionCookie(request, getConfig().auth.trustedOrigins);
  return token ? findSession(getDb(), token) : null;
}
