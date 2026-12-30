import * as Effect from "effect/Effect";

import { applyTurnEvent, INTERRUPTED } from "@clanki/contracts/chats/turn-events";
import type { Chat, ChatStreamEvent, Thread } from "@clanki/contracts/chats/types";

import { getActivity } from "./activity.ts";
import { findChatImage, findChatRow, findThreadRow, loadChat } from "./store.ts";
import { type Turn, Turns } from "./turns.ts";

export const getThread = Effect.fnUntraced(function* (userId: string) {
  const { running } = yield* Turns;
  const row = yield* findThreadRow(userId);
  const turn = row && running.get(row.id);
  const thread: Thread = row && { id: row.id, activity: turn ? getActivity(turn) : "idle" };
  return thread;
});

export const loadLiveChat = Effect.fnUntraced(function* (chatId: string, userId: string) {
  const { running, locks } = yield* Turns;
  const row = yield* findChatRow(chatId, userId);
  for (;;) {
    const turn = running.get(chatId);
    const changes = turn?.otherChanges;
    const chat = yield* loadChat(row);
    // The turn can start or end while the database answers, and messages can come or go.
    if (turn === running.get(chatId) && changes === turn?.otherChanges) {
      if (turn) {
        return { turn, chat: withAnswer(chat, turn) };
      }
      return { turn, chat: locks.has(chatId) ? chat : endWithoutTurn(chat) };
    }
  }
});

function withAnswer(chat: Chat, { answer }: Turn): Chat {
  return {
    ...chat,
    messages: chat.messages.map((message) => (message.id === answer.id ? answer : message)),
  };
}

/** An answer that nobody writes stays `running` in the database when its last save failed. */
function endWithoutTurn(chat: Chat): Chat {
  return {
    ...chat,
    messages: chat.messages.map((message) =>
      message.status === "running"
        ? applyTurnEvent(message, { type: "end", status: "failed", error: INTERRUPTED })
        : message,
    ),
  };
}

export const getChat = (chatId: string, userId: string) =>
  Effect.map(loadLiveChat(chatId, userId), ({ chat }) => chat);

export const getChatImage = (chatId: string, userId: string, imageId: string) =>
  Effect.andThen(findChatRow(chatId, userId), findChatImage(chatId, imageId));

/** For an app that has the messages up to this one, because a long chat takes a while to send. */
export const onlyAfter = (chat: Chat, after: number | undefined): Chat =>
  after === undefined ? chat : { ...chat, messages: chat.messages.filter(({ id }) => id > after) };

const sendEvents = Effect.fnUntraced(function* (
  chatId: string,
  userId: string,
  after: number | undefined,
  send: (event: ChatStreamEvent) => void,
) {
  const { chat, turn } = yield* loadLiveChat(chatId, userId);
  yield* Effect.callback((resume: (done: Effect.Effect<void>) => void) => {
    // All in one go, so that no event is missed or sent twice.
    send({
      type: "chat",
      chat: onlyAfter(turn ? withAnswer(chat, turn) : chat, after),
      ...(after !== undefined && { after }),
    });
    if (turn?.answer.status !== "running") {
      resume(Effect.void);
      return Effect.void;
    }
    const listener = (event: ChatStreamEvent) => {
      send(event);
      if (event.type === "end") {
        resume(Effect.void);
      }
    };
    turn.listeners.add(listener);
    return Effect.sync(() => {
      turn.listeners.delete(listener);
    });
  });
});

/** Fails before there is anything to follow when the chat does not exist. */
export const followChat = (chatId: string, userId: string, after: number | undefined) =>
  Effect.map(
    findChatRow(chatId, userId),
    () => (send: (event: ChatStreamEvent) => void) => sendEvents(chatId, userId, after, send),
  );
