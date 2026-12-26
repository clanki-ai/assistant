import { getDb } from "@clanki/db";
import { getTrustedOrigins } from "#/lib/auth/phone-address.ts";
import { readSessionCookie } from "#/lib/auth/cookie.ts";
import { findSession, type Session } from "#/lib/auth/sessions.ts";

export async function getSessionFromRequest(request: Request): Promise<Session | null> {
  const token = readSessionCookie(request, getTrustedOrigins());
  return token ? findSession(getDb(), token) : null;
}
