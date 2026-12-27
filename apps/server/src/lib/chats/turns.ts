import {
  type AgentSession,
  type AiError,
  QuestionNotOpen,
  type SessionEvent,
  type UserMessage,
} from "@clanki/providers";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FiberMap from "effect/FiberMap";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";

import { getModelForNewChats, getProvider, requireModelChoice } from "#/lib/ai/service.ts";
import { AGENT_MAX_STEPS, createSystemPrompt } from "#/lib/ai/tools/index.ts";
import { createAgentTools } from "#/lib/ai/tools/server.ts";
import { AppError } from "@clanki/contracts/errors";
import { captureError, captureUnexpectedError } from "#/lib/sentry/capture.ts";

import {
  chatToolCallStore,
  deleteChatRow,
  endInterruptedAnswers,
  findChatRow,
  listChatRows,
  loadChat,
  saveAnswer,
  saveAnswerParts,
  saveChatModel,
  saveUserMessage,
} from "./store.ts";
import { describeNotes, hashNotes, type KnownNotes, loadNotes } from "#/lib/notes.ts";
import { notifyPhones } from "#/lib/notifications.ts";
import { announce } from "@clanki/db/changes";
import { Db, query } from "@clanki/db/service";
import { applyTurnEvent, INTERRUPTED } from "@clanki/contracts/chats/turn-events";
import { topics } from "@clanki/contracts/topics";
import type { QuestionReply } from "@clanki/contracts/chats/questions";
import type {
  Chat,
  ChatMessage,
  ChatStreamEvent,
  ChatSummary,
  CreateChatInput,
  TurnEvent,
  UserMessageInput,
} from "@clanki/contracts/chats/types";

type Turn = {
  session: AgentSession;
  answer: ChatMessage;
  known: KnownNotes;
  listeners: Set<(event: TurnEvent) => void>;
};

/** Each one is a program of the vendor that runs on this machine. */
const MAX_TURNS = 5;

export class Turns extends Context.Service<
  Turns,
  {
    readonly running: Map<string, Turn>;
    readonly fibers: FiberMap.FiberMap<string>;
    readonly busyChats: Set<string>;
    readonly places: Semaphore.Semaphore;
  }
>()("@clanki/server/chats/Turns") {
  static readonly layer = Layer.effect(
    this,
    Effect.all({
      running: Effect.sync(() => new Map<string, Turn>()),
      fibers: FiberMap.make<string>(),
      busyChats: Effect.sync(() => new Set<string>()),
      places: Semaphore.make(MAX_TURNS),
    }),
  );
}

class ChatBusy extends AppError {
  readonly _tag = "ChatBusy";

  constructor() {
    super("The assistant is still working on the previous message", "chat_busy", 409);
  }
}

class TooManyAnswers extends AppError {
  readonly _tag = "TooManyAnswers";

  constructor() {
    super(
      `The assistant is already busy in ${MAX_TURNS} chats. Stop one, answer its question or wait for it to finish.`,
      "too_many_answers",
      429,
    );
  }
}

class ApprovalRefused extends AppError {
  readonly _tag = "ApprovalRefused";

  constructor({ message, cause }: { message: string; cause?: unknown }) {
    super(message, "approval_refused", 409, { cause });
  }
}

const takePlace = Effect.fnUntraced(function* <E, R>(start: Effect.Effect<void, E, R>) {
  const { places } = yield* Turns;
  if (!(yield* Semaphore.takeIfAvailable(places, 1))) {
    return yield* Effect.fail(new TooManyAnswers());
  }
  yield* Effect.onError(start, () => Semaphore.release(places, 1));
}, Effect.uninterruptible);

const reserve = Effect.fnUntraced(function* <T, E, R>(
  chatId: string,
  work: Effect.Effect<T, E, R>,
) {
  const { busyChats } = yield* Turns;
  return yield* Effect.acquireUseRelease(
    Effect.suspend(() => {
      if (busyChats.has(chatId)) {
        return Effect.fail(new ChatBusy());
      }
      busyChats.add(chatId);
      return Effect.void;
    }),
    () => work,
    () =>
      Effect.sync(() => {
        busyChats.delete(chatId);
      }),
  );
});

/** Once both the database and `running` have the change, because whoever reads a chat gets both. */
const announceChat = (chatId: string) => announce([topics.chats, topics.chat(chatId)]);

export const listChats = Effect.fnUntraced(function* (userId: string) {
  const { running } = yield* Turns;
  const rows = yield* listChatRows(userId);
  return rows.map(({ id, title }): ChatSummary => {
    const turn = running.get(id);
    return { id, title, activity: turn ? getActivity(turn) : "idle" };
  });
});

function getActivity({ answer: { parts } }: Turn): ChatSummary["activity"] {
  if (parts.some((part) => part.type === "tool-call" && part.state === "waiting")) {
    return "waiting";
  }
  return parts.some((part) => part.type === "question" && part.state === "waiting")
    ? "asking"
    : "running";
}

