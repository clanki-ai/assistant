import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { usageLimitsApi } from "@clanki/contracts/api/endpoints";

import { untilStopped } from "#/lib/ai/requests.ts";
import { getProvider } from "#/lib/ai/service.ts";
import { AppError } from "@clanki/contracts/errors";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

class LimitsUnavailable extends AppError {
  readonly _tag = "LimitsUnavailable";

  constructor(message: string, cause: unknown) {
    super(message, "limits_unavailable", 502, { cause });
  }
}

export const usageLimitsRoute = defineRoute(usageLimitsApi, {
  GET: ({ params }) =>
    Effect.gen(function* () {
      const provider = yield* getProvider(params.provider);
      const limits = yield* untilStopped(provider.limits).pipe(
        Effect.catchDefect((error) => {
          captureUnexpectedError(error, { source: "ai_provider", provider: params.provider });
          const message = `The limits of ${provider.displayName} could not be loaded.`;
          return Effect.fail(new LimitsUnavailable(message, error));
        }),
        Effect.catchTag(["ProviderUnavailable", "SignInRequired"], (error) =>
          Effect.fail(new LimitsUnavailable(error.message, error)),
        ),
      );
      return limits;
    }),
});
