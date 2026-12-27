import { PROVIDER_NAMES } from "@clanki/providers";
import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { aiProvidersApi } from "@clanki/contracts/api/endpoints";

import { untilStopped } from "#/lib/ai/requests.ts";
import { getProvider } from "#/lib/ai/service.ts";
import { getSignInStep } from "#/lib/ai/sign-in.ts";
import type { ProviderInfo } from "@clanki/contracts/api/schemas";
import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";

export const aiProvidersRoute = defineRoute(aiProvidersApi, {
  GET: async ({ request }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.gen(function* () {
        const describe = Effect.fnUntraced(function* (name: (typeof PROVIDER_NAMES)[number]) {
          const provider = yield* getProvider(name);
          const info: ProviderInfo = {
            name,
            displayName: provider.displayName,
            status: yield* untilStopped(provider.status),
            sharesSignIn: provider.sharesSignIn,
            signInMethods: provider.signInMethods,
            signIn: yield* getSignInStep(name),
          };
          return info;
        });
        return apiSuccess(
          yield* Effect.forEach(PROVIDER_NAMES, describe, { concurrency: "unbounded" }),
        );
      }),
    ),
});
