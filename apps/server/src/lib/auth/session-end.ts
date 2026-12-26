import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

/** What waits for the end of each session. */
export class SessionEnds extends Context.Service<
  SessionEnds,
  { readonly waiting: Map<string, Set<Deferred.Deferred<void>>> }
>()("@clanki/server/auth/SessionEnds") {
  static readonly layer = Layer.effect(
    this,
    Effect.sync(() => ({ waiting: new Map<string, Set<Deferred.Deferred<void>>>() })),
  );
}

/** Gives `use` an effect that lasts until the session ends. It is told of an end from the start. */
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
