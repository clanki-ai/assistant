import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import {
  chatApi,
  chatEventsApi,
  chatImageApi,
  chatMessageApi,
  chatMessagesApi,
  chatQuestionApi,
  chatTasksApi,
  scheduledTaskApi,
  scheduledTasksApi,
  threadApi,
  toolCallApi,
} from "@clanki/contracts/api/endpoints";
import { buildRequest } from "@clanki/contracts/api/contract";
import { canAnswer, type QuestionReply } from "@clanki/contracts/chats/questions";
import { withoutSilence } from "@clanki/contracts/chats/silence";
import { START_TASK_TOOL, startTaskSchema } from "@clanki/contracts/chats/tasks";
import { getPageHost, READ_PAGE_TOOL, readPageSchema } from "@clanki/contracts/chats/read-page";
import { getOwnToolLabel } from "@clanki/contracts/chats/tool-labels";
import { applyTurnEvent, findRunningMessage } from "@clanki/contracts/chats/turn-events";
import type { ToolCallPart } from "@clanki/contracts/chats/tool-calls";
import {
  type Chat,
  type ChatMessage,
  type ChatPart,
  type ChatStreamEvent,
  chatStreamEventSchema,
  type Thread,
  type ToolCallDecision,
  type UserMessageInput,
} from "@clanki/contracts/chats/types";
import { AI_NOT_CONFIGURED } from "@clanki/contracts/errors";
import type { ModelChoice } from "@clanki/contracts/providers/model";

import { defineQuery, forget, optimistic, peek, preload, reload, show, update } from "../cache.ts";
import { type ClientError, Refused } from "../errors.ts";
import { allowTime, request, requestDataUrl, requestEvents } from "../request.ts";
import { toToolWords } from "../tool-labels.ts";

const isRunning = (chat: Chat) => findRunningMessage(chat) !== undefined;

const SETUP_ERRORS = new Set(["sign-in-required", "unavailable", AI_NOT_CONFIGURED]);

/** Whether the user can solve it in the settings of the AI. */
export const needsAiSettings = (error: ClientError | NonNullable<ChatMessage["error"]>) =>
  "code" in error && SETUP_ERRORS.has(error.code);

const getToolCalls = ({ parts }: ChatMessage) => parts.filter((part) => part.type === "tool-call");

/** What the assistant does right now. Null while it writes, waits for the user or is done. */
export function getCurrentStep(message: ChatMessage): string | null {
  if (message.status !== "running") {
    return null;
  }
  const calls = getToolCalls(message);
  const active = calls.findLast(({ state }) => state === "ready" || state === "running");
  if (active) {
    return formatToolLabel(active);
  }
  const isWaiting =
    calls.some(({ state }) => state === "waiting") ||
    message.parts.some((part) => part.type === "question" && part.state === "waiting");
  return isWaiting || message.parts.at(-1)?.type === "text" ? null : "Thinking…";
}

export const getStepsTaken = (message: ChatMessage): Array<{ id: string; label: string }> =>
  message.status === "running"
    ? []
    : getToolCalls(message).map((call) => ({
        id: call.id,
        label: [formatToolLabel(call), TOOL_STATE_LABELS[call.state]].filter(Boolean).join(" · "),
      }));

const TOOL_STATE_LABELS: Record<ToolCallPart["state"], string | null> = {
  waiting: "waiting for your approval",
  // The label says so itself.
  ready: null,
  running: null,
  finished: null,
  failed: "failed",
  denied: "declined",
  cancelled: "cancelled",
};

const parseSearch = Schema.decodeUnknownOption(Schema.Struct({ query: Schema.String }));
const parseReadPage = Schema.decodeUnknownOption(readPageSchema);
const parseStart = Schema.decodeUnknownOption(startTaskSchema);

/** With what the call is about, when its input tells. */
function getOwnLabel(name: string, input: unknown) {
  const label = getOwnToolLabel(name);
  const search = name === "web_search" ? Option.getOrNull(parseSearch(input)) : null;
  const page = name === READ_PAGE_TOOL ? Option.getOrNull(parseReadPage(input)) : null;
  const task = name === START_TASK_TOOL ? Option.getOrNull(parseStart(input)) : null;
  if (search) {
    return {
      doing: `${label.doing} for “${search.query}”`,
      done: `${label.done} for “${search.query}”`,
    };
  }
  if (page) {
    const host = getPageHost(page.address);
    return { doing: `${label.doing} on ${host}`, done: `${label.done} on ${host}` };
  }
  if (task) {
    const { doing, done } = task.startAt
      ? { doing: "Planning a task for later", done: "Planned a task for later" }
      : label;
    return { doing: `${doing}: ${task.title}`, done: `${done}: ${task.title}` };
  }
  return label;
}

