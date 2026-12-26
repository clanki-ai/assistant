import { AiError } from "@clanki/providers";
import { createFileRoute } from "@tanstack/react-router";

import { getProvider, requireProviderName } from "#/lib/ai/index.ts";
import { chooseAiModel } from "#/lib/ai/settings.ts";
import { chooseModelSchema } from "@clanki/contracts/api/schemas";
import { runAuthenticatedApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess, parseApiBody } from "#/lib/api/response.ts";
import { AppError } from "@clanki/contracts/errors";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

export const Route = createFileRoute("/api/ai-provider/$provider/models")({
  server: {
    handlers: {
      GET: async ({ request, params }) =>
        runAuthenticatedApiHandler(request, async () => {
          const provider = getProvider(requireProviderName(params.provider));
          try {
            return apiSuccess(await provider.models());
          } catch (error) {
            if (error instanceof AiError) {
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
      PATCH: async ({ request, params }) =>
        runAuthenticatedApiHandler(request, async () => {
          const { purpose, model } = await parseApiBody(request, chooseModelSchema);
          await chooseAiModel(requireProviderName(params.provider), purpose, model);
          return apiSuccess({ purpose, model });
        }),
    },
  },
});
