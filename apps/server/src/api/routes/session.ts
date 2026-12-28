/* oxlint-disable clanki/api-route-requires-session -- opens sessions, so `auth-policy.ts` lets it through */
import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { sessionApi } from "@clanki/contracts/api/endpoints";
import { API_VERSION } from "@clanki/contracts/api/schemas";

import { getConfig, getLocalSecret } from "#/config/index.ts";
import { runApiEffect } from "#/lib/api/effect.ts";
import { apiError, apiNoContent, apiSuccess } from "#/lib/api/response.ts";
import { getSessionFromRequest } from "#/lib/auth-session.ts";
import { formatSessionCookie } from "#/lib/auth/cookie.ts";
import { exchangeForSession } from "#/lib/auth/exchange.ts";
import { getTrustedOrigins } from "#/lib/auth/phone-address.ts";
import { deleteSession } from "#/lib/auth/sessions.ts";
import { describeGuest } from "#/lib/spaces/members.ts";

export const sessionRoute = defineRoute(sessionApi, {
  GET: ({ request }) =>
    runApiEffect(
      Effect.gen(function* () {
        const session = yield* getSessionFromRequest(request);
        if (!session) {
          return apiError("unauthorized", "This browser has no access yet", 401);
        }
        const guest = session.guest && (yield* describeGuest(session.guest.memberId));
        return apiSuccess({
          kind: session.kind,
          apiVersion: API_VERSION,
          ...(guest && { guest }),
        });
      }),
    ),
  POST: ({ request }) =>
    runApiEffect(
      Effect.gen(function* () {
        const auth = { ...getConfig().auth, trustedOrigins: yield* getTrustedOrigins };
        return yield* exchangeForSession(request, { auth, getLocalSecret });
      }),
      { uninterruptible: true },
    ),
  DELETE: ({ request }) =>
    runApiEffect(
      Effect.gen(function* () {
        const session = yield* getSessionFromRequest(request);
        if (session) {
          yield* deleteSession(session.id);
        }
        const cookie = formatSessionCookie(request, yield* getTrustedOrigins, null);
        return apiNoContent({ "set-cookie": cookie });
      }),
    ),
});