export function formatToolLabel({
  name,
  origin,
  input,
  state,
}: Pick<ToolCallPart, "name" | "origin" | "input" | "state">): string {
  const end = state === "ready" || state === "running" ? "…" : "";
  if (origin) {
    return `${origin.server}: ${toToolWords(origin.tool)}${end}`;
  }
  const { doing, done } = getOwnLabel(name, input);
  return `${state === "finished" ? done : doing}${end}`;
}

/** The chat that the user is looking at, unless they opened a task. Its data is null before the first message. */
export const threadQuery = defineQuery(() => ({
  load: request(threadApi, "GET"),
  saved: { name: "thread", schema: threadApi.endpoints.GET.data },
}));

/** Of a chat from before the thread was started over, or a wrong link. */
export const isChatGone = (error: ClientError | null) =>
  error instanceof Refused && error.code === "chat_not_found";

type Wish = {
  text: string;
  /** Where the user can answer. Null for a background task, which asks in the thread. */
  messageId: number | null;
};

const isWaitingCall = (part: ChatPart) => part.type === "tool-call" && part.state === "waiting";

/** Whether it is a card on which the user can do something. A background task shows those in the thread. */
export const isRequest = (part: ChatPart) =>
  isWaitingCall(part) || (part.type === "question" && canAnswer(part));

export function findWish(chat: Chat): Wish | null {
  const running = findRunningMessage(chat);
  if (chat.parentId !== null) {
    if (running?.parts.some(isWaitingCall)) {
      return { text: "This task needs your approval, in the chat.", messageId: null };
    }
    return running?.parts.some((part) => part.type === "question" && part.state === "waiting")
      ? { text: "This task has a question for you, in the chat.", messageId: null }
      : null;
  }
  if (running?.parts.some(isWaitingCall)) {
    return {
      text: "Clanki needs your approval first. What you write waits until then.",
      messageId: running.id,
    };
  }
  const asking = chat.messages.findLast(({ parts }) =>
    parts.some((part) => part.type === "question" && canAnswer(part)),
  );
  return asking
    ? {
        text: "Clanki has a question for you.",
        messageId: asking.id,
      }
    : null;
}

export const getText = ({ parts }: ChatMessage) =>
  parts.flatMap((part) => (part.type === "text" ? part.text : [])).join("\n\n");

const withoutMessage = (chat: Chat, messageId: number): Chat => ({
  ...chat,
  messages: chat.messages.filter(({ id }) => id !== messageId),
});

const canStillChange = ({ status, parts }: ChatMessage) =>
  status === "running" ||
  status === "waiting" ||
  parts.some((part) => part.type === "question" && canAnswer(part));

/**
 * The last message of those that stay as they are, so that the server can leave them out. A late answer
 * still changes an open question.
 */
function getSettledId({ messages, hasOlder }: Chat): number | undefined {
  const next = messages.findIndex(canStillChange);
  const settled = (next === -1 ? messages : messages.slice(0, next)).at(-1);
  const [first] = messages;
  // Otherwise the server would send all of the older ones.
  return settled?.id ?? (hasOlder && first ? first.id - 1 : undefined);
}

/** A server from before `after` sends all messages, so those can be there twice. */
const addOlder = (chat: Chat, { messages, hasOlder = false }: Chat, after: number): Chat => ({
  ...chat,
  hasOlder,
  messages: [
    ...messages.filter(({ id }) => id <= after),
    ...chat.messages.filter(({ id }) => id > after),
  ],
});

const PAGE_SIZE = 50;

/** Keeps the older messages that the user has scrolled back to. */
function addToLoaded(loaded: Chat | undefined, page: Chat): Chat {
  const [first] = page.messages;
  if (!loaded || !page.hasOlder || !first) {
    return page;
  }
  const older = loaded.messages.filter(({ id }) => id < first.id);
  // Otherwise there can be messages in between that this app never got.
  const isConnected = loaded.messages.some(({ id }) => id >= first.id);
  return isConnected && older.length > 0
    ? { ...page, messages: [...older, ...page.messages], hasOlder: loaded.hasOlder ?? false }
    : page;
}

const keepLatest = (chat: Chat): Chat =>
  chat.messages.length > PAGE_SIZE
    ? { ...chat, messages: chat.messages.slice(-PAGE_SIZE), hasOlder: true }
    : chat;

