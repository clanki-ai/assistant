import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { signInApi } from "@clanki/contracts/api/endpoints";

import { requireProviderName } from "#/lib/ai/service.ts";
import { cancelSignIn, startSignIn, waitForSignIn } from "#/lib/ai/sign-in.ts";

export const signInRoute = defineRoute(signInApi, {
  POST: ({ params, readBody }) =>
    Effect.gen(function* () {
      const name = yield* requireProviderName(params.provider);
      const { method } = yield* readBody();
      return yield* startSignIn(name, method);
    }),
  GET: ({ params }) =>
    Effect.gen(function* () {
      yield* waitForSignIn(yield* requireProviderName(params.provider));
      return { signedIn: true };
    }),
  DELETE: ({ params }) =>
    Effect.gen(function* () {
      yield* cancelSignIn(yield* requireProviderName(params.provider));
      return { cancelled: true };
    }),
});
