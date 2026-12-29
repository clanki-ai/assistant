import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { signOutApi } from "@clanki/contracts/api/endpoints";

import { untilStopped } from "#/lib/ai/requests.ts";
import { getProvider } from "#/lib/ai/service.ts";

export const signOutRoute = defineRoute(signOutApi, {
  POST: ({ params }) =>
    Effect.gen(function* () {
      const provider = yield* getProvider(params.provider);
      yield* untilStopped(provider.signOut);
      return { signedOut: true };
    }),
});
