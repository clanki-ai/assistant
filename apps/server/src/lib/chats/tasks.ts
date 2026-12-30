import * as Effect from "effect/Effect";

import type { Task } from "@clanki/contracts/chats/tasks";
import { AppError } from "@clanki/contracts/errors";

import { getActivity, getRequests } from "./activity.ts";
import { announceWaiting } from "./announce.ts";
import { getChat } from "./read-chat.ts";
import { readText } from "./read-text.ts";
import { dropWaitingReports, findChatRow, listTaskRows, loadTasks } from "./store.ts";
import { dropTaskRetry } from "./task-retries.ts";
import { alone, stopTurn, type TurnChat, Turns } from "./turns.ts";

class TaskNotFound extends AppError {
  readonly _tag = "TaskNotFound";

  constructor() {
    super("This chat started no background task with this id", "task_not_found", 404);
  }
}

export const listTasks = Effect.fnUntraced(function* (parentId: string) {
  const { running, locks } = yield* Turns;
  // One can end while the database answers, which then still has it as running.
  const before = new Map(running);
  const tasks = yield* loadTasks(parentId);
  return tasks.map(({ status, ...task }): Task => {
    // An answer never waits.
    if (status !== "running" && status !== "waiting") {
      return { ...task, state: status, requests: [] };
    }
    const turn = running.get(task.id) ?? before.get(task.id);
    if (turn) {
      const state = getActivity(turn) === "running" ? "running" : "waiting";
      return { ...task, state, requests: getRequests(turn) };
    }
    // Nobody writes this answer any more, unless it is about to start.
    return { ...task, state: locks.has(task.id) ? "running" : "failed", requests: [] };
  });
});

export const getTasks = (chatId: string, userId: string) =>
  Effect.andThen(findChatRow(chatId, userId), listTasks(chatId));

export const findTask = Effect.fnUntraced(function* (parent: TurnChat, taskId: string) {
  const task = (yield* listTaskRows(parent.id)).find(({ id }) => id === taskId);
  return task ?? (yield* Effect.fail(new TaskNotFound()));
});

const describeRequest = (request: Task["requests"][number]) =>
  request.type === "question"
    ? { questions: request.questions.map(({ question }) => question) }
    : { approvalOf: request.name };

export const readTask = Effect.fnUntraced(function* (parent: TurnChat, taskId: string) {
  const { id, userId } = yield* findTask(parent, taskId);
  const { title, messages } = yield* getChat(id, userId);
  const task = (yield* listTasks(parent.id)).find((candidate) => candidate.id === id);
  const last = messages.at(-1);
  return {
    id,
    title,
    state: task?.state,
    waitsFor: task?.requests.filter(({ state }) => state === "waiting").map(describeRequest),
    error: last?.error?.message ?? null,
    answer: readText(last?.parts ?? []),
  };
});

export const stopTask = Effect.fnUntraced(function* (parent: TurnChat, taskId: string) {
  const task = yield* findTask(parent, taskId);
  // In this order, because an answer that just reached the limit still plans a retry.
  yield* alone(task.id, Effect.andThen(stopTurn(task.id), dropTaskRetry(task.id)));
  for (const id of yield* dropWaitingReports(task)) {
    yield* announceWaiting(parent.id, { type: "message-removed", id });
  }
  return yield* readTask(parent, task.id);
});
