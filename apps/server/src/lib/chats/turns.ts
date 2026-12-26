import { AiError, type AgentSession, type SessionEvent } from "@clanki/providers";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FiberMap from "effect/FiberMap";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";

import { AiProviders } from "#/lib/ai/service.ts";
import { AGENT_MAX_STEPS, SYSTEM_PROMPT } from "#/lib/ai/tools/index.ts";
import { createAgentTools } from "#/lib/ai/tools/server.ts";
import { AppError } from "@clanki/contracts/errors";
import type { Db } from "@clanki/db/service";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

import {
  chatToolCallStore,
  deleteChatRow,
  endInterruptedAnswers,
  findChatRow,
  listChatRows,
  loadChat,
  saveAnswer,
  saveAnswerParts,
  saveUserMessage,
} from "./store.ts";
import { applyTurnEvent, INTERRUPTED } from "@clanki/contracts/chats/turn-events";
import type {
  Chat,
  ChatMessage,
  ChatStreamEvent,
  ChatSummary,
  TurnEvent,
  UserMessageInput,
} from "@clanki/contracts/chats/types";

type Turn = {
  session: AgentSession;
  answer: ChatMessage;
  listeners: Set<(event: TurnEvent) => void>;
};

/** Each one is a program of the vendor that runs on this machine. */
const MAX_TURNS = 5;

/**
 * The answers that are being written. They go on without a browser. A chat has at most one, and so
 * at most one open session. When the services stop, they stop.
 */
