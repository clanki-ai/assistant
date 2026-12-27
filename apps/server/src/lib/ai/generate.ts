import type { GenerateOptions } from "@clanki/providers";
import * as Effect from "effect/Effect";

import { AiPermanentError } from "@clanki/contracts/errors";
import { captureError } from "#/lib/sentry/capture.ts";

import { chosenProvider, getProvider, modelOption } from "./service.ts";

/** Has the provider that the user chose answer in the shape of a schema, for a step of an automation. */
export const generateStructured = Effect.fnUntraced(function* (
  options: Omit<GenerateOptions, "model">,
) {
  const name = yield* chosenProvider;
  const provider = yield* getProvider(name);
  const model = yield* modelOption(name, "automation");

  /** Fails with a plain error, because the engine leaves the cause of an `AppError` out of the run. */
  const failStep = (message: string, cause: unknown) =>
    Effect.suspend(() => {
      const error = new Error(message, { cause });
      captureError(error, { source: "ai_step", provider: name });
      return Effect.die(error);
    });
  return yield* provider.generate({ ...options, ...model }).pipe(
    Effect.catchDefect((error) =>
      failStep("Something went wrong with the AI provider on the server.", error),
    ),
    Effect.catchTag(["SignInRequired", "ProviderUnavailable", "ContainmentBroken"], (error) =>
      Effect.die(new AiPermanentError(error.message, { cause: error })),
    ),
    Effect.catch((error) => failStep(error.message, error.cause)),
  );
});
