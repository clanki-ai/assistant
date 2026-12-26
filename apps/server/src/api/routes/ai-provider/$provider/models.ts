import { defineRoute } from "#/api/route.ts";
import { modelsApi } from "@clanki/contracts/api/endpoints";

import { getProvider, requireProviderName } from "#/lib/ai/index.ts";
import { untilStopped } from "#/lib/ai/requests.ts";
import { chooseAiModel } from "#/lib/ai/settings.ts";
import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { AppError, isAppError } from "@clanki/contracts/errors";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";
import { runEffect } from "#/lib/services.ts";

export const modelsRoute = defineRoute(modelsApi, {
  GET: async ({ request, params }) =>
    runAuthenticatedApiHandler(request, async () => {
      const provider = getProvider(requireProviderName(params.provider));
      try {
        return apiSuccess(await runEffect(untilStopped(provider.models)));
      } catch (error) {
        if (isAppError(error)) {
          throw new AppError(error.message, "models_unavailable", 502, { cause: error });
        }
        captureUnexpectedError(error, { source: "ai_provider", provider: params.provider });
        throw new AppError(
          `The models of ${provider.displayName} could not be loaded.`,
          "models_unavailable",
          502,
          { cause: error },
        );
      }
    }),
  PATCH: async ({ request, params, readBody }) =>
    runAuthenticatedApiHandler(request, async () => {
      const { purpose, model } = await readBody();
      await chooseAiModel(requireProviderName(params.provider), purpose, model);
      return apiSuccess({ purpose, model });
    }),
});
