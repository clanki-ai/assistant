import { createFileRoute } from "@tanstack/react-router";

import { requireProviderName } from "#/lib/ai/index.ts";
import { submitSignInCode } from "#/lib/ai/sign-in.ts";
import { signInCodeSchema } from "@clanki/contracts/api/schemas";
import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess, parseApiBody } from "#/lib/api/response.ts";

export const Route = createFileRoute("/api/ai-provider/$provider/sign-in-code")({
  server: {
    handlers: {
      POST: async ({ request, params }) =>
        runAuthenticatedApiHandler(request, async () => {
          const { code } = await parseApiBody(request, signInCodeSchema, "Enter the code");
          submitSignInCode(requireProviderName(params.provider), code);
          return apiSuccess({ received: true });
        }),
    },
  },
});
