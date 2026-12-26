import { AiError, type AgentSession, type SessionEvent } from "@clanki/providers";

import {
  getModelOption,
  getProvider,
  requireChosenProvider,
  requireProviderName,
} from "#/lib/ai/index.ts";
import { AGENT_MAX_STEPS, SYSTEM_PROMPT } from "#/lib/ai/tools/index.ts";
import { createAgentTools } from "#/lib/ai/tools/server.ts";
import { AppError } from "@clanki/contracts/errors";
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
  ended: Promise<void>;
};

/**
 * The answers that are being written. They go on without a browser. A chat has at most one, and so
 * at most one open session. On `globalThis` for the reloads of the development server.
 */
const holder = globalThis as typeof globalThis & {
  clankiTurns?: Map<string, Turn>;
  /** Chats that are about to get a turn, or to disappear. */
  clankiBusyChats?: Set<string>;
};
holder.clankiTurns ??= new Map();
holder.clankiBusyChats ??= new Set();
const turns = holder.clankiTurns;
const busyChats = holder.clankiBusyChats;

/** Each one is a program of the vendor that runs on this machine. */
const MAX_TURNS = 5;
let startingTurns = 0;

/** Runs `start` when there is room for one more answer. */
async function takePlace(start: () => Promise<void>): Promise<void> {
  if (turns.size + startingTurns >= MAX_TURNS) {
    throw new AppError(
      `The assistant is already busy in ${MAX_TURNS} chats. Stop one, answer its question or wait for it to finish.`,
      "too_many_answers",
      429,
    );
  }
  startingTurns += 1;
  try {
    await start();
  } finally {
    startingTurns -= 1;
  }
}

/** Runs `work` while nobody else can start a turn in this chat. */
async function reserve<T>(chatId: string, work: () => Promise<T>): Promise<T> {
  if (busyChats.has(chatId)) {
    throw busyError();
  }
  busyChats.add(chatId);
  try {
    return await work();
  } finally {
    busyChats.delete(chatId);
  }
}

function busyError() {
  return new AppError("The assistant is still working on the previous message", "chat_busy", 409);
}

export async function listChats(userId: string): Promise<ChatSummary[]> {
  const rows = await listChatRows(userId);
  return rows.map(({ id, title }) => {
    const turn = turns.get(id);
    const isWaiting = turn?.answer.parts.some(
      (part) => part.type === "tool-call" && part.state === "waiting",
    );
    return { id, title, activity: isWaiting ? "waiting" : turn ? "running" : "idle" };
  });
}

