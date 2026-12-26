import { PROVIDER_NAMES } from "@clanki/providers";
import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { aiProvidersApi } from "@clanki/contracts/api/endpoints";

import { untilStopped } from "#/lib/ai/requests.ts";
import { AiProviders, requireProviderName } from "#/lib/ai/service.ts";
import { chooseAiProvider, loadAiSettings } from "#/lib/ai/settings.ts";
import { getSignInStep } from "#/lib/ai/sign-in.ts";
import type { ProviderInfo } from "@clanki/contracts/api/schemas";
import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";

export const aiProvidersRoute = defineRoute(aiProvidersApi, {
  /** How every provider is doing on the server. */
  GET: async ({ request }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.gen(function* () {
        const ai = yield* AiProviders;
        const settings = yield* loadAiSettings;
        const describe = Effect.fnUntraced(function* (name: (typeof PROVIDER_NAMES)[number]) {
          const provider = yield* ai.get(name);
          const info: ProviderInfo = {
            name,
            displayName: provider.displayName,
            isChosen: settings.provider === name,
            models: settings.models[name] ?? { chat: null, automation: null },
            status: yield* untilStopped(provider.status),
            sharesSignIn: provider.sharesSignIn,
            signIn: yield* getSignInStep(name),
          };
          return info;
        });
        return apiSuccess(
          yield* Effect.forEach(PROVIDER_NAMES, describe, { concurrency: "unbounded" }),
        );
      }),
    ),
  PATCH: async ({ request, readBody }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.gen(function* () {
        const { provider } = yield* readBody();
        yield* chooseAiProvider(yield* requireProviderName(provider));
        return apiSuccess({ provider });
      }),
    ),
});
