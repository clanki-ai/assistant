/* oxlint-disable clanki/api-route-requires-session -- opens sessions, so `auth-policy.ts` lets it through */
import { createFileRoute } from "@tanstack/react-router";

import { getConfig, getLocalSecret } from "#/config/index.ts";
import { getDb } from "@clanki/db";
import { apiError, apiSuccess, runApiHandler } from "#/lib/api/response.ts";
import { getSessionFromRequest } from "#/lib/auth-session.ts";
import { formatSessionCookie } from "#/lib/auth/cookie.ts";
import { exchangeForSession } from "#/lib/auth/exchange.ts";
import { createFailureLimiter } from "#/lib/auth/limiter.ts";
import { getTrustedOrigins } from "#/lib/auth/phone-address.ts";
import { deleteSession } from "#/lib/auth/sessions.ts";

const limiter = createFailureLimiter();

/** Works without a session, because it opens one. See `auth-policy.ts`. */
export const Route = createFileRoute("/api/session")({
  server: {
    handlers: {
      GET: ({ request }) =>
        runApiHandler(async () => {
          const session = await getSessionFromRequest(request);
          return session
            ? apiSuccess({ kind: session.kind, createdAt: session.createdAt })
            : apiError("unauthorized", "This browser has no access yet", 401);
        }),
      POST: ({ request }) =>
        runApiHandler(async () => {
          const auth = { ...getConfig().auth, trustedOrigins: getTrustedOrigins() };
          const options = { db: getDb(), auth, getLocalSecret, limiter };
          const cookie = await exchangeForSession(request, options);
          return new Response(null, { status: 204, headers: { "set-cookie": cookie } });
        }),
      DELETE: ({ request }) =>
        runApiHandler(async () => {
          const session = await getSessionFromRequest(request);
          if (session) {
            await deleteSession(getDb(), session.id);
          }
          const cookie = formatSessionCookie(request, getTrustedOrigins(), null);
          return new Response(null, { status: 204, headers: { "set-cookie": cookie } });
        }),
    },
  },
});
