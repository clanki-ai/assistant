import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as FiberHandle from "effect/FiberHandle";
import * as Queue from "effect/Queue";

import { isAtQuestion } from "./activity.ts";
import { leaveQuestions } from "./questions.ts";
import { report } from "./report-error.ts";
import { goOn } from "./start-turn.ts";
import { findChatRow, hasWaitingMessages, listChatsWithWaitingMessages } from "./store.ts";
import { alone, takePlace, Turns } from "./turns.ts";

const deliverMessages = Effect.gen(function* () {
  const { running } = yield* Turns;
  for (const { id, userId } of yield* listChatsWithWaitingMessages) {
    const deliver = Effect.gen(function* () {
      const chat = yield* findChatRow(id, userId);
      const turn = running.get(id);
      if (turn) {
        if (isAtQuestion(turn) && (yield* hasWaitingMessages(id, "user"))) {
          yield* leaveQuestions(chat, turn);
        }
        return;
      }
      // Without a place it is tried again when an answer ends. The user can have taken all of them back.
      if (yield* hasWaitingMessages(id)) {
        yield* takePlace(chat, goOn(chat, null));
      }
    });
    yield* alone(id, deliver).pipe(
      Effect.catchTag("ChatNotFound", () => Effect.void),
      Effect.catchCause((cause) => report(Cause.squash(cause))),
    );
  }
}).pipe(Effect.catchCause((cause) => report(Cause.squash(cause))));

/** Also delivers what the last run of the server left. */
export const startDeliveringMessages = Effect.gen(function* () {
  const { deliveries, delivering } = yield* Turns;
  yield* Queue.offer(deliveries, null);
  yield* FiberHandle.run(
    delivering,
    Queue.take(deliveries).pipe(
      Effect.andThen(Effect.uninterruptible(deliverMessages)),
      Effect.forever,
    ),
  );
});
