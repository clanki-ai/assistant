import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { signOutApi } from "@clanki/contracts/api/endpoints";

import { untilStopped } from "#/lib/ai/requests.ts";
import { getProvider } from "#/lib/ai/service.ts";
import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";

export const signOutRoute = defineRoute(signOutApi, {
  POST: async ({ request, params }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.gen(function* () {
        const provider = yield* getProvider(params.provider);
        yield* untilStopped(provider.signOut);
        return apiSuccess({ signedOut: true });
      }),
    ),
});
