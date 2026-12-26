import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { signInCodeApi } from "@clanki/contracts/api/endpoints";

import { requireProviderName } from "#/lib/ai/service.ts";
import { submitSignInCode } from "#/lib/ai/sign-in.ts";
import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";

export const signInCodeRoute = defineRoute(signInCodeApi, {
  POST: async ({ request, params, readBody }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.gen(function* () {
        const { code } = yield* readBody();
        yield* submitSignInCode(yield* requireProviderName(params.provider), code);
        return apiSuccess({ received: true });
      }),
    ),
});
