import * as Effect from "effect/Effect";
import * as Latch from "effect/Latch";

import type { ChangeEvent, Topic } from "@clanki/contracts/topics";

/** A mail sync writes row after row, and one message can name the topic for many of them. */
const PAUSE = "200 millis";

const followers = new Set<(topics: readonly Topic[]) => void>();

/** Goes up with every announcement, and starts again with the server. */
let lastChange = 0;

/** What is read after this has every change up to that number. */
export const getLastChange = () => lastChange;

/** Only for what is saved, because whoever hears of it reads it again. */
export function announce(topics: readonly Topic[]): void {
  lastChange += 1;
  for (const follower of followers) {
    follower(topics);
  }
}

/** Tells which topics have changed, until it is interrupted. */
export const followChanges = Effect.fnUntraced(function* (send: (event: ChangeEvent) => void) {
  const changed = new Set<Topic>();
  const news = yield* Latch.make();
  const follower = (topics: readonly Topic[]) => {
    for (const topic of topics) {
      changed.add(topic);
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
    send({ type: "changed", topics: [...changed], change: lastChange });
    changed.clear();
    yield* Effect.sleep(PAUSE);
  }
}, Effect.scoped);
