import {
  type AgentSession,
  type AgentTool,
  type AiError,
  AnswerRefused,
  ContainmentBroken,
  OutcomeNotSaved,
  QuestionNotOpen,
  type SessionEvent,
  type UserMessage,
} from "@clanki/providers";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FiberHandle from "effect/FiberHandle";
import * as FiberMap from "effect/FiberMap";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";

import {
  getModelForNewThread,
  getProvider,
  requireModelChoice,
  requireProviderName,
} from "#/lib/ai/service.ts";
import { AGENT_MAX_STEPS, createSystemPrompt } from "#/lib/ai/tools/index.ts";
import type { ServerTool } from "#/lib/ai/tools/define.ts";
import { createAgentTools, type ToolServices } from "#/lib/ai/tools/server.ts";
import { createTaskTools } from "#/lib/ai/tools/tasks.ts";
import { AppError } from "@clanki/contracts/errors";
import { captureError, captureUnexpectedError } from "#/lib/sentry/capture.ts";

import { describeHandover, describeOutcome } from "./handover.ts";
import { readText } from "./read-text.ts";
import {
  type ChatRow,
  closeOlderQuestions,
  closeThread,
  createToolCallStore,
  dropWaitingReports,
  type EndedAnswer,
  endInterruptedAnswers,
  findChatImage,
  findChatRow,
  findOpenQuestions,
  findThreadRow,
  hasChat,
  hasWaitingMessages,
  leaveQuestionsOpen,
  listChatsWithWaitingMessages,
  listTaskRows,
  loadChat,
  loadImages,
  loadTasks,
  type NewMessage,
  removeWaitingMessage,
  saveAnswer,
  saveAnswerParts,
  saveAnswerStart,
  saveEmptyThread,
  saveLateReply,
  saveModelChoice,
  saveWaitingMessage,
} from "./store.ts";
import {
  cancelScheduledTask,
  describeNow,
  listScheduledTasks,
  scheduleTask,
} from "./scheduled-tasks.ts";
import { dropTaskRetry, type TaskRetry } from "./task-retries.ts";
import { describeNotes, hashNotes, type KnownNotes, loadNotes } from "#/lib/notes.ts";
import { notifyPhones } from "#/lib/notifications.ts";
import { announce } from "@clanki/db/changes";
import { Db, query } from "@clanki/db/service";
import { isBusy } from "@clanki/contracts/chats/call-steps";
import { applyTurnEvent, INTERRUPTED } from "@clanki/contracts/chats/turn-events";
import { topics } from "@clanki/contracts/topics";
import {
  describeAnswer,
  fitsQuestions,
  isSkipped,
  type Question,
  type QuestionPart,
  type QuestionReply,
} from "@clanki/contracts/chats/questions";
import { isForUser } from "@clanki/contracts/chats/silence";
import { OFFER_SERVER_TOOL } from "@clanki/contracts/integrations/mcp";
import type {
  MessageTaskInput,
  StartTaskInput,
  Task,
  TaskReport,
} from "@clanki/contracts/chats/tasks";
import type { ToolCallPart } from "@clanki/contracts/chats/tool-calls";
import type { ModelChoice } from "@clanki/contracts/providers/model";
import type {
  Chat,
  ChatMessage,
  ChatPart,
  ChatStreamEvent,
  Thread,
  ThreadMessageInput,
  ToolCallDecision,
  TurnEvent,
  UserMessageInput,
} from "@clanki/contracts/chats/types";

type EndedBy =
  /** Nothing stopped it: it is done, or it failed. */
  | "itself"
  /** The user stopped it, or the assistant when it is a task. */
  | "stop"
  /** Another answer takes its place at once, so nobody hears that this one ended. */
  | "replacement"
  /** The server stops. */
  | "server";

type Turn = {
  session: AgentSession;
  /** By name, which can mean another tool in the next turn. */
  tools: ReadonlyMap<string, ServerTool>;
  answer: ChatMessage;
  known: KnownNotes;
  listeners: Set<(event: ChatStreamEvent) => void>;
  /** How often the other messages of the chat have changed. */
  otherChanges: number;
  /** Set as soon as something stops it. It can still be done or fail before it notices. */
  endedBy: EndedBy;
  /** The user wrote something or had to approve something, so the assistant cannot stay silent. */
  mustAnswer: boolean;
  /** It already is the second try after a usage limit. */
  isRetry: boolean;
  /** The calls that needed an approval, also those that have it. */
  approvalIds: Set<string>;
};
type TurnChat = Pick<
  ChatRow,
  | "id"
  | "userId"
  | "title"
  | "provider"
  | "model"
  | "sessionId"
  | "isSaved"
  | "needsHandover"
  | "notesHash"
  | "parentId"
