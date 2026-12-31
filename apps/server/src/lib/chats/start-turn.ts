import type { AgentTool } from "@clanki/providers";
import * as Effect from "effect/Effect";
import * as FiberMap from "effect/FiberMap";

import { getProvider } from "#/lib/ai/service.ts";
import { AGENT_MAX_STEPS, createSystemPrompt } from "#/lib/ai/tools/index.ts";
import { createAgentTools } from "#/lib/ai/tools/server.ts";
import { createTaskTools } from "#/lib/ai/tools/tasks.ts";
import { describeNotes, hashNotes, type KnownNotes, loadNotes } from "#/lib/notes.ts";
import { BROWSE_TOOLS } from "@clanki/contracts/chats/browse";
import { READ_PAGE_TOOL } from "@clanki/contracts/chats/read-page";
import type { MessageTaskInput, StartTaskInput } from "@clanki/contracts/chats/tasks";
import type { ChatMessage } from "@clanki/contracts/chats/types";
import type { AppError } from "@clanki/contracts/errors";
import { OFFER_SERVER_TOOL } from "@clanki/contracts/integrations/mcp";
import { Db } from "@clanki/db/service";

import { announceChat } from "./announce.ts";
import { applyChoice } from "./change-model.ts";
import { describeHandover } from "./handover.ts";
import {
  describeLeftQuestions,
  describeMessage,
  describeUnfinishedCalls,
  describeUnfinishedWork,
  describeUnreadableFiles,
} from "./prompt.ts";
import { runTurn } from "./run-turn.ts";
import {
  cancelScheduledTask,
  describeNow,
  listScheduledTasks,
  scheduleTask,
} from "./scheduled-tasks.ts";
import { staySilent } from "./stay-silent.ts";
import {
  type ChatRow,
  createToolCallStore,
  endInterruptedAnswers,
  findChatRow,
  loadChat,
  loadAttachments,
  type NewMessage,
  saveAnswerStart,
} from "./store.ts";
import { findTask, listTasks, readTask, stopTask } from "./tasks.ts";
import {
  alone,
  givePlaceBack,
  requirePlace,
  type Turn,
  type TurnChat,
  Turns,
  type TurnServices,
} from "./turns.ts";

/** More than fit in a handover, unless they are very short. */
const RECENT_MESSAGES = 200;

/** Answers all that waits, and this message. Needs a place, and that nothing runs in the chat. */
export const goOn = Effect.fnUntraced(function* (
  { id, userId }: Pick<ChatRow, "id" | "userId">,
  message: NewMessage | null,
  { isRetry = false }: { isRetry?: boolean } = {},
) {
  yield* endInterruptedAnswers(id);
  const current = yield* findChatRow(id, userId);
  // A task can have to be told all that it did not finish.
  const { messages, hasOlder } = yield* loadChat(
    current,
    current.parentId === null ? { last: RECENT_MESSAGES } : undefined,
  );
  const waiting = messages.filter(({ status }) => status === "waiting");
  const history = messages.filter(({ status }) => status !== "waiting");
  const isAskedByUser = [...waiting, message].some((asked) => asked?.role === "user");
  // The report of a task still goes to the provider that the chat is with.
  const chat = isAskedByUser ? applyChoice(current, history) : current;
  const { provider, model, nextProvider, nextModel, sessionId, needsHandover, isSaved } = chat;
  yield* startTurn({
    chat,
    values: { id, provider, model, nextProvider, nextModel, sessionId, needsHandover, isSaved },
    isSwitch: sessionId !== current.sessionId,
    message,
    waiting,
    history,
    hasOlder,
    isRetry,
  });
});

/** Stops the answer and starts the next one in its place, which no other chat can take. */
export const replaceAnswer = Effect.fnUntraced(function* (
  chat: ChatRow,
  turn: Turn,
  message: NewMessage | null,
) {
  const { fibers } = yield* Turns;
  turn.endedBy = "replacement";
  yield* FiberMap.remove(fibers, chat.id).pipe(
    Effect.andThen(goOn(chat, message)),
    Effect.onError(() =>
      Effect.andThen(
        givePlaceBack(chat),
        Effect.sync(() => announceChat(chat)),
      ),
    ),
  );
}, Effect.uninterruptible);

