import type { GenerateOptions } from "@clanki/providers";
import * as Effect from "effect/Effect";

import { AiPermanentError } from "@clanki/contracts/errors";
import type { ModelChoice } from "@clanki/contracts/providers/model";
import { captureError } from "#/lib/sentry/capture.ts";

import { getProvider } from "./service.ts";

export const generateStructured = Effect.fnUntraced(function* ({
  modelChoice: { provider: name, model },
  ...options
}: Omit<GenerateOptions, "model"> & { modelChoice: ModelChoice }) {
  const provider = yield* getProvider(name);

  /** Fails with a plain error, because the engine leaves the cause of an `AppError` out of the run. */
  const failStep = (message: string, cause: unknown) =>
    Effect.suspend(() => {
      const error = new Error(message, { cause });
      captureError(error, { source: "ai_step", provider: name });
      return Effect.die(error);
    });
  return yield* provider.generate({ ...options, ...(model === null ? {} : { model }) }).pipe(
    Effect.catchDefect((error) =>
      failStep("Something went wrong with the AI provider on the server.", error),
    ),
    Effect.catchTag(["SignInRequired", "ProviderUnavailable", "ContainmentBroken"], (error) =>
      Effect.die(new AiPermanentError(error.message, { cause: error })),
    ),
    Effect.catchTag("LimitReached", ({ message, resetsAt }) =>
      Effect.die(
        new Error(resetsAt ? `${message} It resets at ${resetsAt.toISOString()}.` : message),
      ),
    ),
    Effect.catch((error) => failStep(error.message, error.cause)),
  );
});
