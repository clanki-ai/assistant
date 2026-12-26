import * as Effect from "effect/Effect";

import { getTrustedOrigins } from "#/lib/auth/phone-address.ts";
import { readSessionCookie } from "#/lib/auth/cookie.ts";
import { findSession } from "#/lib/auth/sessions.ts";

/** The token of the phone app. With this header, the cookie does not count, whatever the header says. */
function readBearerToken(authorization: string): string {
  return /^Bearer (\S+)$/i.exec(authorization)?.[1] ?? "";
}

export const getSessionFromRequest = Effect.fnUntraced(function* (request: Request) {
  const authorization = request.headers.get("authorization");
  if (authorization !== null) {
    return yield* findSession(readBearerToken(authorization), "bearer");
  }
  const token = readSessionCookie(request, yield* getTrustedOrigins);
  return token ? yield* findSession(token, "cookie") : null;
});
