import { getDb } from "@clanki/db";
import { getTrustedOrigins } from "#/lib/auth/phone-address.ts";
import { readSessionCookie } from "#/lib/auth/cookie.ts";
import { findSession, type Session } from "#/lib/auth/sessions.ts";

/** The token of the phone app. With this header, the cookie does not count, whatever the header says. */
function readBearerToken(authorization: string): string {
  return /^Bearer (\S+)$/i.exec(authorization)?.[1] ?? "";
}

export async function getSessionFromRequest(request: Request): Promise<Session | null> {
  const authorization = request.headers.get("authorization");
  if (authorization !== null) {
    return findSession(getDb(), readBearerToken(authorization), "bearer");
  }
  const token = readSessionCookie(request, getTrustedOrigins());
  return token ? findSession(getDb(), token, "cookie") : null;
}
