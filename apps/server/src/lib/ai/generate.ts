import type { GenerateOptions } from "@clanki/providers";
import * as Effect from "effect/Effect";

import { AiPermanentError } from "@clanki/contracts/errors";
import type { Db } from "@clanki/db/service";
import type { EntityQueries } from "@clanki/db/entity-queries";
import type { ModelChoice } from "@clanki/contracts/providers/model";
import { captureError } from "#/lib/sentry/capture.ts";

import { getProvider } from "./service.ts";
import { createLookupTool } from "./tools/query-rows.ts";

/** Enough to look around and correct a query. A chat may take more. */
const MAX_LOOKUP_STEPS = 15;

export const generateStructured = Effect.fnUntraced(function* ({
  modelChoice: { provider: name, model },
  tables,
  systemPrompt,
  ...options
}: Pick<GenerateOptions, "systemPrompt" | "prompt" | "schema"> & {
  modelChoice: ModelChoice;
  /** The names of the entities that the AI may read, and no others. */
  tables: readonly string[];
}) {
  const provider = yield* getProvider(name);
  const services = yield* Effect.context<Db | EntityQueries>();
  const lookup = tables.length > 0 ? yield* createLookupTool(tables) : null;
  const extras = lookup && {
    systemPrompt: `${systemPrompt}\n\nThe only entities that query_rows can read:\n${JSON.stringify(lookup.described)}`,
    tools: [
      {
        ...lookup.tool,
        execute: (...args: Parameters<typeof lookup.tool.execute>) =>
          Effect.provideContext(lookup.tool.execute(...args), services),
      },
    ],
    maxSteps: MAX_LOOKUP_STEPS,
  };

  /** Fails with a plain error, because the engine leaves the cause of an `AppError` out of the run. */
  const failStep = (message: string, cause: unknown) =>
    Effect.suspend(() => {
      const error = new Error(message, { cause });
      captureError(error, { source: "ai_step", provider: name });
      return Effect.die(error);
    });
  return yield* provider
    .generate({
      ...options,
      systemPrompt,
      ...(model === null ? {} : { model }),
      ...extras,
    })
    .pipe(
      Effect.catchDefect((error) => failStep("Something went wrong with the AI.", error)),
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
