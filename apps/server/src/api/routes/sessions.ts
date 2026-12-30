import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { sessionsApi } from "@clanki/contracts/api/endpoints";

import { replaceLocalSecret } from "#/config/index.ts";
import { apiNoContent } from "#/lib/api/response.ts";
import { signOutEverywhere } from "#/lib/auth/index.ts";

export const sessionsRoute = defineRoute(sessionsApi, {
  /** Ends all access, also of someone who has a copy of the local secret. */
  DELETE: ({ request }) =>
    Effect.gen(function* () {
      replaceLocalSecret();
      return apiNoContent({ "set-cookie": yield* signOutEverywhere(request) });
    }),
});
