import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FiberSet from "effect/FiberSet";
import * as Layer from "effect/Layer";

export type AiRequests = { readonly _: unique symbol };

export const AiRequests = Context.Service<AiRequests, { readonly fibers: FiberSet.FiberSet }>(
  "@clanki/server/ai/AiRequests",
);

export const aiRequestsLayer = Layer.effect(
  AiRequests,
  Effect.map(FiberSet.make(), (fibers) => ({ fibers })),
);

export const untilStopped = <A, E, R>(call: Effect.Effect<A, E, R>) =>
  AiRequests.use(({ fibers }) => Effect.flatMap(FiberSet.run(fibers, call), Fiber.join));

export const stopAiRequests = AiRequests.use(({ fibers }) => FiberSet.clear(fibers));