function applyStreamEvent(chat: Chat, event: ChatStreamEvent): Chat {
  if (event.type === "chat") {
    return event.after === undefined ? event.chat : addOlder(event.chat, chat, event.after);
  }
  if (event.type === "message-added") {
    const others = withoutMessage(chat, event.message.id);
    return { ...others, messages: [...others.messages, event.message] };
  }
  if (event.type === "message-removed") {
    return withoutMessage(chat, event.id);
  }
  return {
    ...chat,
    messages: chat.messages.map((message) =>
      message.status === "running" ? applyTurnEvent(message, event) : message,
    ),
  };
}

export const chatQuery = defineQuery((chatId: string) => ({
  load: (loaded: Chat | undefined) =>
    request(chatApi, "GET", {
      params: { chatId },
      query: {
        last: String(PAGE_SIZE),
        // It can have changed on another device, and then the server does not know to include it.
        from: loaded?.messages.find(canStillChange)?.id.toString(),
      },
    }).pipe(Effect.map((page) => addToLoaded(loaded, page))),
  staleAfter: 0,
  live: {
    isNeeded: isRunning,
    follow: (change, getChat) =>
      Effect.suspend(() => {
        const chat = getChat();
        const { path } = buildRequest(chatEventsApi, "GET", {
          params: { chatId },
          query: { after: chat && getSettledId(chat)?.toString() },
        });
        return requestEvents(path, chatStreamEventSchema, (event) =>
          change((current) => applyStreamEvent(current, event)),
        );
      }),
  },
  saved: { name: "chat", schema: chatApi.endpoints.GET.data, shorten: keepLatest },
}));

/** Goes on until there is something to see, because the assistant can have stayed silent for a while. */
export const loadOlderMessages = Effect.fnUntraced(function* (chatId: string) {
  const [first] = (yield* preload(chatQuery(chatId))).messages;
  if (!first) {
    return;
  }
  const older: ChatMessage[] = [];
  let hasOlder = true;
  while (hasOlder && withoutSilence(older).length === 0) {
    const before = String((older[0] ?? first).id);
    const page = yield* request(chatMessagesApi, "GET", {
      params: { chatId },
      query: { before, last: String(PAGE_SIZE) },
    });
    older.unshift(...page.messages);
    ({ hasOlder } = page);
  }
  yield* update(chatQuery(chatId), (chat) =>
    // A load can have begun again at the latest messages meanwhile.
    chat.messages[0]?.id === first.id
      ? { ...chat, messages: [...older, ...chat.messages], hasOlder }
      : chat,
  );
});

export const reloadChat = (chatId: string) => reload(chatQuery(chatId));

/** Not in the chat itself, which does not load again while it follows its own answer. */
export const chatTasksQuery = defineQuery((chatId: string) => ({
  load: request(chatTasksApi, "GET", { params: { chatId } }),
}));

/** Those that start later, of any thread: they stay when the user starts a new one. */
export const scheduledTasksQuery = defineQuery(() => ({
  load: request(scheduledTasksApi, "GET"),
}));

export const cancelScheduledTask = Effect.fnUntraced(function* (taskId: string) {
  yield* request(scheduledTaskApi, "DELETE", { params: { taskId } });
  yield* update(scheduledTasksQuery(), (tasks) => tasks.filter(({ id }) => id !== taskId));
});

/** Only for the phone app. A browser loads images itself. */
export const chatImageQuery = defineQuery((chatId: string, imageId: string) => ({
  load: requestDataUrl(chatImageApi, { chatId, imageId }).pipe(allowTime("1 minute")),
  staleAfter: Duration.infinity,
}));

export type SentMessage = {
  message: UserMessageInput;
  /** From `getLastId()`. */
  after: number;
};

/** Of the chat before a message is sent. Infinite when it was not loaded, or an older one would count as sent. */
export const getLastId = (chatId: string | undefined, chat: Chat | undefined) =>
  chatId === undefined ? 0 : (chat?.messages.at(-1)?.id ?? Infinity);

/** The server can have a message although its answer got lost. */
export function hasArrived(chat: Chat, { message, after }: SentMessage): boolean {
  return chat.messages.some(
    ({ id, role, parts }) =>
      id > after &&
      role === "user" &&
      parts.map((part) => (part.type === "text" ? part.text : "")).join("") === message.text &&
      parts.filter(({ type }) => type === "image").length === message.images.length,
  );
}

