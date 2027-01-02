import * as Effect from "effect/Effect";
import * as Latch from "effect/Latch";
import * as RcMap from "effect/RcMap";
import * as Semaphore from "effect/Semaphore";

const CONCURRENCY = 8;

/** Decides when work may begin. A run that only waits, for a time or an answer, takes no turn. */
export const makeTurns = Effect.gen(function* () {
  const places = yield* Semaphore.make(CONCURRENCY);
  const queues = yield* RcMap.make({ lookup: (_queue: string) => Semaphore.make(1) });
  const isOpen = yield* Latch.make(true);
  const isIdle = yield* Latch.make(true);
  let running = 0;

  const countRunning = Effect.acquireRelease(
    Effect.sync(() => {
      running += 1;
      isIdle.closeUnsafe();
    }),
    () =>
      Effect.sync(() => {
        running -= 1;
        if (running === 0) {
          isIdle.openUnsafe();
        }
      }),
  );

  return {
    take: Effect.fnUntraced(function* (queue: string | null) {
      // First, so that what waits for its queue keeps no place from others.
      if (queue !== null) {
        yield* Semaphore.takeScoped(yield* RcMap.get(queues, queue), 1);
      }
      yield* Semaphore.takeScoped(places, 1);
      yield* isOpen.await;
      yield* countRunning;
    }),
    isRunning: Effect.sync(() => running > 0),
    /** Waits for what runs. What did not begin yet never does. */
    close: Effect.andThen(isOpen.close, isIdle.await),
  };
});
