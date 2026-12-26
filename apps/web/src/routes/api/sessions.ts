import { createFileRoute } from "@tanstack/react-router";

import { replaceLocalSecret } from "#/config/index.ts";
import { getDb } from "@clanki/db";
import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { formatSessionCookie } from "#/lib/auth/cookie.ts";
import { getTrustedOrigins } from "#/lib/auth/phone-address.ts";
import { deleteAllSessions } from "#/lib/auth/sessions.ts";

export const Route = createFileRoute("/api/sessions")({
  server: {
    handlers: {
      /** Ends all access, also of someone who has a copy of the local secret. */
      DELETE: ({ request }) =>
        runAuthenticatedApiHandler(request, async () => {
          replaceLocalSecret();
          await deleteAllSessions(getDb());
          const cookie = formatSessionCookie(request, getTrustedOrigins(), null);
          return new Response(null, { status: 204, headers: { "set-cookie": cookie } });
        }),
    },
  },
});
