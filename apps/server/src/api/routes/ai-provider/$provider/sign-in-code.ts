import { defineRoute } from "#/api/route.ts";
import { signInCodeApi } from "@clanki/contracts/api/endpoints";

import { requireProviderName } from "#/lib/ai/index.ts";
import { submitSignInCode } from "#/lib/ai/sign-in.ts";
import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess } from "#/lib/api/response.ts";

export const signInCodeRoute = defineRoute(signInCodeApi, {
  POST: async ({ request, params, readBody }) =>
    runAuthenticatedApiHandler(request, async () => {
      const { code } = await readBody();
      submitSignInCode(requireProviderName(params.provider), code);
      return apiSuccess({ received: true });
    }),
});
