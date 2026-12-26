import * as Effect from "effect/Effect";

import { AppError, isAppError } from "./errors.ts";

/** Has a class of its own, because TypeScript would let a plain `AppError` swallow the others in a union. */
class CallFailed extends AppError {
  readonly _tag = "CallFailed";

  constructor(error: AppError) {
    super(error.message, error.code, error.status, { cause: error });
  }
}

/**
 * Calls code that is not moved to Effect yet, from code that is. An `AppError` that it throws becomes
 * a typed error, and anything else is unexpected. Interruption aborts the signal, for code that takes one.
 */
export function attempt<T>(
  call: (signal: AbortSignal) => T | PromiseLike<T>,
): Effect.Effect<T, CallFailed> {
  return Effect.promise(async (signal) => call(signal)).pipe(
    Effect.catchDefect((error) =>
      isAppError(error) ? Effect.fail(new CallFailed(error)) : Effect.die(error),
    ),
  );
}
