import * as Effect from "effect/Effect";
import * as Latch from "effect/Latch";

import type { RowChangeEvent } from "@clanki/contracts/ontology/types";

/** A mail sync writes row after row, and one message can name the entity for many of them. */
const PAUSE = "200 millis";

const followers = new Set<(entities: Iterable<string>) => void>();

/** Only for rows that are saved, because whoever hears of it reads them again. */
export function announceRowChanges(entities: Iterable<string>): void {
  for (const follower of followers) {
    follower(entities);
  }
}

/** Tells which entities have other rows than before, until it is interrupted. */
export const followRowChanges = Effect.fnUntraced(function* (
  send: (event: RowChangeEvent) => void,
) {
  const changed = new Set<string>();
  const news = yield* Latch.make();
  const follower = (entities: Iterable<string>) => {
    for (const entity of entities) {
      changed.add(entity);
    }
    // This can send at once, so only when all of them are there.
    news.openUnsafe();
  };
  yield* Effect.acquireRelease(
    Effect.sync(() => followers.add(follower)),
    () => Effect.sync(() => followers.delete(follower)),
  );
  send({ type: "following" });
  for (;;) {
    yield* news.await;
    news.closeUnsafe();
    send({ type: "changed", entities: [...changed] });
    changed.clear();
    yield* Effect.sleep(PAUSE);
  }
}, Effect.scoped);
