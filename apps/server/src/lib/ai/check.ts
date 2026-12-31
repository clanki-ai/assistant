import type { AiProblem } from "@clanki/contracts/api/schemas";
import * as Effect from "effect/Effect";

import { captureError } from "#/lib/sentry/capture.ts";

import { getProvider } from "./service.ts";
import { loadAiSettings } from "./settings.ts";

/** Without internet, Claude Code goes on trying for minutes. */
const LIMIT = "45 seconds";

const ANSWER_SCHEMA = {
  type: "object",
  properties: { answer: { type: "string" } },
  required: ["answer"],
  additionalProperties: false,
};

/** Has the AI answer a short message, with the model of new threads. Gives why it could not, or null. */
export const checkAnswer = Effect.fnUntraced(function* (name: string) {
  const provider = yield* getProvider(name);
  const { chat } = yield* loadAiSettings;
  const model = chat?.provider === name ? chat.model : null;

  const noAnswer: AiProblem = {
    code: "no_answer",
    message: `Check the internet connection of the computer that runs Clanki, and your plan at ${provider.displayName}. Then try again.`,
  };
  const report = (error: unknown) =>
    Effect.sync(() => {
      captureError(error, { source: "ai_check", provider: name });
      return noAnswer;
    });
  return yield* provider
    .generate({
      systemPrompt: "This only checks that you can answer.",
      prompt: "Answer with the word: ready",
      schema: ANSWER_SCHEMA,
      ...(model === null ? {} : { model }),
    })
    .pipe(
      Effect.as(null),
      // Its own message leads to the settings, while whoever checks can sign in right there.
      Effect.catchTag("SignInRequired", ({ code }) =>
        Effect.succeed<AiProblem>({ code, message: "The sign-in has ended." }),
      ),
      Effect.catchTag("ProviderUnavailable", ({ code, message }) =>
        Effect.succeed<AiProblem>({ code, message }),
      ),
      // The AI is set up. The chat tells about the limit, once the user sends something.
      Effect.catchTag("LimitReached", () => Effect.succeed(null)),
      Effect.catch(report),
      Effect.catchDefect(report),
      Effect.timeoutOrElse({ duration: LIMIT, orElse: () => Effect.succeed(noAnswer) }),
    );
});
