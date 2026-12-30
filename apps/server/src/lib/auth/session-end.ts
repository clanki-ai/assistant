import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

export type SessionEnds = { readonly _: unique symbol };

export const SessionEnds = Context.Service<
  SessionEnds,
  { readonly waiting: Map<string, Set<Deferred.Deferred<void>>> }
>("@clanki/server/auth/SessionEnds");

export const sessionEndsLayer = Layer.sync(SessionEnds, () => ({
  waiting: new Map<string, Set<Deferred.Deferred<void>>>(),
}));

export const waitForEnd = Effect.fnUntraced(function* <A, E, R>(
  id: string,
  use: (hasEnded: Effect.Effect<void>) => Effect.Effect<A, E, R>,
) {
  const { waiting } = yield* SessionEnds;
  return yield* Effect.acquireUseRelease(
    Effect.sync(() => {
      const end: Deferred.Deferred<void> = Deferred.makeUnsafe();
      const ofSession = waiting.get(id) ?? new Set();
      waiting.set(id, ofSession.add(end));
      return end;
    }),
    (end) => use(Deferred.await(end)),
    (end) =>
      Effect.sync(() => {
        const ofSession = waiting.get(id);
        ofSession?.delete(end);
        if (ofSession?.size === 0) {
          waiting.delete(id);
        }
      }),
  );
});

export const announceEnd = Effect.fnUntraced(function* (id: string) {
  const { waiting } = yield* SessionEnds;
  const ended = id === "all" ? [...waiting.values()] : [waiting.get(id) ?? []];
  for (const end of ended.flatMap((ofSession) => [...ofSession])) {
    yield* Deferred.succeed(end, undefined);
  }
});