/** What the server is about to say, so that the user does not wait for a slow connection to see it. */
const withSent =
  (sent: SentMessage) =>
  (chat: Chat): Chat => {
    if (hasArrived(chat, sent)) {
      return chat;
    }
    const id = (chat.messages.at(-1)?.id ?? 0) + 1;
    const createdAt = new Date();
    const mine: ChatMessage = {
      id,
      role: "user",
      status: "done",
      error: null,
      parts: [{ type: "text", text: sent.message.text }],
      createdAt,
    };
    const answer: ChatMessage = {
      id: id + 1,
      role: "assistant",
      status: "running",
      error: null,
      parts: [],
      createdAt,
    };
    return { ...chat, messages: [...chat.messages, mine, ...(isRunning(chat) ? [] : [answer])] };
  };

/** Loads the chat to see it. */
const isInChat = Effect.fnUntraced(function* (chatId: string | undefined, sent: SentMessage) {
  // The first message can have made the thread.
  const id = chatId ?? (yield* reload(threadQuery()))?.id;
  return id !== undefined && hasArrived(yield* reload(chatQuery(id)), sent);
});

/** Holds a message until the choice before it is saved, or the model from before would answer it. */
const choosing = Semaphore.makeUnsafe(1);

export const sendMessage = Effect.fnUntraced(function* ({
  chatId,
  message,
  modelChoice,
}: {
  /** Undefined for the first message, which makes the thread. */
  chatId: string | undefined;
  message: UserMessageInput;
  /** Only for the first message, instead of the one in the settings. */
  modelChoice?: ModelChoice | undefined;
}) {
  yield* choosing.withPermit(Effect.void);
  const before = chatId === undefined ? undefined : yield* peek(chatQuery(chatId));
  const sent = { message, after: getLastId(chatId, before) };
  const settledId = before && getSettledId(before);
  const send =
    chatId === undefined
      ? request(threadApi, "POST", { body: { ...message, ...(modelChoice && { modelChoice }) } })
      : request(chatMessagesApi, "POST", {
          params: { chatId },
          query: { after: settledId?.toString() },
          body: message,
        });
  const sending = Effect.gen(function* () {
    // Photos take a while on a mobile network.
    const answer = yield* message.images.length > 0 ? allowTime("2 minutes")(send) : send;
    const chat = before && settledId !== undefined ? addOlder(answer, before, settledId) : answer;
    yield* show(chatQuery(chat.id), chat);
    if (chatId === undefined) {
      const thread: Thread = { id: chat.id, activity: "running" };
      yield* show(threadQuery(), thread);
    }
  });
  const sendOnce = sending.pipe(
    Effect.catch((error) =>
      // Leaving the screen interrupts a load, which must not hide the error.
      Effect.flatMap(Effect.exit(isInChat(chatId, sent)), (exit) =>
        Exit.isSuccess(exit) && exit.value ? Effect.void : Effect.fail(error),
      ),
    ),
  );
  // Only the server can show an image, and only a chat that is there can tell whether it has arrived.
  yield* chatId === undefined || before === undefined || message.images.length > 0
    ? sendOnce
    : optimistic(chatQuery(chatId), withSent(sent), sendOnce);
});

export const takeMessageBack = Effect.fnUntraced(function* ({
  chatId,
  messageId,
}: {
  chatId: string;
  messageId: number;
}) {
  yield* request(chatMessageApi, "DELETE", { params: { chatId, messageId: String(messageId) } });
  yield* update(chatQuery(chatId), (chat) => withoutMessage(chat, messageId));
});

/** From the next message of the user on. */
export const changeChatModel = ({
  chatId,
  choice,
}: {
  chatId: string;
  choice: { provider: string; model: string };
}) =>
  optimistic(
    chatQuery(chatId),
    (chat) => ({ ...chat, ...choice }),
    choosing.withPermit(request(chatApi, "PATCH", { params: { chatId }, body: choice })),
  );

export const startNewThread = Effect.gen(function* () {
  const thread = yield* preload(threadQuery());
  // It waits until all answers have stopped.
  yield* request(threadApi, "DELETE").pipe(allowTime("30 seconds"));
  yield* show(threadQuery(), null);
  if (thread) {
    yield* forget(chatQuery(thread.id));
  }
});

export const decideToolCall = ({
  decision,
  ...params
}: {
  chatId: string;
  callId: string;
  decision: ToolCallDecision;
}) => request(toolCallApi, "POST", { params, body: { decision } });

export const answerQuestion = ({
  reply,
  ...params
}: {
  chatId: string;
  questionId: string;
  reply: QuestionReply;
}) => request(chatQuestionApi, "POST", { params, body: reply });
