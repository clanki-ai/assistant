import { createFileRoute } from "@tanstack/react-router";

import { getProvider, requireProviderName } from "#/lib/ai/index.ts";
import { cancelSignIn, startSignIn, waitForSignIn } from "#/lib/ai/sign-in.ts";
import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess } from "#/lib/api/response.ts";

export const Route = createFileRoute("/api/ai-provider/$provider/sign-in")({
  server: {
    handlers: {
      /** Starts a sign-in, and answers with the page that the user has to open. */
      POST: async ({ request, params }) =>
        runAuthenticatedApiHandler(request, async () => {
          const name = requireProviderName(params.provider);
          return apiSuccess(await startSignIn(name, getProvider(name)));
        }),
      /** Answers when the sign-in is over. */
      GET: async ({ request, params }) =>
        runAuthenticatedApiHandler(request, async () => {
          await waitForSignIn(requireProviderName(params.provider));
          return apiSuccess({ signedIn: true });
        }),
      DELETE: async ({ request, params }) =>
        runAuthenticatedApiHandler(request, async () => {
          await cancelSignIn(requireProviderName(params.provider));
          return apiSuccess({ cancelled: true });
        }),
    },
  },
});
