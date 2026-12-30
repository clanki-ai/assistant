import * as Effect from "effect/Effect";

/** Ends the work of a tool with its turn. Only for work that has no effect until it is done. */
export const untilAborted = <A, E, R, Stopped>(
  signal: AbortSignal,
  work: Effect.Effect<A, E, R>,
  createError: () => Stopped,
) =>
  Effect.raceFirst(
    Effect.interruptible(work),
    Effect.callback<never, Stopped>((resume) => {
      const stop = () => resume(Effect.fail(createError()));
      if (signal.aborted) {
        stop();
      }
      signal.addEventListener("abort", stop, { once: true });
      return Effect.sync(() => signal.removeEventListener("abort", stop));
    }),
  );
