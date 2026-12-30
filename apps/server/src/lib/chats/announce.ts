import * as Effect from "effect/Effect";

import { applyTurnEvent } from "@clanki/contracts/chats/turn-events";
import type { ChatStreamEvent, TurnEvent } from "@clanki/contracts/chats/types";
import { topics } from "@clanki/contracts/topics";
import { announce } from "@clanki/db/changes";

import { loadLiveChat } from "./read-chat.ts";
import type { ChatRow } from "./store.ts";
import { type Turn, Turns } from "./turns.ts";

export function publish(turn: Turn, event: TurnEvent) {
  turn.answer = applyTurnEvent(turn.answer, event);
  for (const listener of turn.listeners) {
    listener.send(event);
  }
}

/** Once both the database and `running` have the change, because whoever reads a chat gets both. */
export const announceChat = ({ id, parentId }: Pick<ChatRow, "id" | "parentId">) =>
  announce([topics.chat(id), parentId === null ? topics.thread : topics.tasks(parentId)]);

/** Also in the answer that runs, because whoever follows that does not load the chat again. */
export const announceWaiting = (
  chatId: string,
  event: ChatStreamEvent & { type: "message-added" | "message-removed" },
) =>
  Turns.use(({ running }) =>
    Effect.sync(() => {
      const turn = running.get(chatId);
      if (turn) {
        turn.otherChanges += 1;
        for (const listener of turn.listeners) {
          listener.send(event);
        }
      }
      announce([topics.chat(chatId)]);
    }),
  );

/** For a change in an older message, which whoever follows the answer does not load again. */
export const announceHistory = Effect.fnUntraced(function* ({
  id,
  userId,
}: Pick<ChatRow, "id" | "userId">) {
  const { running } = yield* Turns;
  const current = running.get(id);
  if (current) {
    current.otherChanges += 1;
    // Who begins to listen from here on gets the change with the chat.
    const listeners = [...current.listeners];
    if (listeners.length > 0) {
      const after = Math.min(...listeners.map((listener) => listener.after ?? 0));
      const { chat, turn } = yield* loadLiveChat(id, userId, { after });
      if (turn === current) {
        for (const listener of listeners) {
          listener.send({ type: "chat", chat });
        }
      }
    }
  }
  announce([topics.chat(id)]);
});
