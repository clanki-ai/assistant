import { defineRoute } from "#/api/route.ts";

import { replaceLocalSecret } from "#/config/index.ts";
import { getDb } from "@clanki/db";
import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { formatSessionCookie } from "#/lib/auth/cookie.ts";
import { getTrustedOrigins } from "#/lib/auth/phone-address.ts";
import { deleteAllSessions } from "#/lib/auth/sessions.ts";

export const sessionsRoute = defineRoute("/api/sessions", {
  /** Ends all access, also of someone who has a copy of the local secret. */
  DELETE: ({ request }) =>
    runAuthenticatedApiHandler(request, async () => {
      replaceLocalSecret();
      await deleteAllSessions(getDb());
      const cookie = formatSessionCookie(request, getTrustedOrigins(), null);
      return new Response(null, { status: 204, headers: { "set-cookie": cookie } });
    }),
});
