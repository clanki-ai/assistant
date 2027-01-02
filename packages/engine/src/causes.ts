import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";

import { removeStatementValues } from "@clanki/db/errors";

/** Without the values of a failed statement, because the message is logged and reported. */
export function toError(cause: Cause.Cause<unknown>): Error {
  const thrown = Cause.squash(cause);
  const error = thrown instanceof Error ? thrown : new Error(String(thrown));
  removeStatementValues(error);
  return error;
}

/** Not read from the cause of an exit, which can be about a fiber that the work waited for. */
export const isInterrupted = Effect.interruptible(Effect.void).pipe(
  Effect.exit,
  Effect.map((exit) => Exit.isFailure(exit)),
);
