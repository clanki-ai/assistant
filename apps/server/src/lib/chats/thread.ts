import * as Effect from "effect/Effect";

import { getModelForNewThread, requireModelChoice } from "#/lib/ai/service.ts";
import type { ThreadMessageInput } from "@clanki/contracts/chats/types";
import type { ModelChoice } from "@clanki/contracts/providers/model";
import { topics } from "@clanki/contracts/topics";
import { announce } from "@clanki/db/changes";

import { requireReadableFiles, sendMessage } from "./messages.ts";
import { getChat } from "./read-chat.ts";
import { startTurn } from "./start-turn.ts";
import { closeThread, findThreadRow, listTaskRows, type NewMessage } from "./store.ts";
import { alone, stopTurn } from "./turns.ts";

const MAX_TITLE_LENGTH = 100;

export const createThread = (userId: string, { provider, model }: ModelChoice, title: string) => ({
  id: crypto.randomUUID(),
  userId,
  provider,
  model,
  title,
  isThread: true,
  sessionId: null,
  isSaved: false,
  needsHandover: false,
  notesHash: null,
  parentId: null,
});

/** Makes the thread when there is none. */
export const sendToThread = Effect.fnUntraced(function* (
  userId: string,
  { modelChoice, ...input }: ThreadMessageInput,
) {
  const send = Effect.gen(function* () {
    const thread = yield* findThreadRow(userId);
    if (thread) {
      return yield* sendMessage(thread.id, userId, input);
    }
    const choice = yield* modelChoice ? requireModelChoice(modelChoice) : getModelForNewThread;
    yield* requireReadableFiles(choice.provider, input);
    const title =
      input.text.replaceAll(/\s+/g, " ").slice(0, MAX_TITLE_LENGTH) ||
      (input.files[0]?.name ?? "Image");
    const chat = createThread(userId, choice, title);
    const message: NewMessage = { ...input, role: "user" };
    yield* alone(chat.id, startTurn({ chat, values: chat, message, waiting: [], history: [] }));
    return yield* getChat(chat.id, userId);
  });
  return yield* alone(userId, send);
});

/** Needs nothing of the vendor, because a broken thread is a reason to do this. */
export const endThread = Effect.fnUntraced(function* (userId: string) {
  const end = Effect.gen(function* () {
    const thread = yield* findThreadRow(userId);
    if (!thread) {
      return;
    }
    yield* alone(thread.id, Effect.andThen(closeThread(thread.id), stopTurn(thread.id)));
    // Only now, because until then it could start tasks.
    const tasks = yield* listTaskRows(thread.id);
    yield* Effect.forEach(tasks, ({ id }) => alone(id, stopTurn(id)), {
      concurrency: "unbounded",
      discard: true,
    });
    announce([topics.thread, ...[thread, ...tasks].map(({ id }) => topics.chat(id))]);
  });
  yield* alone(userId, end);
});