export class Turns extends Context.Service<
  Turns,
  {
    readonly running: Map<string, Turn>;
    /** What writes each answer. Interrupting it stops the answer. */
    readonly fibers: FiberMap.FiberMap<string>;
    /** Chats that are about to get a turn, or to disappear. */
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

/** Runs `start` when there is room for one more answer. The place is free again when that ends. */
const takePlace = Effect.fnUntraced(function* <E, R>(start: Effect.Effect<void, E, R>) {
  const { places } = yield* Turns;
  if (!(yield* Semaphore.takeIfAvailable(places, 1))) {
    return yield* Effect.fail(new TooManyAnswers());
  }
  yield* Effect.onError(start, () => Semaphore.release(places, 1));
}, Effect.uninterruptible);

/** Runs `work` while nobody else can start a turn in this chat. */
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

export const listChats = Effect.fnUntraced(function* (userId: string) {
  const { running } = yield* Turns;
  const rows = yield* listChatRows(userId);
  return rows.map(({ id, title }): ChatSummary => {
    const turn = running.get(id);
    const isWaiting = turn?.answer.parts.some(
      (part) => part.type === "tool-call" && part.state === "waiting",
    );
    return { id, title, activity: isWaiting ? "waiting" : turn ? "running" : "idle" };
  });
});

/** The chat as it is now, with the turn that is running at this very moment. */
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

export const createChat = Effect.fnUntraced(function* (userId: string, message: UserMessageInput) {
  const ai = yield* AiProviders;
  const chat = {
    id: crypto.randomUUID(),
    userId,
    provider: yield* ai.chosen,
    title: message.text.replaceAll(/\s+/g, " ").slice(0, MAX_TITLE_LENGTH) || "Image",
    isSaved: false,
  };
  yield* reserve(
    chat.id,
    takePlace(startTurn({ chat, values: chat, message, previous: undefined })),
  );
  return yield* getChat(chat.id, userId);
});

export const sendMessage = Effect.fnUntraced(function* (
  chatId: string,
  userId: string,
  message: UserMessageInput,
) {
  const { running } = yield* Turns;
  yield* findChatRow(chatId, userId);
  const answer = Effect.gen(function* () {
    // Read again: another turn can have ended since.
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
  chat: { id: string; userId: string; provider: string; isSaved: boolean };
  values: Parameters<typeof saveUserMessage>[0];
  message: UserMessageInput;
  previous: ChatMessage | undefined;
}) {
  const { running, fibers } = yield* Turns;
  const ai = yield* AiProviders;
  const provider = yield* ai.get(chat.provider);
  // The tools run when the vendor calls them, which is outside of Effect.
  const runEffect = Effect.runPromiseWith(yield* Effect.context<Db>());
  const session = provider.openSession({
    id: chat.id,
    mustExist: chat.isSaved,
    systemPrompt: SYSTEM_PROMPT,
    tools: createAgentTools(chat.userId, runEffect),
    toolCalls: chatToolCallStore,
    maxSteps: AGENT_MAX_STEPS,
    ...(yield* ai.modelOption(chat.provider, "chat")),
  });
  const id = yield* saveUserMessage(values, message);

  const turn: Turn = {
    session,
    answer: { id, role: "assistant", status: "running", error: null, parts: [] },
    listeners: new Set(),
  };
  running.set(chat.id, turn);
  yield* FiberMap.run(
    fibers,
    chat.id,
    runTurn(chat.id, turn, {
      text: [describeUnfinishedCalls(previous), message.text || "See the attached image."]
        .filter(Boolean)
        .join("\n\n"),
      images: message.images,
    }),
  );
});

const report = (error: unknown) =>
  Effect.sync(() => captureUnexpectedError(error, { source: "chat" }));

/** Never fails: whatever goes wrong ends up in the answer. Interruption stops the answer, and waits. */
const runTurn = Effect.fnUntraced(function* (
  chatId: string,
  turn: Turn,
  message: Parameters<AgentSession["send"]>[0],
) {
  const { running, places } = yield* Turns;
  const end = yield* readAnswer(turn, message).pipe(
    Effect.catchCause((cause) =>
      Effect.as(
        report(Cause.squash(cause)),
        failure("failed", "Something went wrong during this answer."),
      ),
    ),
  );
  const answer = applyTurnEvent(turn.answer, end);
  yield* saveAnswer(chatId, answer, { isSaved: turn.session.isSaved }).pipe(
    Effect.catchCause((cause) => report(Cause.squash(cause))),
  );
  yield* Semaphore.release(places, 1);
  running.delete(chatId);
  publish(turn, end);
}, Effect.uninterruptible);

type TurnEnd = TurnEvent & { type: "end" };

function failure(code: string, message: string): TurnEnd {
  return { type: "end", status: "failed", error: { code, message } };
}

const readAnswer = Effect.fnUntraced(function* (
  turn: Turn,
  message: Parameters<AgentSession["send"]>[0],
) {
  const { session } = turn;
  // Before anything else, because only a session that has a message can be stopped.
  const events = session.send(message);
  const reading = yield* Stream.fromAsyncIterable(
    events,
    (cause) => new AiError("failed", "The answer could not be read.", { cause }),
  ).pipe(
    Stream.tap((event) => followEvent(turn, event)),
    Stream.runLast,
    Effect.forkChild({ uninterruptible: true }),
  );
  // Goes on reading after an interruption: the session still tells how its calls ended.
  yield* Effect.interruptible(Fiber.await(reading)).pipe(
    Effect.onInterrupt(() => Effect.promise(() => session.stop())),
    Effect.exit,
  );
  return yield* endOfAnswer(Option.getOrUndefined(yield* Fiber.join(reading)));
});

const followEvent = Effect.fnUntraced(function* (turn: Turn, event: SessionEvent) {
  if (event.type === "done" || event.type === "error") {
    return;
  }
  publish(turn, toTurnEvent(event));
  if (event.type.startsWith("tool-")) {
    yield* saveAnswerParts(turn.answer);
  }
});

const endOfAnswer = Effect.fnUntraced(function* (last: SessionEvent | undefined) {
  if (last?.type === "done") {
    const end: TurnEnd = { type: "end", status: last.stopped ? "stopped" : "done", error: null };
    return end;
  }
  if (last?.type !== "error") {
    return yield* Effect.die(new Error("The session ended without a last event."));
  }
  const { code, message } = last.error;
  if (code === "containment" || code === "failed") {
    yield* report(last.error);
  }
  return failure(code, message);
});

function toTurnEvent(event: Exclude<SessionEvent, { type: "done" | "error" }>): TurnEvent {
  switch (event.type) {
    case "tool-call": {
      const { id, name, input } = event;
      const state = event.needsApproval ? "waiting" : "ready";
      return { type: "tool-call", call: { type: "tool-call", id, name, input, state } };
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

/**
 * Tells the model what became of its calls when the previous answer ended early. The vendor's copy
 * of the conversation can miss that. Has only names of our own tools, and no text from elsewhere.
 */
function describeUnfinishedCalls(previous: ChatMessage | undefined): string | undefined {
  const calls = previous?.parts.filter((part) => part.type === "tool-call") ?? [];
  if (!previous || previous.status === "done" || calls.length === 0) {
    return undefined;
  }
  const outcomes = calls.map(({ name, state }) => {
    if (state === "finished") {
      return `${name}: done`;
    }
    return state === "failed"
      ? `${name}: failed, or may still take effect. Check before you try again`
      : `${name}: did not run`;
  });
  return `[Note from Clanki: your previous answer ended early. Your tool calls in it: ${outcomes.join("; ")}.]`;
}

/** Sends the chat as it is now and then every change, until the answer ends. */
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

/** Passes on the user's answer. The gate of the session refuses it unless this call waits for it. */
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
  yield* Effect.promise(() => session.decide(callId, approved)).pipe(
    Effect.catchDefect((error) =>
      error instanceof AiError && error.code === "approval-refused"
        ? Effect.fail(new ApprovalRefused({ message: error.message, cause: error }))
        : Effect.die(error),
    ),
  );
});

export const stopChat = Effect.fnUntraced(function* (chatId: string, userId: string) {
  yield* findChatRow(chatId, userId);
  yield* stopTurn(chatId);
});

const stopTurn = (chatId: string) => Turns.use(({ fibers }) => FiberMap.remove(fibers, chatId));

export const deleteChat = Effect.fnUntraced(function* (chatId: string, userId: string) {
  const ai = yield* AiProviders;
  const chat = yield* findChatRow(chatId, userId);
  yield* reserve(
    chatId,
    Effect.gen(function* () {
      yield* stopTurn(chatId);
      const provider = yield* ai.get(chat.provider);
      // First the copy that the user cannot see, so that they can try again when this fails.
      yield* Effect.promise(() => provider.deleteSession(chatId));
      yield* deleteChatRow(chatId);
    }),
  );
});

/** For the end of the server. */
export const stopAllChats = Turns.use(({ fibers }) => FiberMap.clear(fibers));
