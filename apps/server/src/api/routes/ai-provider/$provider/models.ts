import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { modelsApi } from "@clanki/contracts/api/endpoints";

import { untilStopped } from "#/lib/ai/requests.ts";
import { getProvider } from "#/lib/ai/service.ts";
import { AppError } from "@clanki/contracts/errors";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

class ModelsUnavailable extends AppError {
  readonly _tag = "ModelsUnavailable";

  constructor(message: string, cause: unknown) {
    super(message, "models_unavailable", 502, { cause });
  }
}

export const modelsRoute = defineRoute(modelsApi, {
  GET: ({ params }) =>
    Effect.gen(function* () {
      const provider = yield* getProvider(params.provider);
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
      return models;
    }),
});
