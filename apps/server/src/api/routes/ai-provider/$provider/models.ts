import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { modelsApi } from "@clanki/contracts/api/endpoints";

import { untilStopped } from "#/lib/ai/requests.ts";
import { AiProviders, requireProviderName } from "#/lib/ai/service.ts";
import { chooseAiModel } from "#/lib/ai/settings.ts";
import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { AppError } from "@clanki/contracts/errors";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

class ModelsUnavailable extends AppError {
  readonly _tag = "ModelsUnavailable";

  constructor(message: string, cause: unknown) {
    super(message, "models_unavailable", 502, { cause });
  }
}

export const modelsRoute = defineRoute(modelsApi, {
  GET: async ({ request, params }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.gen(function* () {
        const ai = yield* AiProviders;
        const provider = yield* ai.get(params.provider);
        const models = yield* untilStopped(provider.models).pipe(
          Effect.catchDefect((error) => {
            captureUnexpectedError(error, { source: "ai_provider", provider: params.provider });
            const message = `The models of ${provider.displayName} could not be loaded.`;
            return Effect.fail(new ModelsUnavailable(message, error));
          }),
          Effect.catchTag(["ProviderUnavailable", "SignInRequired"], (error) =>
            Effect.fail(new ModelsUnavailable(error.message, error)),
          ),
        );
        return apiSuccess(models);
      }),
    ),
  PATCH: async ({ request, params, readBody }) =>
    runAuthenticatedApiEffect(request, () =>
      Effect.gen(function* () {
        const choice = yield* readBody();
        yield* chooseAiModel(yield* requireProviderName(params.provider), choice);
        return apiSuccess(choice);
      }),
    ),
});
