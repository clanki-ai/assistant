import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";

import { getProvider } from "#/lib/ai/service.ts";
import type { UserMessageInput } from "@clanki/contracts/chats/types";
import { AppError } from "@clanki/contracts/errors";

import { announceWaiting } from "./announce.ts";
import { getChat } from "./read-chat.ts";
import { goOn } from "./start-turn.ts";
import {
  type ChatRow,
  findChatRow,
  type NewMessage,
  removeWaitingMessage,
  saveWaitingMessage,
} from "./store.ts";
import { alone, takePlace, Turns } from "./turns.ts";

class FileNotReadable extends AppError {
  readonly _tag = "FileNotReadable";

  constructor(provider: string, file: string) {
    super(
      `${provider} cannot read ${file}. Remove it, or choose another model.`,
      "file_not_readable",
      422,
    );
  }
}

export const requireReadableFiles = Effect.fnUntraced(function* (
  providerName: string,
  { files }: UserMessageInput,
) {
  const { displayName, fileTypes } = yield* getProvider(providerName);
  const refused = files.find(({ mimeType }) => !fileTypes.includes(mimeType));
  if (refused) {
    return yield* Effect.fail(new FileNotReadable(displayName, refused.name));
  }
});

/** Starts an answer, or keeps the message until that is possible. */
export const addMessage = Effect.fnUntraced(function* (chat: ChatRow, message: NewMessage) {
  const { running, deliveries } = yield* Turns;
  if (!running.has(chat.id) && (yield* takePlace(chat, goOn(chat, message)))) {
    return;
  }
  const saved = yield* saveWaitingMessage(chat.id, message);
  yield* announceWaiting(chat.id, { type: "message-added", message: saved });
  // The answer can have ended meanwhile, or wait for an answer to a question.
  yield* Queue.offer(deliveries, null);
});

export const sendMessage = Effect.fnUntraced(function* (
  chatId: string,
  userId: string,
  input: UserMessageInput,
  /** Leaves out the messages up to this one. */
  after?: number,
) {
  const send = Effect.gen(function* () {
    const chat = yield* findChatRow(chatId, userId);
    yield* requireReadableFiles(chat.nextProvider ?? chat.provider, input);
    yield* addMessage(chat, { ...input, role: "user" });
  });
  yield* alone(chatId, send);
  return yield* getChat(chatId, userId, after === undefined ? undefined : { after });
});

export const takeMessageBack = Effect.fnUntraced(function* (
  chatId: string,
  userId: string,
  messageId: number,
) {
  yield* findChatRow(chatId, userId);
  yield* alone(chatId, removeWaitingMessage(chatId, messageId));
  yield* announceWaiting(chatId, { type: "message-removed", id: messageId });
});
