import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { sessionsApi } from "@clanki/contracts/api/endpoints";

import { replaceLocalSecret } from "#/config/index.ts";
import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiNoContent } from "#/lib/api/response.ts";
import { formatSessionCookie } from "#/lib/auth/cookie.ts";
import { getTrustedOrigins } from "#/lib/auth/phone-address.ts";
import { deleteAllSessions } from "#/lib/auth/sessions.ts";

export const sessionsRoute = defineRoute(sessionsApi, {
  /** Ends all access, also of someone who has a copy of the local secret. */
  DELETE: ({ request }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.gen(function* () {
        replaceLocalSecret();
        yield* deleteAllSessions;
        const cookie = formatSessionCookie(request, yield* getTrustedOrigins, null);
        return apiNoContent({ "set-cookie": cookie });
      }),
    ),
});