/** The chat as it is now, with the turn that is running at this very moment. */
async function loadLiveChat(chatId: string, userId: string): Promise<{ chat: Chat; turn?: Turn }> {
  const row = await findChatRow(chatId, userId);
  for (;;) {
    const turn = turns.get(chatId);
    const chat = await loadChat(row);
    // The turn can start or end while the database answers.
    if (turn === turns.get(chatId)) {
      return turn
        ? {
            turn,
            chat: {
              ...chat,
              messages: chat.messages.map((message) =>
                message.id === turn.answer.id ? turn.answer : message,
              ),
            },
          }
        : { chat: busyChats.has(chatId) ? chat : endWithoutTurn(chat) };
    }
  }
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

export async function getChat(chatId: string, userId: string): Promise<Chat> {
  return (await loadLiveChat(chatId, userId)).chat;
}

const MAX_TITLE_LENGTH = 100;

export async function createChat(userId: string, message: UserMessageInput): Promise<Chat> {
  const chat = {
    id: crypto.randomUUID(),
    userId,
    provider: await requireChosenProvider(),
    title: message.text.replaceAll(/\s+/g, " ").slice(0, MAX_TITLE_LENGTH) || "Image",
    isSaved: false,
  };
  await reserve(chat.id, () =>
    takePlace(() => startTurn({ chat, values: chat, message, previous: undefined })),
  );
  return getChat(chat.id, userId);
}

export async function sendMessage(
  chatId: string,
  userId: string,
  message: UserMessageInput,
): Promise<Chat> {
  await findChatRow(chatId, userId);
  await reserve(chatId, async () => {
    // Read again: another turn can have ended since.
    const chat = await findChatRow(chatId, userId);
    if (turns.has(chatId)) {
      throw busyError();
    }
    await takePlace(async () => {
      await endInterruptedAnswers(chatId);
      const previous = (await loadChat(chat)).messages.at(-1);
      await startTurn({ chat, values: { id: chatId }, message, previous });
    });
  });
  return getChat(chatId, userId);
}

async function startTurn({
  chat,
  values,
  message,
  previous,
}: {
  chat: { id: string; userId: string; provider: string; isSaved: boolean };
  values: Parameters<typeof saveUserMessage>[0];
  message: UserMessageInput;
  previous: ChatMessage | undefined;
}): Promise<void> {
  const providerName = requireProviderName(chat.provider);
  const session = getProvider(providerName).openSession({
    id: chat.id,
    mustExist: chat.isSaved,
    systemPrompt: SYSTEM_PROMPT,
    tools: createAgentTools(chat.userId),
    toolCalls: chatToolCallStore,
    maxSteps: AGENT_MAX_STEPS,
    ...(await getModelOption(providerName, "chat")),
  });
  const id = await saveUserMessage(values, message);

  const turn: Turn = {
    session,
    answer: { id, role: "assistant", status: "running", error: null, parts: [] },
    listeners: new Set(),
    ended: Promise.resolve(),
  };
  turns.set(chat.id, turn);
  turn.ended = runTurn(chat.id, turn, {
    text: [describeUnfinishedCalls(previous), message.text || "See the attached image."]
      .filter(Boolean)
      .join("\n\n"),
    images: message.images,
  });
}

/** Never rejects: whatever goes wrong ends up in the answer. */
async function runTurn(
  chatId: string,
  turn: Turn,
  message: Parameters<AgentSession["send"]>[0],
): Promise<void> {
  let end: TurnEvent & { type: "end" };
  try {
    end = await followSession(turn, message);
  } catch (error) {
    captureUnexpectedError(error, { source: "chat" });
    end = failure("failed", "Something went wrong during this answer.");
  }

  const answer = applyTurnEvent(turn.answer, end);
  try {
    await saveAnswer(chatId, answer, { isSaved: turn.session.isSaved });
  } catch (error) {
    captureUnexpectedError(error, { source: "chat" });
  }
  turns.delete(chatId);
  publish(turn, end);
}

function failure(code: string, message: string) {
  return { type: "end", status: "failed", error: { code, message } } as const;
}

async function followSession(turn: Turn, message: Parameters<AgentSession["send"]>[0]) {
  for await (const event of turn.session.send(message)) {
    if (event.type === "done") {
      return { type: "end", status: event.stopped ? "stopped" : "done", error: null } as const;
    }
    if (event.type === "error") {
      if (event.error.code === "containment" || event.error.code === "failed") {
        captureUnexpectedError(event.error, { source: "chat" });
      }
      return failure(event.error.code, event.error.message);
    }
    publish(turn, toTurnEvent(event));
    if (event.type.startsWith("tool-")) {
      await saveAnswerParts(turn.answer);
    }
  }
  throw new Error("The session ended without a last event.");
}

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

/** Sends the chat as it is now and then every change, until the answer ends or `signal` aborts. */
export async function followChat(
  chatId: string,
  userId: string,
  signal: AbortSignal,
  send: (event: ChatStreamEvent) => void,
): Promise<void> {
  const { chat, turn } = await loadLiveChat(chatId, userId);
  send({ type: "chat", chat });
  if (!turn || signal.aborted) {
    return;
  }
  const ended: PromiseWithResolvers<void> = Promise.withResolvers();
  const listener = (event: TurnEvent) => {
    send(event);
    if (event.type === "end") {
      ended.resolve();
    }
  };
  turn.listeners.add(listener);
  signal.addEventListener("abort", () => ended.resolve(), { once: true });
  await ended.promise;
  turn.listeners.delete(listener);
}

/** Passes on the user's answer. The gate of the session refuses it unless this call waits for it. */
export async function decideToolCall(
  chatId: string,
  userId: string,
  callId: string,
  approved: boolean,
): Promise<void> {
  await findChatRow(chatId, userId);
  const turn = turns.get(chatId);
  try {
    if (!turn) {
      throw new AiError("approval-refused", "This call is not waiting for approval.");
    }
    await turn.session.decide(callId, approved);
  } catch (error) {
    if (error instanceof AiError && error.code === "approval-refused") {
      throw new AppError(error.message, "approval_refused", 409, { cause: error });
    }
    throw error;
  }
}

export async function stopChat(chatId: string, userId: string): Promise<void> {
  await findChatRow(chatId, userId);
  await stopTurn(turns.get(chatId));
}

async function stopTurn(turn: Turn | undefined): Promise<void> {
  await turn?.session.stop();
  await turn?.ended;
}

export async function deleteChat(chatId: string, userId: string): Promise<void> {
  const chat = await findChatRow(chatId, userId);
  await reserve(chatId, async () => {
    await stopTurn(turns.get(chatId));
    // First the copy that the user cannot see, so that they can try again when this fails.
    await getProvider(requireProviderName(chat.provider)).deleteSession(chatId);
    await deleteChatRow(chatId);
  });
}

/** For the end of the server. */
export async function stopAllChats(): Promise<void> {
  await Promise.all([...turns.values()].map((turn) => stopTurn(turn)));
}
