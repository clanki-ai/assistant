import { PROVIDER_NAMES } from "@clanki/providers";
import { createFileRoute } from "@tanstack/react-router";

import { getProvider, requireProviderName } from "#/lib/ai/index.ts";
import { chooseAiProvider, loadAiSettings } from "#/lib/ai/settings.ts";
import { getSignInStep } from "#/lib/ai/sign-in.ts";
import { chooseProviderSchema, type ProviderInfo } from "@clanki/contracts/api/schemas";
import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess, parseApiBody } from "#/lib/api/response.ts";

export const Route = createFileRoute("/api/ai-provider")({
  server: {
    handlers: {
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
                status: await provider.status(),
                sharesSignIn: provider.sharesSignIn,
                signIn: getSignInStep(name),
              };
            }),
          );
          return apiSuccess(providers);
        }),
      PATCH: async ({ request }) =>
        runAuthenticatedApiHandler(request, async () => {
          const { provider } = await parseApiBody(request, chooseProviderSchema);
          await chooseAiProvider(requireProviderName(provider));
          return apiSuccess({ provider });
        }),
    },
  },
});
