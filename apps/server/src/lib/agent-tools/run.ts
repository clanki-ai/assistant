import { type AppError, isAppError } from "@clanki/contracts/errors";
import { ToolFailed } from "@clanki/providers";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";

import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

/** The model gets the message of an error, so details of unexpected ones are only reported. */
export const runAgentTool = <A, R>(
  work: Effect.Effect<A, AppError, R>,
): Effect.Effect<A, ToolFailed, R> =>
  work.pipe(
    Effect.catchCause((failure) => {
      const cause = Cause.squash(failure);
      if (isAppError(cause)) {
        return Effect.fail(new ToolFailed(cause.message, { cause }));
      }

      captureUnexpectedError(cause, { source: "agent_tool" });
      return Effect.fail(new ToolFailed("Something went wrong in Clanki", { cause }));
    }),
  );
