import { defineRoute } from "#/api/route.ts";

import { getProvider, requireProviderName } from "#/lib/ai/index.ts";
import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess } from "#/lib/api/response.ts";

export const signOutRoute = defineRoute("/api/ai-provider/$provider/sign-out", {
  POST: async ({ request, params }) =>
    runAuthenticatedApiHandler(request, async () => {
      await getProvider(requireProviderName(params.provider)).signOut();
      return apiSuccess({ signedOut: true });
    }),
});