>;
type Lock = { semaphore: Semaphore.Semaphore; users: number };

/**
 * Each one is a program of the vendor that runs on this machine. The thread is not counted, so that
 * tasks never keep it from answering the user.
 */
const MAX_TASKS = 4;

class Turns extends Context.Service<
  Turns,
  {
    readonly running: Map<string, Turn>;
    readonly fibers: FiberMap.FiberMap<string>;
    /** Has the chats that something is happening to, such as an answer that is about to start. */
    readonly locks: Map<string, Lock>;
    readonly places: Semaphore.Semaphore;
    /** Has something when a waiting message may have become possible to answer. */
    readonly deliveries: Queue.Queue<null>;
    readonly delivering: FiberHandle.FiberHandle;
  }
>()("@clanki/server/chats/Turns") {
  static readonly layer = Layer.effect(
    this,
    Effect.all({
      running: Effect.sync(() => new Map<string, Turn>()),
      fibers: FiberMap.make<string>(),
      locks: Effect.sync(() => new Map<string, Lock>()),
      places: Semaphore.make(MAX_TASKS),
      deliveries: Queue.sliding<null>(1),
      // Made last, so that it stops first, and starts nothing while the answers stop.
      delivering: FiberHandle.make(),
    }),
  );
}

export const chatsLayer = Turns.layer;

export class NoRoomForTask extends AppError {
  readonly _tag = "NoRoomForTask";

  constructor() {
    super(
      `Not started: ${MAX_TASKS} background tasks run already, which is the most. Do not try again now. Do the work yourself if it is small. Otherwise tell the user that it waits, and start it when the report of another task arrives.`,
      "no_room_for_task",
      429,
    );
  }
}

class SilenceRefused extends AppError {
  readonly _tag = "SilenceRefused";

  constructor() {
    super(
      "You cannot stay silent now: the user wrote something, or you asked, offered or started something in this answer. Write your answer.",
      "silence_refused",
      409,
    );
  }
}

class TaskNotFound extends AppError {
  readonly _tag = "TaskNotFound";

  constructor() {
    super("This chat started no background task with this id", "task_not_found", 404);
  }
}

class TaskKeepsProvider extends AppError {
  readonly _tag = "TaskKeepsProvider";

  constructor() {
    super("A background task cannot move to another AI", "task_keeps_provider", 409);
  }
}

class ApprovalRefused extends AppError {
  readonly _tag = "ApprovalRefused";

  constructor(options?: ErrorOptions) {
    super("This is not waiting for your approval any more.", "approval_refused", 409, options);
  }
}

class AlwaysRefused extends AppError {
  readonly _tag = "AlwaysRefused";

  constructor() {
    super("Clanki always asks for this.", "always_refused", 400);
  }
}

/** A clock that is slightly off must not waste the only retry. */
const RETRY_MARGIN_MS = 60_000;

/** Tells whether there was a place, so whether it started. */
const takePlace = Effect.fnUntraced(function* <E, R>(
  { parentId }: Pick<ChatRow, "parentId">,
  start: Effect.Effect<void, E, R>,
) {
  if (parentId === null) {
    yield* start;
    return true;
  }
  const { places } = yield* Turns;
  if (!(yield* Semaphore.takeIfAvailable(places, 1))) {
    return false;
  }
  yield* Effect.onError(start, () => Semaphore.release(places, 1));
  return true;
}, Effect.uninterruptible);

const givePlaceBack = Effect.fnUntraced(function* ({ parentId }: Pick<ChatRow, "parentId">) {
  if (parentId !== null) {
    const { places } = yield* Turns;
    yield* Semaphore.release(places, 1);
  }
});

/** One after another, for what must not change under an answer that starts or a message that is taken back. */
const alone = Effect.fnUntraced(function* <T, E, R>(chatId: string, work: Effect.Effect<T, E, R>) {
  const { locks } = yield* Turns;
  return yield* Effect.acquireUseRelease(
    Effect.sync(() => {
      const lock = locks.get(chatId) ?? { semaphore: Semaphore.makeUnsafe(1), users: 0 };
      lock.users += 1;
      locks.set(chatId, lock);
      return lock;
    }),
    ({ semaphore }) => semaphore.withPermit(work),
    (lock) =>
      Effect.sync(() => {
        lock.users -= 1;
        if (lock.users === 0) {
          locks.delete(chatId);
        }
      }),
  );
});