export const startTurn = Effect.fnUntraced(function* ({
  chat,
  values,
  isSwitch = false,
  message,
  waiting,
  history,
  hasOlder,
  isRetry = false,
}: {
  chat: TurnChat;
  values: Parameters<typeof saveAnswerStart>[0];
  /** Whether another provider had the chat until now. */
  isSwitch?: boolean;
  message: NewMessage | null;
  waiting: readonly ChatMessage[];
  history: readonly ChatMessage[];
  /** Whether there were messages before `history`. */
  hasOlder?: boolean | undefined;
  isRetry?: boolean;
}) {
  const { running, fibers } = yield* Turns;
  const provider = yield* getProvider(chat.provider);
  const db = yield* Db;
  const notes = yield* loadNotes(chat.userId);
  const known: KnownNotes = { notes };
  const isTask = chat.parentId !== null;
  const agentTools = yield* createAgentTools(
    chat,
    { provider: chat.provider, model: chat.model },
    known,
  );
  const isLeftOut = (name: string) =>
    // The user would have to open a task for the card of a server.
    name === OFFER_SERVER_TOOL ||
    // Nobody waits for the task of an automation, so nobody would notice what it opens.
    ([READ_PAGE_TOOL, ...BROWSE_TOOLS].includes(name) && !chat.parentCallId);
  const tools = isTask
    ? agentTools.filter(({ name }) => !isLeftOut(name))
    : [
        // It takes many steps, and the user must be able to go on talking in the meantime.
        ...agentTools.filter(({ name }) => !BROWSE_TOOLS.includes(name)),
        ...(yield* createParentTools(chat)),
      ];
  // In a message, because a new note in the system prompt would make every chat miss the vendor's cache.
  const news = hashNotes(notes) === chat.notesHash ? undefined : describeNotes(notes);
  const session = provider.openSession({
    id: chat.sessionId ?? chat.id,
    mustExist: chat.isSaved,
    systemPrompt: createSystemPrompt(tools, { isTask }),
    tools,
    toolCalls: yield* createToolCallStore(chat.id),
    webSearch: true,
    questions: true,
    maxSteps: AGENT_MAX_STEPS,
    recall: recallNotes(chat.userId, known).pipe(Effect.provideService(Db, db)),
    ...(chat.model === null ? {} : { model: chat.model }),
  });
  const { answerId: id, asked } = yield* saveAnswerStart(
    values,
    waiting,
    message,
    isSwitch ? provider.displayName : null,
  );
  const { images, files } = yield* loadAttachments(asked);
  // The user can have switched to this provider while the message waited.
  const isReadable = ({ mimeType }: (typeof files)[number]) =>
    provider.fileTypes.includes(mimeType);

  const turn: Turn = {
    session,
    tools: new Map(tools.map((tool) => [tool.name, tool])),
    answer: {
      id,
      role: "assistant",
      status: "running",
      error: null,
      parts: [],
      createdAt: new Date(),
    },
    known,
    listeners: new Set(),
    otherChanges: 0,
    endedBy: "itself",
    mustAnswer: asked.some(({ role }) => role === "user"),
    isBackground: isTask || asked.some(({ role }) => role === "clanki"),
    isRetry,
  };
  running.set(chat.id, turn);
  announceChat(chat);
  yield* FiberMap.run(
    fibers,
    chat.id,
    runTurn(chat, turn, {
      text: [
        yield* describeNow,
        news,
        isTask ? describeUnfinishedWork(history) : undefined,
        ...(chat.needsHandover
          ? [describeHandover(history, hasOlder)]
          : [describeUnfinishedCalls(history.at(-1)), describeLeftQuestions(history.at(-1))]),
        ...asked.map(describeMessage),
        describeUnreadableFiles(files.filter((file) => !isReadable(file))),
      ]
        .filter(Boolean)
        .join("\n\n"),
      images,
      files: files.filter(isReadable),
    }),
  );
});

