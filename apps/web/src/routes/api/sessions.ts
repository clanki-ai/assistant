import { createFileRoute } from "@tanstack/react-router";

import { getConfig, replaceLocalSecret } from "#/config/index.ts";
import { getDb } from "#/db/index.ts";
import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { formatSessionCookie } from "#/lib/auth/cookie.ts";
import { deleteAllSessions } from "#/lib/auth/sessions.ts";

export const Route = createFileRoute("/api/sessions")({
  server: {
    handlers: {
      /** Ends all access, also of someone who has a copy of the local secret. */
      DELETE: ({ request }) =>
        runAuthenticatedApiHandler(request, async () => {
          replaceLocalSecret();
          await deleteAllSessions(getDb());
          const cookie = formatSessionCookie(request, getConfig().auth.trustedOrigins, null);
          return new Response(null, { status: 204, headers: { "set-cookie": cookie } });
        }),
    },
  },
});
