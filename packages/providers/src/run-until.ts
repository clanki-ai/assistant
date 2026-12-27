import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";

/** `ended` also wins when the work is over first, because ending it can make it fail. */
export const runUntil = <A, E, R, B, E2>(
  ended: Deferred.Deferred<B, E2>,
  work: Effect.Effect<A, E, R>,
): Effect.Effect<A | B, E | E2, R> =>
  Effect.raceFirst(work, Deferred.await(ended)).pipe(
    Effect.exit,
    Effect.flatMap((exit) => (Deferred.isDoneUnsafe(ended) ? Deferred.await(ended) : exit)),
  );
