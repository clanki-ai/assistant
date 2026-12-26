import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FiberSet from "effect/FiberSet";
import * as Layer from "effect/Layer";

/** The calls to vendors that a request waits for, such as for the status or the models. */
export class AiRequests extends Context.Service<
  AiRequests,
  { readonly fibers: FiberSet.FiberSet }
>()("@clanki/server/ai/AiRequests") {
  static readonly layer = Layer.effect(
    this,
    Effect.map(FiberSet.make(), (fibers) => ({ fibers })),
  );
}

/** Runs a call that `stopAiRequests` can interrupt. */
export const untilStopped = <A, E, R>(call: Effect.Effect<A, E, R>) =>
  AiRequests.use(({ fibers }) => Effect.flatMap(FiberSet.run(fibers, call), Fiber.join));

/** For the end of the server, which waits for the vendors' programs. */
export const stopAiRequests = AiRequests.use(({ fibers }) => FiberSet.clear(fibers));
