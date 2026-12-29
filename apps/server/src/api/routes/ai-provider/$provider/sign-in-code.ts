import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { signInCodeApi } from "@clanki/contracts/api/endpoints";

import { requireProviderName } from "#/lib/ai/service.ts";
import { submitSignInCode } from "#/lib/ai/sign-in.ts";

export const signInCodeRoute = defineRoute(signInCodeApi, {
  POST: ({ params, readBody }) =>
    Effect.gen(function* () {
      const { code } = yield* readBody();
      yield* submitSignInCode(yield* requireProviderName(params.provider), code);
      return { received: true };
    }),
});
