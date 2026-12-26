import { PROVIDER_NAMES } from "@clanki/providers";
import { defineRoute } from "#/api/route.ts";
import { aiProvidersApi } from "@clanki/contracts/api/endpoints";

import { getProvider, requireProviderName } from "#/lib/ai/index.ts";
import { untilStopped } from "#/lib/ai/requests.ts";
import { chooseAiProvider, loadAiSettings } from "#/lib/ai/settings.ts";
import { getSignInStep } from "#/lib/ai/sign-in.ts";
import type { ProviderInfo } from "@clanki/contracts/api/schemas";
import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { runEffect } from "#/lib/services.ts";

export const aiProvidersRoute = defineRoute(aiProvidersApi, {
  /** How every provider is doing on the server. */
  GET: async ({ request }) =>
    runAuthenticatedApiHandler(request, async () => {
      const settings = await loadAiSettings();
      const providers = await Promise.all(
        PROVIDER_NAMES.map(async (name): Promise<ProviderInfo> => {
          const provider = getProvider(name);
          const models = settings.models[name];
          return {
            name,
            displayName: provider.displayName,
            isChosen: settings.provider === name,
            models: { chat: models?.chat ?? null, automation: models?.automation ?? null },
            status: await runEffect(untilStopped(provider.status)),
            sharesSignIn: provider.sharesSignIn,
            signIn: getSignInStep(name),
          };
        }),
      );
      return apiSuccess(providers);
    }),
  PATCH: async ({ request, readBody }) =>
    runAuthenticatedApiHandler(request, async () => {
      const { provider } = await readBody();
      await chooseAiProvider(requireProviderName(provider));
      return apiSuccess({ provider });
    }),
});