/** They are unknown until this worked. */
const recallNotes = Effect.fnUntraced(function* (userId: string, known: KnownNotes) {
  known.notes = null;
  known.notes = yield* loadNotes(userId);
  return describeNotes(known.notes);
});

const findScheduledTask = ({ userId }: Pick<TurnChat, "userId">, taskId: string) =>
  Effect.map(listScheduledTasks(userId), (tasks) => tasks.find(({ id }) => id === taskId));

const createParentTools = Effect.fnUntraced(function* (parent: TurnChat) {
  const services = yield* Effect.context<TurnServices>();
  const tools = createTaskTools<TurnServices>({
    start: ({ startAt, ...task }, callId) =>
      startAt
        ? scheduleTask(parent.userId, { ...task, callId }, startAt)
        : startTask(parent, { ...task, callId, id: crypto.randomUUID() }),
    list: Effect.fnUntraced(function* () {
      const tasks = yield* listTasks(parent.id);
      const scheduled = yield* listScheduledTasks(parent.userId);
      return [
        ...tasks.map(({ id, title, state }) => ({ id, title, state })),
        ...scheduled.map(({ id, title, startsAt }) => ({
          id,
          title,
          state: "scheduled",
          startsAt,
        })),
      ];
    }),
    read: Effect.fnUntraced(function* (taskId) {
      const scheduled = yield* findScheduledTask(parent, taskId);
      return scheduled ? { ...scheduled, state: "scheduled" } : yield* readTask(parent, taskId);
    }),
    message: (input) => messageTask(parent, input),
    staySilent: () => staySilent(parent),
    stop: Effect.fnUntraced(function* (taskId) {
      const scheduled = yield* findScheduledTask(parent, taskId);
      if (!scheduled) {
        return yield* stopTask(parent, taskId);
      }
      yield* cancelScheduledTask(parent.userId, taskId);
      return { ...scheduled, state: "cancelled" };
    }),
  });
  return tools.map((tool): AgentTool => ({
    ...tool,
    execute: (...args) => Effect.provideContext(tool.execute(...args), services),
  }));
});

export type NewTask = Pick<StartTaskInput, "title" | "brief"> & {
  id: string;
  /** Of the thread, which shows a card there. */
  callId: string | null;
};

export const startTask = (
  parent: Pick<TurnChat, "id" | "userId" | "provider" | "model">,
  { id, callId, title, brief }: NewTask,
): Effect.Effect<{ id: string; title: string; state: "running" }, AppError, TurnServices> =>
  Effect.gen(function* () {
    const { userId, provider, model } = parent;
    const task = {
      id,
      userId,
      provider,
      model,
      title,
      sessionId: null,
      isSaved: false,
      needsHandover: false,
      notesHash: null,
      parentId: parent.id,
      parentCallId: callId,
    };
    const message: NewMessage = { role: "clanki", text: brief, images: [], files: [] };
    yield* alone(
      task.id,
      requirePlace(
        task,
        startTurn({ chat: task, values: task, message, waiting: [], history: [] }),
      ),
    );
    return { id: task.id, title, state: "running" };
  });

const messageTask = (
  parent: TurnChat,
  { id, message }: MessageTaskInput,
): Effect.Effect<unknown, AppError, TurnServices> =>
  Effect.gen(function* () {
    const { running } = yield* Turns;
    const task = yield* findTask(parent, id);
    const next: NewMessage = { role: "clanki", text: message, images: [], files: [] };
    yield* alone(
      id,
      Effect.suspend(() => {
        const turn = running.get(id);
        return turn ? replaceAnswer(task, turn, next) : requirePlace(task, goOn(task, next));
      }),
    );
    return { id, title: task.title, state: "running" };
  });