const loadLiveChat = Effect.fnUntraced(function* (chatId: string, userId: string) {
  const { running, busyChats } = yield* Turns;
  const row = yield* findChatRow(chatId, userId);
  for (;;) {
    const turn = running.get(chatId);
    const chat = yield* loadChat(row);
    // The turn can start or end while the database answers.
    if (turn === running.get(chatId)) {
      if (turn) {
        return { turn, chat: withAnswer(chat, turn) };
      }
      return { turn, chat: busyChats.has(chatId) ? chat : endWithoutTurn(chat) };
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

const MAX_TITLE_LENGTH = 100;

export const createChat = Effect.fnUntraced(function* (
  userId: string,
  { modelChoice, ...message }: CreateChatInput,
) {
  const { provider, model } = yield* modelChoice
    ? requireModelChoice(modelChoice)
    : getModelForNewChats;
  const chat = {
    id: crypto.randomUUID(),
    userId,
    provider,
    model,
    title: message.text.replaceAll(/\s+/g, " ").slice(0, MAX_TITLE_LENGTH) || "Image",
    isSaved: false,
    notesHash: null,
  };
  yield* reserve(
    chat.id,
    takePlace(startTurn({ chat, values: chat, message, previous: undefined })),
  );
  return yield* getChat(chat.id, userId);
});

/** From the next answer on. */
export const changeChatModel = Effect.fnUntraced(function* (
  chatId: string,
  userId: string,
  model: string,
) {
  yield* findChatRow(chatId, userId);
  yield* saveChatModel(chatId, model);
  announce([topics.chat(chatId)]);
});

export const sendMessage = Effect.fnUntraced(function* (
  chatId: string,
  userId: string,
  message: UserMessageInput,
) {
  const { running } = yield* Turns;
  const answer = Effect.gen(function* () {
    const chat = yield* findChatRow(chatId, userId);
    if (running.has(chatId)) {
      return yield* Effect.fail(new ChatBusy());
    }
    yield* takePlace(
      Effect.gen(function* () {
        yield* endInterruptedAnswers(chatId);
        const previous = (yield* loadChat(chat)).messages.at(-1);
        yield* startTurn({ chat, values: { id: chatId }, message, previous });
      }),
    );
  });
  yield* reserve(chatId, answer);
  return yield* getChat(chatId, userId);
});

const startTurn = Effect.fnUntraced(function* ({
  chat,
  values,
  message,
  previous,
}: {
  chat: {
    id: string;
    userId: string;
    provider: string;
    model: string | null;
    isSaved: boolean;
    notesHash: string | null;
  };
  values: Parameters<typeof saveUserMessage>[0];
  message: UserMessageInput;
  previous: ChatMessage | undefined;
}) {
  const { running, fibers } = yield* Turns;
  const provider = yield* getProvider(chat.provider);
  const db = yield* Db;
  const notes = yield* loadNotes(chat.userId);
  const known: KnownNotes = { notes };
  const tools = yield* createAgentTools(
    chat.userId,
    { provider: chat.provider, model: chat.model },
    known,
  );
  // In a message, because a new note in the system prompt would make every chat miss the vendor's cache.
  const news = hashNotes(notes) === chat.notesHash ? undefined : describeNotes(notes);
  const session = provider.openSession({
    id: chat.id,
    mustExist: chat.isSaved,
    systemPrompt: createSystemPrompt(tools),
    tools,
    toolCalls: yield* chatToolCallStore,
    webSearch: true,
    questions: true,
    maxSteps: AGENT_MAX_STEPS,
    recall: recallNotes(chat.userId, known).pipe(Effect.provideService(Db, db)),
    ...(chat.model === null ? {} : { model: chat.model }),
  });
  const id = yield* saveUserMessage(values, message);

  const turn: Turn = {
    session,
    answer: { id, role: "assistant", status: "running", error: null, parts: [] },
    known,
    listeners: new Set(),
  };
  running.set(chat.id, turn);
  announceChat(chat.id);
  yield* FiberMap.run(
    fibers,
    chat.id,
    runTurn(chat.id, turn, {
      text: [news, describeUnfinishedCalls(previous), message.text || "See the attached image."]
        .filter(Boolean)
        .join("\n\n"),
      images: message.images,
    }),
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

const runTurn = Effect.fnUntraced(function* (chatId: string, turn: Turn, message: UserMessage) {
  const { running, places } = yield* Turns;
  const end = yield* readAnswer(chatId, turn, message).pipe(
    Effect.catchCause((cause) =>
      Effect.as(
        report(new Error("An answer ended unexpectedly.", { cause: Cause.squash(cause) })),
        failure("failed", "Something went wrong during this answer."),
      ),
    ),
  );
  const answer = applyTurnEvent(turn.answer, end);
  const { notes } = turn.known;
  yield* saveAnswer(chatId, answer, {
    isSaved: turn.session.isSaved,
    // The vendor's copy can miss the message or the calls of an answer that ended early.
    notesHash: notes && answer.status === "done" ? hashNotes(notes) : null,
  }).pipe(Effect.catchCause((cause) => report(Cause.squash(cause))));
  yield* Semaphore.release(places, 1);
  running.delete(chatId);
  publish(turn, end);
  announceChat(chatId);
}, Effect.uninterruptible);

type TurnEnd = TurnEvent & { type: "end" };

function failure(code: string, message: string, resetsAt?: Date): TurnEnd {
  return {
    type: "end",
    status: "failed",
    error: { code, message, ...(resetsAt && { resetsAt }) },
  };
}

const readAnswer = Effect.fnUntraced(function* (chatId: string, turn: Turn, message: UserMessage) {
  const { session } = turn;
  const events = yield* session.send(message);
  const reading = yield* events.pipe(
    Stream.tap((event) => followEvent(chatId, turn, event)),
    Stream.runLast,
    Effect.forkChild({ uninterruptible: true }),
  );
  // Goes on reading after an interruption: the session still tells how its calls ended.
  yield* Effect.interruptible(Fiber.await(reading)).pipe(
    Effect.onInterrupt(() => session.stop),
    Effect.exit,
  );
  return yield* Fiber.join(reading).pipe(Effect.flatMap(endOfAnswer), Effect.catch(endByError));
}, Effect.scoped);

const followEvent = Effect.fnUntraced(function* (chatId: string, turn: Turn, event: SessionEvent) {
  if (event.type === "done") {
    return;
  }
  if (event.type === "forgot") {
    turn.known.notes = null;
    return;
  }
  const activity = getActivity(turn);
  publish(turn, toTurnEvent(event));
  if (event.type !== "text" && event.type !== "reasoning") {
    yield* saveAnswerParts(turn.answer);
  }
  if (getActivity(turn) !== activity) {
    announceChat(chatId);
  }
  const about =
    event.type === "question"
      ? "question"
      : event.type === "tool-call" && event.needsApproval
        ? "approval"
        : null;
  if (about) {
    // The answer goes on without it.
    yield* query((db) => notifyPhones(db, { chatId, about })).pipe(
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

const endByError = (error: AiError) =>
  Effect.sync(() => {
    if (error.code === "containment" || error.code === "failed") {
      captureError(error, { source: "chat" });
    }
    const resetsAt = "resetsAt" in error ? error.resetsAt : undefined;
    return failure(error.code, error.message, resetsAt);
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
    const { name, state } = call;
    if (state === "finished") {
      return `${name}: done`;
    }
    return state === "failed"
      ? `${name}: failed, or may still take effect. Check before you try again`
      : `${name}: did not run`;
  });
  return `[Note from Clanki: your previous answer ended early. Your tool calls in it: ${outcomes.join("; ")}.]`;
}

export const followChat = Effect.fnUntraced(function* (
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
    const listener = (event: TurnEvent) => {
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

export const decideToolCall = Effect.fnUntraced(function* (
  chatId: string,
  userId: string,
  callId: string,
  approved: boolean,
) {
  const { running } = yield* Turns;
  yield* findChatRow(chatId, userId);
  const { session } =
    running.get(chatId) ??
    (yield* Effect.fail(
      new ApprovalRefused({ message: "This call is not waiting for approval." }),
    ));
  yield* session
    .decide(callId, approved)
    .pipe(
      Effect.catchTag("CallNotWaiting", (error) =>
        Effect.fail(new ApprovalRefused({ message: error.message, cause: error })),
      ),
    );
});

export const answerQuestion = Effect.fnUntraced(function* (
  chatId: string,
  userId: string,
  questionId: string,
  reply: QuestionReply,
) {
  const { running } = yield* Turns;
  yield* findChatRow(chatId, userId);
  const { session } = running.get(chatId) ?? (yield* Effect.fail(new QuestionNotOpen()));
  yield* session.answer(questionId, reply);
});

export const stopChat = Effect.fnUntraced(function* (chatId: string, userId: string) {
  yield* findChatRow(chatId, userId);
  yield* stopTurn(chatId);
});

const stopTurn = (chatId: string) => Turns.use(({ fibers }) => FiberMap.remove(fibers, chatId));

export const deleteChat = Effect.fnUntraced(function* (chatId: string, userId: string) {
  const chat = yield* findChatRow(chatId, userId);
  yield* reserve(
    chatId,
    Effect.gen(function* () {
      yield* stopTurn(chatId);
      const provider = yield* getProvider(chat.provider);
      // First the copy that the user cannot see, so that they can try again when this fails.
      yield* provider.deleteSession(chatId);
      yield* deleteChatRow(chatId);
      announceChat(chatId);
    }),
  );
});

export const stopAllChats = Turns.use(({ fibers }) => FiberMap.clear(fibers));
