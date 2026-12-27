import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { signInApi } from "@clanki/contracts/api/endpoints";

import { requireProviderName } from "#/lib/ai/service.ts";
import { cancelSignIn, startSignIn, waitForSignIn } from "#/lib/ai/sign-in.ts";
import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";

export const signInRoute = defineRoute(signInApi, {
  POST: async ({ request, params, readBody }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.gen(function* () {
        const name = yield* requireProviderName(params.provider);
        const { method } = yield* readBody();
        return apiSuccess(yield* startSignIn(name, method));
      }),
    ),
  GET: async ({ request, params }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.gen(function* () {
        yield* waitForSignIn(yield* requireProviderName(params.provider));
        return apiSuccess({ signedIn: true });
      }),
    ),
  DELETE: async ({ request, params }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.gen(function* () {
        yield* cancelSignIn(yield* requireProviderName(params.provider));
        return apiSuccess({ cancelled: true });
      }),
    ),
});