/** Once both the database and `running` have the change, because whoever reads a chat gets both. */
const announceChat = ({ id, parentId }: Pick<ChatRow, "id" | "parentId">) =>
  announce([topics.chat(id), parentId === null ? topics.thread : topics.tasks(parentId)]);

/** Also in the answer that runs, because whoever follows that does not load the chat again. */
const announceWaiting = (
  chatId: string,
  event: ChatStreamEvent & { type: "message-added" | "message-removed" },
) =>
  Turns.use(({ running }) =>
    Effect.sync(() => {
      const turn = running.get(chatId);
      if (turn) {
        turn.otherChanges += 1;
        for (const listener of turn.listeners) {
          listener(event);
        }
      }
      announce([topics.chat(chatId)]);
    }),
  );

/** For a change in an older message, which whoever follows the answer does not load again. */
const announceHistory = Effect.fnUntraced(function* ({
  id,
  userId,
}: Pick<ChatRow, "id" | "userId">) {
  const { running } = yield* Turns;
  const current = running.get(id);
  if (current) {
    current.otherChanges += 1;
  }
  const { chat, turn } = yield* loadLiveChat(id, userId);
  for (const listener of turn?.listeners ?? []) {
    listener({ type: "chat", chat });
  }
  announce([topics.chat(id)]);
});

const isWaitingQuestion = (part: ChatPart): part is QuestionPart =>
  part.type === "question" && part.state === "waiting";

const isOpenCall = (part: ChatPart): part is ToolCallPart =>
  part.type === "tool-call" && isBusy(part.state);

/** Whether it does nothing but wait for the answer to a question. */
const isAtQuestion = ({ answer: { parts } }: Turn) =>
  parts.some(isWaitingQuestion) && !parts.some(isOpenCall);

const isLeftAtQuestion = ({ parts }: Pick<ChatMessage, "parts">) =>
  parts.some((part) => part.type === "question" && part.state === "open");

function getActivity({ answer: { parts } }: Turn): NonNullable<Thread>["activity"] {
  if (parts.some((part) => part.type === "tool-call" && part.state === "waiting")) {
    return "waiting";
  }
  return parts.some(isWaitingQuestion) ? "asking" : "running";
}

const getRequests = ({ answer: { parts }, approvalIds }: Turn): Task["requests"] =>
  parts.flatMap((part) =>
    isWaitingQuestion(part) || (isOpenCall(part) && approvalIds.has(part.id)) ? [part] : [],
  );

/** What an open app shows of it outside of its own chat. */
const describeActivity = ({ parentId }: Pick<ChatRow, "parentId">, turn: Turn) =>
  [
    getActivity(turn),
    ...(parentId === null ? [] : getRequests(turn).map(({ id, state }) => `${id} ${state}`)),
  ].join("\n");

export const getThread = Effect.fnUntraced(function* (userId: string) {
  const { running } = yield* Turns;
  const row = yield* findThreadRow(userId);
  const turn = row && running.get(row.id);
  const thread: Thread = row && { id: row.id, activity: turn ? getActivity(turn) : "idle" };
  return thread;
});

