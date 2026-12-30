import * as Effect from "effect/Effect";

import { getModelForNewThread } from "#/lib/ai/service.ts";
import type { ModelChoice } from "@clanki/contracts/providers/model";
import { topics } from "@clanki/contracts/topics";
import { announce } from "@clanki/db/changes";

import { goOn, type NewTask, startTask } from "./start-turn.ts";
import {
  type ChatRow,
  findChatRow,
  findThreadRow,
  hasChat,
  loadChat,
  saveEmptyThread,
} from "./store.ts";
import type { TaskRetry } from "./task-retries.ts";
import { createThread } from "./thread.ts";
import { alone, requirePlace } from "./turns.ts";

/**
 * Starts a task from outside an answer of the thread, which gets the report. Makes the thread when
 * there is none, such as after the user started a new one. Fails with `NoRoomForTask` when the most
 * tasks run already, and the caller then has to try again later. Starts a task with the same ID only
 * once.
 */
export const startThreadTask = Effect.fnUntraced(function* (
  userId: string,
  /** Null for that of the thread. */
  modelChoice: ModelChoice | null,
  task: NewTask,
) {
  const start = Effect.gen(function* () {
    if (yield* hasChat(task.id)) {
      return task.id;
    }
    let thread: Pick<ChatRow, "id" | "provider" | "model"> | null = yield* findThreadRow(userId);
    if (!thread) {
      const created = createThread(userId, yield* getModelForNewThread, task.title);
      yield* saveEmptyThread(created);
      announce([topics.thread]);
      thread = created;
    }
    const { provider, model } = modelChoice ?? thread;
    yield* startTask({ id: thread.id, userId, provider, model }, task);
    return task.id;
  });
  return yield* alone(userId, start);
});

/**
 * Goes on with a task that reached a usage limit, unless something else happened to it since then.
 * Fails with `NoRoomForTask` like `startThreadTask()`.
 */
export const retryTask = ({ taskId, userId, answerId }: TaskRetry) =>
  alone(
    taskId,
    Effect.gen(function* () {
      const task = yield* findChatRow(taskId, userId);
      const { messages } = yield* loadChat(task);
      if (messages.at(-1)?.id === answerId) {
        yield* requirePlace(task, goOn(task, null, { isRetry: true }));
      }
    }),
    // The user started a new thread, which ends the tasks of the old one.
  ).pipe(Effect.catchTag("ChatNotFound", () => Effect.void));