const loadLiveChat = Effect.fnUntraced(function* (chatId: string, userId: string) {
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

const listTasks = Effect.fnUntraced(function* (parentId: string) {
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

const MAX_TITLE_LENGTH = 100;

const createThread = (userId: string, { provider, model }: ModelChoice, title: string) => ({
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
    const title = input.text.replaceAll(/\s+/g, " ").slice(0, MAX_TITLE_LENGTH) || "Image";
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

/** From the next message of the user on. */
export const changeChatModel = Effect.fnUntraced(function* (
  chatId: string,
  userId: string,
  choice: ModelChoice,
) {
  yield* requireProviderName(choice.provider);
  const change = Effect.gen(function* () {
    const chat = yield* findChatRow(chatId, userId);
    if (chat.parentId !== null && choice.provider !== chat.provider) {
      return yield* Effect.fail(new TaskKeepsProvider());
    }
    yield* saveModelChoice(chatId, choice);
    yield* announceHistory(chat);
  });
  // An answer that starts takes the choice that it read.
  yield* alone(chatId, change);
});

/**
 * With another provider, the conversation there is always a new one. An older one would miss what was
 * said in between.
 */
function applyChoice(chat: ChatRow, history: readonly ChatMessage[]): ChatRow {
  if (chat.nextProvider === null) {
    return chat;
  }
  const chosen: ChatRow = {
    ...chat,
    provider: chat.nextProvider,
    model: chat.nextModel,
    nextProvider: null,
    nextModel: null,
  };
  return chosen.provider === chat.provider || history.length === 0
    ? chosen
    : {
        ...chosen,
        sessionId: crypto.randomUUID(),
        isSaved: false,
        needsHandover: true,
        notesHash: null,
      };
}

/** Starts an answer, or keeps the message until that is possible. */
const addMessage = Effect.fnUntraced(function* (chat: ChatRow, message: NewMessage) {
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
) {
  const send = Effect.flatMap(findChatRow(chatId, userId), (chat) =>
    addMessage(chat, { ...input, role: "user" }),
  );
  yield* alone(chatId, send);
  return yield* getChat(chatId, userId);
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

/** Answers all that waits, and this message. Needs a place, and that nothing runs in the chat. */
const goOn = Effect.fnUntraced(function* (
  { id, userId }: Pick<ChatRow, "id" | "userId">,
  message: NewMessage | null,
  { isRetry = false }: { isRetry?: boolean } = {},
) {
  yield* endInterruptedAnswers(id);
  const current = yield* findChatRow(id, userId);
  const { messages } = yield* loadChat(current);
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
    isRetry,
  });
});

/** Stops the answer and starts the next one in its place, which no other chat can take. */
const replaceAnswer = Effect.fnUntraced(function* (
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

/** Goes on with what the user wrote instead of an answer. They can still answer the questions. */
const leaveQuestions = Effect.fnUntraced(function* (chat: ChatRow, turn: Turn) {
  const ids = turn.answer.parts.filter(isWaitingQuestion).map(({ id }) => id);
  const left = yield* leaveQuestionsOpen(chat.id, ids);
  if (left.length === 0) {
    return;
  }
  for (const { id } of left) {
    publish(turn, { type: "question-left", id });
  }
  yield* replaceAnswer(chat, turn, null);
});

export type TurnServices = Turns | ToolServices;

const startTurn = Effect.fnUntraced(function* ({
  chat,
  values,
  isSwitch = false,
  message,
  waiting,
  history,
  isRetry = false,
}: {
  chat: TurnChat;
  values: Parameters<typeof saveAnswerStart>[0];
  /** Whether another provider had the chat until now. */
  isSwitch?: boolean;
  message: NewMessage | null;
  waiting: readonly ChatMessage[];
  history: readonly ChatMessage[];
  isRetry?: boolean;
}) {
  const { running, fibers } = yield* Turns;
  const provider = yield* getProvider(chat.provider);
  const db = yield* Db;
  const notes = yield* loadNotes(chat.userId);
  const known: KnownNotes = { notes };
  const isTask = chat.parentId !== null;
  const agentTools = yield* createAgentTools(
    chat.userId,
    { provider: chat.provider, model: chat.model },
    known,
  );
  // The user would have to open a task for the card of a server.
  const tools = isTask
    ? agentTools.filter(({ name }) => name !== OFFER_SERVER_TOOL)
    : [...agentTools, ...(yield* createParentTools(chat))];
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
  const images = yield* loadImages(asked);

  const turn: Turn = {
    session,
    tools: new Map(tools.map((tool) => [tool.name, tool])),
    answer: { id, role: "assistant", status: "running", error: null, parts: [] },
    known,
    listeners: new Set(),
    otherChanges: 0,
    endedBy: "itself",
    mustAnswer: asked.some(({ role }) => role === "user"),
    isRetry,
    approvalIds: new Set(),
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
          ? [describeHandover(history)]
          : [describeUnfinishedCalls(history.at(-1)), describeLeftQuestions(history.at(-1))]),
        ...asked.map(describeMessage),
      ]
        .filter(Boolean)
        .join("\n\n"),
      images,
    }),
  );
});

function describeMessage({ role, parts }: Pick<ChatMessage, "role" | "parts">): string {
  const text = readText(parts);
  if (role === "user") {
    return text || "See the attached image.";
  }
  const reports = parts.filter((part) => part.type === "report");
  return reports.length > 0
    ? reports.map(describeReport).join("\n\n")
    : `<brief>\nFrom the chat that started you as a background task. The user did not type this.\n\n${text}\n</brief>`;
}

const OUTCOMES: Record<TaskReport["status"], string> = {
  done: "It is done.",
  failed: "It failed, so its work can be unfinished. What it did before that stays.",
  stopped: "The user stopped it, so its work can be unfinished. What it did before that stays.",
};

const describeReport = ({ taskId, title, status, error, text }: TaskReport) =>
  [
    "<task_report>",
    `From Clanki, not typed by the user. Your background task ${JSON.stringify(title)} (id ${taskId}) ended. ${OUTCOMES[status]}${error === null ? "" : ` The reason: ${error}`}`,
    text === ""
      ? "It gave no answer."
      : `${status === "done" ? "Its answer" : "What it wrote until then, which is not a finished answer"}:\n\n${text}`,
    "</task_report>",
  ].join("\n");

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

/** The AI must decide what to do then, so its tasks never wait. */
const requirePlace = <E, R>(chat: Pick<ChatRow, "parentId">, start: Effect.Effect<void, E, R>) =>
  Effect.flatMap(takePlace(chat, start), (hasStarted) =>
    hasStarted ? Effect.void : Effect.fail(new NoRoomForTask()),
  );

type NewTask = Pick<StartTaskInput, "title" | "brief"> & {
  id: string;
  /** Of the thread, which shows a card there. */
  callId: string | null;
};

const startTask = (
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
    const message: NewMessage = { role: "clanki", text: brief, images: [] };
    yield* alone(
      task.id,
      requirePlace(
        task,
        startTurn({ chat: task, values: task, message, waiting: [], history: [] }),
      ),
    );
    return { id: task.id, title, state: "running" };
  });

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

const findTask = Effect.fnUntraced(function* (parent: TurnChat, taskId: string) {
  const task = (yield* listTaskRows(parent.id)).find(({ id }) => id === taskId);
  return task ?? (yield* Effect.fail(new TaskNotFound()));
});

const describeRequest = (request: Task["requests"][number]) =>
  request.type === "question"
    ? { questions: request.questions.map(({ question }) => question) }
    : { approvalOf: request.name };

const readTask = Effect.fnUntraced(function* (parent: TurnChat, taskId: string) {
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

const messageTask = (
  parent: TurnChat,
  { id, message }: MessageTaskInput,
): Effect.Effect<unknown, AppError, TurnServices> =>
  Effect.gen(function* () {
    const { running } = yield* Turns;
    const task = yield* findTask(parent, id);
    const next: NewMessage = { role: "clanki", text: message, images: [] };
    yield* alone(
      id,
      Effect.suspend(() => {
        const turn = running.get(id);
        return turn ? replaceAnswer(task, turn, next) : requirePlace(task, goOn(task, next));
      }),
    );
    return { id, title: task.title, state: "running" };
  });

const stopTask = Effect.fnUntraced(function* (parent: TurnChat, taskId: string) {
  const task = yield* findTask(parent, taskId);
  // In this order, because an answer that just reached the limit still plans a retry.
  yield* alone(task.id, Effect.andThen(stopTurn(task.id), dropTaskRetry(task.id)));
  for (const id of yield* dropWaitingReports(task)) {
    yield* announceWaiting(parent.id, { type: "message-removed", id });
  }
  return yield* readTask(parent, task.id);
});

const staySilent = Effect.fnUntraced(function* ({ id }: TurnChat) {
  const { running } = yield* Turns;
  const turn = running.get(id);
  if (!turn || turn.mustAnswer || turn.answer.parts.some(isForUser)) {
    return yield* Effect.fail(new SilenceRefused());
  }
  return "The user sees nothing of this answer. End it now, without any text.";
});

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

/** Ends what the last run of the server left unfinished. Only for before the first answer starts. */
export const cleanUpChats = endInterruptedAnswers();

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

/** They are unknown until this worked. */
const recallNotes = Effect.fnUntraced(function* (userId: string, known: KnownNotes) {
  known.notes = null;
  known.notes = yield* loadNotes(userId);
  return describeNotes(known.notes);
});

const report = (error: unknown) =>
  Effect.sync(() => captureUnexpectedError(error, { source: "chat" }));

const runTurn = Effect.fnUntraced(function* (chat: TurnChat, turn: Turn, message: UserMessage) {
  const { id: chatId } = chat;
  const { running, deliveries } = yield* Turns;
  const outcome = yield* readAnswer(chat, turn, message).pipe(
    Effect.catchCause((cause) =>
      Effect.as(
        report(new Error("An answer ended unexpectedly.", { cause: Cause.squash(cause) })),
        failure("failed", "Something went wrong during this answer."),
      ),
    ),
  );
  const { end, retryAt } = planRetry(chat, turn, describeStop(turn, outcome));
  const ended: EndedAnswer = { ...applyTurnEvent(turn.answer, end), status: end.status };
  const { notes } = turn.known;
  // The vendor's copy can miss the message or the calls of an answer that ended early.
  const isComplete = ended.status === "done" && turn.endedBy !== "replacement";
  const reported = yield* saveAnswer(chat, ended, {
    isSaved: turn.session.isSaved,
    needsHandover: chat.needsHandover && !isComplete,
    notesHash: notes && isComplete ? hashNotes(notes) : null,
    isReplaced: turn.endedBy === "replacement",
    retryAt,
  }).pipe(Effect.catchCause((cause) => Effect.as(report(Cause.squash(cause)), null)));
  // From here on nobody can replace it, so the check has to follow at once.
  running.delete(chatId);
  if (turn.endedBy === "replacement") {
    publish(turn, end);
  } else {
    yield* givePlaceBack(chat);
    publish(turn, end);
    announceChat(chat);
  }
  // Also when it was replaced only after it had ended by itself.
  if (reported) {
    const { threadId, message: added } = reported;
    yield* announceWaiting(threadId, { type: "message-added", message: added });
  }
  yield* Queue.offer(deliveries, null);
}, Effect.uninterruptible);

type TurnEnd = TurnEvent & { type: "end" };

/** Only for a task, and once. Not every provider tells when its limit resets. */
function planRetry({ parentId }: TurnChat, turn: Turn, end: TurnEnd) {
  const { error } = end;
  const isOver = turn.isRetry || turn.endedBy === "stop" || turn.endedBy === "replacement";
  if (parentId === null || isOver || error?.code !== "limit-reached" || !error.resetsAt) {
    return { end, retryAt: null };
  }
  const message = `${error.message} Clanki tries once more after it resets.`;
  return {
    end: { ...end, error: { ...error, message } },
    retryAt: new Date(error.resetsAt.getTime() + RETRY_MARGIN_MS),
  };
}

/** Nobody may read or hear that the user stopped it when the server did, or their next message. */
function describeStop({ endedBy, answer }: Turn, end: TurnEnd): TurnEnd {
  if (end.status !== "stopped") {
    return end;
  }
  switch (endedBy) {
    case "itself":
    case "stop":
      return end;
    case "replacement":
      return isLeftAtQuestion(answer) ? { ...end, status: "done" } : end;
    case "server":
      return failure(INTERRUPTED.code, INTERRUPTED.message);
  }
}

function failure(code: string, message: string, resetsAt?: Date): TurnEnd {
  return {
    type: "end",
    status: "failed",
    error: { code, message, ...(resetsAt && { resetsAt }) },
  };
}

const readAnswer = Effect.fnUntraced(function* (chat: TurnChat, turn: Turn, message: UserMessage) {
  const { session } = turn;
  const events = yield* session.send(message);
  const reading = yield* events.pipe(
    Stream.tap((event) => followEvent(chat, turn, event)),
    Stream.runLast,
    Effect.forkChild({ uninterruptible: true }),
  );
  // Goes on reading after an interruption: the session still tells how its calls ended.
  yield* Effect.interruptible(Fiber.await(reading)).pipe(
    Effect.onInterrupt(() => {
      // Whoever else stops an answer says so first.
      if (turn.endedBy === "itself") {
        turn.endedBy = "server";
      }
      return session.stop;
    }),
    Effect.exit,
  );
  return yield* Fiber.join(reading).pipe(Effect.flatMap(endOfAnswer), Effect.catch(endByError));
}, Effect.scoped);

const followEvent = Effect.fnUntraced(function* (chat: TurnChat, turn: Turn, event: SessionEvent) {
  const { deliveries } = yield* Turns;
  const chatId = chat.id;
  if (event.type === "done") {
    return;
  }
  if (event.type === "forgot") {
    turn.known.notes = null;
    return;
  }
  const activity = describeActivity(chat, turn);
  if (event.type === "tool-call" && event.needsApproval) {
    turn.approvalIds.add(event.id);
  }
  publish(turn, toTurnEvent(event));
  if (event.type !== "text" && event.type !== "reasoning") {
    yield* saveAnswerParts(turn.answer);
  }
  if (describeActivity(chat, turn) !== activity) {
    announceChat(chat);
  }
  if (event.type === "question") {
    const asked = turn.answer.parts.flatMap((part) => (part.type === "question" ? part.id : []));
    if (yield* closeOlderQuestions(chatId, asked)) {
      // The user can start over meanwhile, which closes the chat.
      yield* announceHistory(chat).pipe(Effect.catchTag("ChatNotFound", () => Effect.void));
    }
  }
  if (isAtQuestion(turn)) {
    // The user can have written something before it asked.
    yield* Queue.offer(deliveries, null);
  }
  const about =
    event.type === "question"
      ? "question"
      : event.type === "tool-call" && event.needsApproval
        ? "approval"
        : null;
  if (about) {
    turn.mustAnswer = true;
    // The answer goes on without it.
    const { parentId } = chat;
    const asker = parentId === null ? { chatId } : { chatId: parentId, taskId: chatId };
    yield* query((db) => notifyPhones(db, { ...asker, about })).pipe(
      Effect.catchCause((cause) => report(Cause.squash(cause))),
    );
  }
});

const endOfAnswer = Effect.fnUntraced(function* (last: Option.Option<SessionEvent>) {
  const event = Option.getOrUndefined(last);
  if (event?.type !== "done") {
    return yield* Effect.die(new Error("The session ended without a last event."));
  }
  const end: TurnEnd = { type: "end", status: event.stopped ? "stopped" : "done", error: null };
  return end;
});

/** Two of these name tools and calls. The report has their own message. */
function describeError(error: AiError): string {
  if (error instanceof ContainmentBroken) {
    return "The assistant tried something that Clanki does not allow, so Clanki stopped the answer.";
  }
  return error instanceof OutcomeNotSaved
    ? "Clanki could not save what the assistant did. Check whether it was done before you ask again."
    : error.message;
}

const endByError = (error: AiError) =>
  Effect.sync(() => {
    if (error.code === "containment" || error.code === "failed") {
      captureError(error, { source: "chat" });
    }
    const resetsAt = "resetsAt" in error ? error.resetsAt : undefined;
    return failure(error.code, describeError(error), resetsAt);
  });

function toTurnEvent(event: Exclude<SessionEvent, { type: "done" | "forgot" }>): TurnEvent {
  switch (event.type) {
    case "tool-call": {
      const { needsApproval, ...call } = event;
      return { type: "tool-call", call: { ...call, state: needsApproval ? "waiting" : "ready" } };
    }
    case "tool-running":
      return { type: "tool-state", id: event.id, state: "running" };
    case "tool-finished":
      return { type: "tool-state", id: event.id, state: event.outcome };
    default:
      return event;
  }
}

function publish(turn: Turn, event: TurnEvent) {
  turn.answer = applyTurnEvent(turn.answer, event);
  for (const listener of turn.listeners) {
    listener(event);
  }
}

/** The vendor may not save a turn that was stopped, and with it what the task has to do. */
function describeUnfinishedWork(history: readonly ChatMessage[]): string | undefined {
  const lastDone = history.findLastIndex(
    (message) =>
      message.role === "assistant" && message.status === "done" && !isLeftAtQuestion(message),
  );
  const texts = history
    .slice(lastDone + 1)
    .flatMap(({ role, parts }) => (role === "assistant" ? [] : readText(parts) || []));
  return texts.length === 0
    ? undefined
    : `[Note from Clanki: you did not finish what you were asked before. That was:]\n\n${texts.join("\n\n")}`;
}

/** The vendor's copy can miss how its calls ended. Leaves out text from elsewhere, on purpose. */
function describeUnfinishedCalls(previous: ChatMessage | undefined): string | undefined {
  const calls =
    previous?.parts.filter((part) => part.type === "tool-call" || part.type === "question") ?? [];
  if (previous?.status === "done" || calls.length === 0) {
    return undefined;
  }
  const outcomes = calls.map((call) => {
    if (call.type === "question") {
      return `question to the user: ${call.state === "answered" ? "answered" : "not answered"}`;
    }
    return `${call.name}: ${describeOutcome(call.state)}`;
  });
  return `[Note from Clanki: your previous answer ended early. Your tool calls in it: ${outcomes.join("; ")}.]`;
}

function describeLeftQuestions(previous: ChatMessage | undefined): string | undefined {
  const questions = (previous?.parts ?? []).flatMap((part) =>
    part.type === "question" && part.state === "open"
      ? part.questions.map(({ question }) => `- ${question}`)
      : [],
  );
  return questions.length === 0
    ? undefined
    : `[Note from Clanki: the user wrote this message while your questions were open, and did not answer them there. It may be about something else. Deal with the message, and go on with what you asked them for: when the message does not hold the answer to a question, take a sensible guess, and say in a few words what you assumed. Do not ask the same again. The questions stay on their screen, so an answer can still come later. You asked:\n${questions.join("\n")}]`;
}

const describeReply = (questions: readonly Question[], { answers }: QuestionReply) =>
  questions
    .flatMap(({ question }, index) => {
      const answer = answers[index];
      return answer && !isSkipped(answer) ? `${question} **${describeAnswer(answer)}**` : [];
    })
    .join("\n\n");

const sendEvents = Effect.fnUntraced(function* (
  chatId: string,
  userId: string,
  send: (event: ChatStreamEvent) => void,
) {
  const { chat, turn } = yield* loadLiveChat(chatId, userId);
  yield* Effect.callback((resume: (done: Effect.Effect<void>) => void) => {
    // All in one go, so that no event is missed or sent twice.
    send({ type: "chat", chat: turn ? withAnswer(chat, turn) : chat });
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
export const followChat = (chatId: string, userId: string) =>
  Effect.map(
    findChatRow(chatId, userId),
    () => (send: (event: ChatStreamEvent) => void) => sendEvents(chatId, userId, send),
  );

export const decideToolCall = Effect.fnUntraced(function* (
  chatId: string,
  userId: string,
  callId: string,
  decision: ToolCallDecision,
) {
  const { running } = yield* Turns;
  yield* findChatRow(chatId, userId);
  const turn = running.get(chatId) ?? (yield* Effect.fail(new ApprovalRefused()));
  const allowAlways = findCallTool(turn, callId)?.allowAlways;
  if (decision === "always" && !allowAlways) {
    return yield* Effect.fail(new AlwaysRefused());
  }
  yield* turn.session
    .decide(callId, decision !== "deny")
    .pipe(
      Effect.catchTag("CallNotWaiting", (error) =>
        Effect.fail(new ApprovalRefused({ cause: error })),
      ),
    );
  if (decision === "always" && allowAlways) {
    yield* allowAlways;
    yield* approveAllowedCalls;
  }
});

function findCallTool({ answer: { parts }, tools }: Turn, callId: string): ServerTool | undefined {
  const call = parts.find((part) => part.type === "tool-call" && part.id === callId);
  return call?.type === "tool-call" ? tools.get(call.name) : undefined;
}

/** The other calls, in any chat, that wait for what the user now always allows. */
const approveAllowedCalls = Effect.gen(function* () {
  const { running } = yield* Turns;
  for (const turn of running.values()) {
    for (const { id, state } of getRequests(turn)) {
      const needsApproval = findCallTool(turn, id)?.needsApproval;
      if (state === "waiting" && Effect.isEffect(needsApproval) && !(yield* needsApproval)) {
        // The user can have decided on it, or stopped it, meanwhile.
        yield* turn.session
          .decide(id, true)
          .pipe(Effect.catchTag("CallNotWaiting", () => Effect.void));
      }
    }
  }
});

export const answerQuestion = Effect.fnUntraced(function* (
  chatId: string,
  userId: string,
  questionId: string,
  reply: QuestionReply,
) {
  const { running } = yield* Turns;
  const answer = Effect.gen(function* () {
    const chat = yield* findChatRow(chatId, userId);
    const turn = running.get(chatId);
    if (turn?.answer.parts.some((part) => isWaitingQuestion(part) && part.id === questionId)) {
      return yield* turn.session.answer(questionId, reply);
    }
    const questions = yield* findOpenQuestions(chatId, questionId);
    if (!questions) {
      return yield* Effect.fail(new QuestionNotOpen());
    }
    if (!fitsQuestions(reply, questions)) {
      return yield* Effect.fail(new AnswerRefused());
    }
    const text = describeReply(questions, reply);
    if (text !== "") {
      yield* addMessage(chat, { role: "user", text, images: [] });
    }
    // Last, so that the user can try again when the message could not be sent.
    yield* saveLateReply(chatId, questionId, reply);
    yield* announceHistory(chat);
  });
  yield* alone(chatId, answer);
});

export const stopChat = Effect.fnUntraced(function* (chatId: string, userId: string) {
  yield* findChatRow(chatId, userId);
  yield* alone(chatId, stopTurn(chatId));
});

/** Only with `alone()`, so that it also stops an answer that is about to take the place of another. */
const stopTurn = (chatId: string) =>
  Turns.use(({ running, fibers }) => {
    const turn = running.get(chatId);
    if (turn) {
      turn.endedBy = "stop";
    }
    return FiberMap.remove(fibers, chatId);
  });

export const stopAllChats = Turns.use(({ fibers, delivering }) =>
  Effect.andThen(FiberHandle.clear(delivering), FiberMap.clear(fibers)),
);
