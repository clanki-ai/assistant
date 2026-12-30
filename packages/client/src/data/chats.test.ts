import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";
import { afterEach, vi } from "vite-plus/test";

import { STAY_SILENT_TOOL } from "@clanki/contracts/chats/silence";
import type { ToolCallPart } from "@clanki/contracts/chats/tool-calls";
import type { Chat, ChatMessage } from "@clanki/contracts/chats/types";
import { topics } from "@clanki/contracts/topics";

import { Unreachable } from "../errors.ts";
import { SavedAnswers, type SavedAnswersStore } from "../saved.ts";
import { Session } from "../session.ts";
import {
  data,
  eventStream,
  fakeServer,
  lateAnswer,
  open,
  refusal,
  services,
  settle,
} from "../testing/server.ts";
import {
  changeChatModel,
  chatQuery,
  formatToolLabel,
  getCurrentStep,
  getStepsTaken,
  loadOlderMessages,
  reloadChat,
  sendMessage,
  startNewThread,
  takeMessageBack,
  threadQuery,
} from "./chats.ts";

const EVENTS = "GET /api/chats/1/events";
const makeChat = (status: "running" | "done", text = ""): Chat => ({
  id: "1",
  title: "Films",
  provider: "claude",
  model: null,
  messages: [{ id: 1, role: "assistant", status, error: null, parts: [{ type: "text", text }] }],
  parentId: null,
});
const makeWaiting = (id: number): ChatMessage => ({
  id,
  role: "user",
  status: "waiting",
  error: null,
  parts: [],
});
const after = (duration: "1 second" | "3 seconds" | "45 seconds") =>
  Effect.andThen(TestClock.adjust(duration), settle);

afterEach(() => {
  vi.unstubAllGlobals();
});

it.effect("follows an answer, also when the connection breaks, until it is done", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    const stream = eventStream();
    server.answer("GET /api/chats/1?last=50", data(makeChat("running")));
    server.answer(EVENTS, stream.answer);
    const chat = yield* open(chatQuery("1"));

    const event = JSON.stringify({ type: "text", delta: "Amélie" });
    for (const byte of new TextEncoder().encode(`data: ${event}\n\n`)) {
      stream.sendText(String.fromCodePoint(byte));
    }
    yield* settle;
    expect(chat.read().data?.messages[0]?.parts).toHaveLength(1);

    server.answer(EVENTS, null);
    stream.end();
    yield* settle;
    expect(chat.read()).toMatchObject({ error: null });
    yield* after("1 second");
    expect(chat.read()).toMatchObject({ error: { _tag: "Unreachable" } });

    const next = eventStream();
    server.answer(EVENTS, next.answer);
    yield* after("3 seconds");
    next.send({ type: "chat", chat: makeChat("running", "Hello") });
    next.send({ type: "text", delta: " there" });
    next.send({ type: "end", status: "done", error: null });
    next.end();
    yield* settle;
    expect(chat.read()).toStrictEqual({
      data: makeChat("done", "Hello there"),
      error: null,
      isLoading: false,
    });
    const countEvents = () => server.requests.filter((name) => name === EVENTS).length;
    const count = countEvents();
    yield* after("45 seconds");
    expect(countEvents()).toBe(count);
  }).pipe(Effect.provide(services)),
);

it.effect("closes the stream when the screen goes away, and when it went silent", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    const streams = [eventStream(), eventStream()] as const;
    server.answer("GET /api/chats/1?last=50", data(makeChat("running")));
    server.answer(EVENTS, streams[0].answer);
    const chat = yield* open(chatQuery("1"));
    yield* after("45 seconds");
    expect(streams[0].state.isAborted).toBe(true);

    server.answer(EVENTS, streams[1].answer);
    yield* after("1 second");
    expect(streams[1].state.isAborted).toBe(false);
    chat.close();
    yield* settle;
    expect(streams[1].state.isAborted).toBe(true);
  }).pipe(Effect.provide(services)),
);

it.effect("stops following when the session has ended", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    const stream = eventStream();
    server.answer("GET /api/chats/1?last=50", data(makeChat("running")));
    server.answer(EVENTS, stream.answer);
    yield* open(chatQuery("1"));
    server.answer(EVENTS, refusal("unauthorized", 401));
    stream.end();
    yield* settle;
    yield* after("1 second");
    const session = yield* Session;
    expect(session.hasEnded()).toBe(true);
    const count = server.requests.length;
    yield* after("45 seconds");
    expect(server.requests).toHaveLength(count);
  }).pipe(Effect.provide(services)),
);

it.effect("loads the chat once more when the server refuses its events", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    const stream = eventStream();
    server.answer("GET /api/chats/1?last=50", data(makeChat("running")));
    server.answer(EVENTS, stream.answer);
    const chat = yield* open(chatQuery("1"));
    server.answer("GET /api/chats/1?last=50&from=1", data(makeChat("done", "Hello")));
    server.answer(EVENTS, refusal("broken", 500));
    stream.end();
    yield* settle;
    yield* after("1 second");
    expect(chat.read()).toMatchObject({ data: makeChat("done", "Hello"), error: null });
  }).pipe(Effect.provide(services)),
);

it.effect("says that it cannot read an event", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    const stream = eventStream();
    server.answer("GET /api/chats/1?last=50", data(makeChat("running")));
    server.answer(EVENTS, stream.answer);
    const chat = yield* open(chatQuery("1"));
    stream.send({ type: "new-in-a-later-version" });
    yield* settle;
    expect(chat.read()).toMatchObject({ error: { _tag: "Unreadable" } });
  }).pipe(Effect.provide(services)),
);

it.effect("shows the first message without loading the thread that it makes", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer("GET /api/thread", data(null));
    server.answer("POST /api/thread", data(makeChat("running", "Hi")));
    server.answer(EVENTS, eventStream().answer);
    const thread = yield* open(threadQuery());
    expect(thread.read().data).toBeNull();
    yield* sendMessage({ chatId: undefined, message: { text: "Hi", images: [] } });
    const chat = yield* open(chatQuery("1"));
    expect(chat.read().data).toStrictEqual(makeChat("running", "Hi"));
    expect(thread.read().data).toStrictEqual({ id: "1", activity: "running" });
    expect(server.requests).not.toContain("GET /api/chats/1?last=50");
  }).pipe(Effect.provide(services)),
);

it.effect("shows the messages that wait while it follows an answer, from here or elsewhere", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    const stream = eventStream();
    server.answer("GET /api/chats/1?last=50", data(makeChat("running")));
    server.answer(EVENTS, stream.answer);
    server.answer("DELETE /api/chats/1/messages/2", data({ removed: true }));
    const chat = yield* open(chatQuery("1"));
    const readIds = () => chat.read().data?.messages.map(({ id }) => id);

    stream.send({ type: "message-added", message: makeWaiting(2) });
    stream.send({ type: "message-added", message: makeWaiting(2) });
    stream.send({ type: "message-added", message: makeWaiting(3) });
    yield* settle;
    expect(readIds()).toStrictEqual([1, 2, 3]);
    stream.send({ type: "message-removed", id: 3 });
    yield* settle;
    expect(readIds()).toStrictEqual([1, 2]);

    yield* takeMessageBack({ chatId: "1", messageId: 2 });
    expect(readIds()).toStrictEqual([1]);
  }).pipe(Effect.provide(services)),
);

describe("a change elsewhere", () => {
  const CHAT = "GET /api/chats/1?last=50";
  const follow = () => {
    const server = fakeServer();
    const changes = eventStream();
    const events = eventStream();
    server.answer("GET /api/changes", changes.answer);
    server.answer(EVENTS, events.answer);
    const connect = Effect.gen(function* () {
      changes.send({ type: "following" });
      yield* settle;
      yield* after("1 second");
      yield* after("1 second");
    });
    const change = Effect.suspend(() => {
      changes.send({ type: "changed", topics: [topics.chat("1")] });
      return settle;
    });
    const end = Effect.suspend(() => {
      events.send({ type: "end", status: "done", error: null });
      events.end();
      return settle;
    });
    const count = () => server.requests.filter((name) => name === CHAT).length;
    return { server, events, connect, change, end, count };
  };

  it.effect("turns an idle chat into one that follows its answer, and back", () =>
    Effect.gen(function* () {
      const { server, events, connect, change, end } = follow();
      server.answer(CHAT, data(makeChat("done", "Hello")));
      const chat = yield* open(chatQuery("1"));
      yield* connect;
      expect(server.requests).not.toContain(EVENTS);

      server.answer(CHAT, data(makeChat("running")));
      yield* change;
      events.send({ type: "text", delta: "Amélie" });
      yield* settle;
      expect(chat.read().data).toStrictEqual(makeChat("running", "Amélie"));

      server.answer(CHAT, data(makeChat("done", "Amélie")));
      yield* end;
      yield* after("1 second");
      server.answer(CHAT, data(makeChat("done", "Changed later")));
      yield* change;
      expect(chat.read().data).toStrictEqual(makeChat("done", "Changed later"));
    }).pipe(Effect.provide(services)),
  );

  it.effect("leaves a chat alone that follows its answer, until that has ended", () =>
    Effect.gen(function* () {
      const { server, events, connect, change, end, count } = follow();
      server.answer(CHAT, data(makeChat("running")));
      const chat = yield* open(chatQuery("1"));
      yield* connect;
      yield* change;
      yield* after("1 second");
      expect(count()).toBe(1);
      expect(events.state.isAborted).toBe(false);

      const changed = { ...makeChat("done"), model: "small" };
      server.answer(CHAT, data(changed));
      yield* end;
      expect(chat.read().data).toStrictEqual(changed);
    }).pipe(Effect.provide(services)),
  );

  it.effect("reaches a new chat too, which was never loaded", () =>
    Effect.gen(function* () {
      const { server, connect, change, end } = follow();
      server.answer("POST /api/thread", data(makeChat("running")));
      yield* sendMessage({ chatId: undefined, message: { text: "Hi", images: [] } });
      const chat = yield* open(chatQuery("1"));
      server.answer(CHAT, data(makeChat("done")));
      yield* end;
      yield* connect;

      server.answer(CHAT, data(makeChat("done", "Changed later")));
      yield* change;
      expect(chat.read().data).toStrictEqual(makeChat("done", "Changed later"));
    }).pipe(Effect.provide(services)),
  );
});

it.effect("has no thread after starting over, and does not ask for the old one again", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer("GET /api/thread", data({ id: "1", activity: "idle" }));
    server.answer("GET /api/chats/1?last=50", data(makeChat("done")));
    server.answer("DELETE /api/thread", data({ ended: true }));
    const thread = yield* open(threadQuery());
    const chat = yield* open(chatQuery("1"));
    yield* startNewThread;
    yield* settle;
    expect(thread.read().data).toBeNull();
    expect(chat.read().error).toBeNull();
    expect(server.requests.filter((name) => name === "GET /api/chats/1?last=50")).toHaveLength(1);
  }).pipe(Effect.provide(services)),
);

const toCall = (id: string, state: ToolCallPart["state"], name = "query_rows"): ToolCallPart => ({
  type: "tool-call",
  id,
  name,
  input: {},
  state,
});
const makeAnswer = (
  status: ChatMessage["status"],
  ...parts: ChatMessage["parts"]
): ChatMessage => ({ id: 1, role: "assistant", status, error: null, parts });
const TEXT = { type: "text", text: "Hi." } as const;

it("names the latest step that runs, and nothing while it writes or waits for the user", () => {
  const stepOf = (...parts: ChatMessage["parts"]) =>
    getCurrentStep(makeAnswer("running", ...parts));
  expect(stepOf()).toBe("Thinking…");
  expect(stepOf(toCall("1", "finished"))).toBe("Thinking…");
  expect(stepOf(TEXT, toCall("1", "running"), toCall("2", "running", "list_apps"))).toBe(
    "Looking at your apps…",
  );
  expect(stepOf(toCall("1", "finished"), TEXT)).toBeNull();
  expect(stepOf(toCall("1", "waiting"))).toBeNull();
  expect(
    stepOf({ type: "question", id: "1", questions: [], state: "waiting", reply: null }),
  ).toBeNull();
  expect(getCurrentStep(makeAnswer("stopped"))).toBeNull();
});

it("lists what it did only once the answer has ended, and never what it was thinking", () => {
  const parts = [
    { type: "reasoning", text: "Hmm." } as const,
    toCall("1", "finished"),
    toCall("2", "denied", "create_entity"),
    TEXT,
  ];
  expect(getStepsTaken(makeAnswer("running", ...parts))).toStrictEqual([]);
  expect(getStepsTaken(makeAnswer("done", ...parts)).map(({ label }) => label)).toStrictEqual([
    "Looked something up",
    "Creating a table · declined",
  ]);
});

const labelOwn = (name: string, state: ToolCallPart["state"], input: unknown = {}) =>
  formatToolLabel({ name, state, input });

it("says in plain words what a tool does, and never shows the name of one", () => {
  expect(labelOwn("query_rows", "running")).toBe("Looking something up…");
  expect(labelOwn("query_rows", "finished")).toBe("Looked something up");
  expect(labelOwn("create_entity", "denied")).toBe("Creating a table");
  expect(labelOwn("web_search", "finished", { query: "rain" })).toBe("Searched the web for “rain”");
  expect(labelOwn("read_page", "running", { address: "https://post.example/a?b=1" })).toBe(
    "Reading a web page on post.example…",
  );
  const task = { title: "Quotes", brief: "Compare them." };
  expect(labelOwn("start_background_task", "finished", task)).toBe(
    "Started a background task: Quotes",
  );
  const startAt = { time: "2026-01-31T09:00", timeZone: "Europe/Amsterdam" };
  expect(labelOwn("start_background_task", "finished", { ...task, startAt })).toBe(
    "Planned a task for later: Quotes",
  );
  expect(labelOwn("tool_of_a_later_version", "finished")).toBe("Worked on your question");
  expect(labelOwn("constructor", "failed")).toBe("Working on your question");
});

const labelConnected = (tool: string, state: ToolCallPart["state"]) =>
  formatToolLabel({
    name: "notes__tool",
    origin: { server: "Notes", host: "a.example", tool },
    input: {},
    state,
  });

it("keeps the name of a connected server, with its tool in words", () => {
  expect(labelConnected("list_entities", "finished")).toBe("Notes: List entities");
  expect(labelConnected("search-pages", "running")).toBe("Notes: Search pages…");
  expect(labelConnected("getIssue", "finished")).toBe("Notes: Get Issue");
});

it.effect("sends a message only once the model that the user chose before it is saved", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    const saved = lateAnswer();
    const choice = { provider: "grok", model: "big" };
    server.answer("GET /api/chats/1?last=50", data(makeChat("done")));
    server.answer("PATCH /api/chats/1", saved.answer);
    server.answer("POST /api/chats/1/messages?after=1", data({ ...makeChat("done"), ...choice }));
    const chat = yield* open(chatQuery("1"));

    const choosing = yield* Effect.forkChild(changeChatModel({ chatId: "1", choice }));
    yield* settle;
    expect(chat.read().data).toMatchObject(choice);
    const message = { text: "Hi", images: [] };
    const sending = yield* Effect.forkChild(sendMessage({ chatId: "1", message }));
    yield* settle;
    expect(server.requests).not.toContain("POST /api/chats/1/messages?after=1");
    saved.resolve(Response.json({ data: choice }));
    yield* Fiber.join(choosing);
    yield* Fiber.join(sending);

    expect(server.requests).toContain("POST /api/chats/1/messages?after=1");
  }).pipe(Effect.provide(services)),
);

const toLines = (chat: Chat | undefined) =>
  chat?.messages.map(({ role, status, parts }) => [
    role,
    status,
    parts.map((part) => (part.type === "text" ? part.text : part.type)).join(" "),
  ]);

describe("a message that is on its way", () => {
  const message = { text: "Hi", images: [] };

  it.effect("shows at once, with an answer that begins, and goes away when it fails", () =>
    Effect.gen(function* () {
      const server = fakeServer();
      server.answer("GET /api/chats/1?last=50", data(makeChat("done", "Hello")));
      const chat = yield* open(chatQuery("1"));
      const late = lateAnswer();
      server.answer("POST /api/chats/1/messages?after=1", late.answer);
      const sending = yield* Effect.forkChild(Effect.flip(sendMessage({ chatId: "1", message })));
      yield* settle;
      expect(toLines(chat.read().data)).toStrictEqual([
        ["assistant", "done", "Hello"],
        ["user", "done", "Hi"],
        ["assistant", "running", ""],
      ]);

      late.resolve(refusal("failed", 400)());
      yield* Fiber.join(sending);
      expect(toLines(chat.read().data)).toStrictEqual([["assistant", "done", "Hello"]]);
    }).pipe(Effect.provide(services)),
  );

  it.effect("shows once when the chat has it before the reply", () =>
    Effect.gen(function* () {
      const server = fakeServer();
      const stream = eventStream();
      server.answer("GET /api/chats/1?last=50", data(makeChat("running", "Hello")));
      server.answer(EVENTS, stream.answer);
      const chat = yield* open(chatQuery("1"));
      server.answer("POST /api/chats/1/messages", lateAnswer().answer);
      yield* Effect.forkChild(sendMessage({ chatId: "1", message }));
      yield* settle;
      const parts = [{ type: "text" as const, text: "Hi" }];
      stream.send({ type: "message-added", message: { ...makeWaiting(2), parts } });
      yield* settle;
      expect(toLines(chat.read().data)).toStrictEqual([
        ["assistant", "running", "Hello"],
        ["user", "waiting", "Hi"],
      ]);
    }).pipe(Effect.provide(services)),
  );
});

const toText = (value: string) => [{ type: "text" as const, text: value }];

describe("a long chat", () => {
  const old = makeChat("done", "Hello");
  const mine: ChatMessage = { ...makeWaiting(2), status: "done", parts: toText("Hi") };
  const answer: ChatMessage = {
    id: 3,
    role: "assistant",
    status: "running",
    error: null,
    parts: [],
  };
  const message = { text: "Hi", images: [] };

  it.effect("keeps its older messages when the server sends only the new ones", () =>
    Effect.gen(function* () {
      const server = fakeServer();
      const stream = eventStream();
      server.answer("GET /api/chats/1?last=50", data(old));
      server.answer(
        "POST /api/chats/1/messages?after=1",
        data({ ...old, messages: [mine, answer] }),
      );
      server.answer(`${EVENTS}?after=2`, stream.answer);
      const chat = yield* open(chatQuery("1"));
      yield* sendMessage({ chatId: "1", message });
      yield* settle;
      const begun = { ...answer, parts: toText("Good ") };
      stream.send({ type: "chat", chat: { ...old, messages: [begun] }, after: 2 });
      stream.send({ type: "text", delta: "day" });
      yield* settle;
      expect(toLines(chat.read().data)).toStrictEqual([
        ["assistant", "done", "Hello"],
        ["user", "done", "Hi"],
        ["assistant", "running", "Good day"],
      ]);
    }).pipe(Effect.provide(services)),
  );

  it.effect("shows no message twice when an older server sends all of them", () =>
    Effect.gen(function* () {
      const server = fakeServer();
      server.answer("GET /api/chats/1?last=50", data(old));
      server.answer(
        "POST /api/chats/1/messages?after=1",
        data({ ...old, messages: [...old.messages, mine, answer] }),
      );
      const chat = yield* open(chatQuery("1"));
      yield* sendMessage({ chatId: "1", message });
      expect(chat.read().data?.messages.map(({ id }) => id)).toStrictEqual([1, 2, 3]);
    }).pipe(Effect.provide(services)),
  );

  it.effect("asks again for a question that the user can still answer", () =>
    Effect.gen(function* () {
      const server = fakeServer();
      const question = {
        type: "question" as const,
        id: "ask-1",
        questions: [
          {
            question: "Which colour?",
            header: "Colour",
            multiSelect: false,
            options: [{ label: "Red", description: "Warm" }],
          },
        ],
        state: "open" as const,
        reply: null,
      };
      const asking: ChatMessage = { ...answer, id: 2, status: "done", parts: [question] };
      const later: ChatMessage = { ...answer, status: "done", parts: toText("Fine") };
      server.answer(
        "GET /api/chats/1?last=50",
        data({ ...old, messages: [...old.messages, asking, later] }),
      );
      yield* open(chatQuery("1"));
      yield* Effect.exit(sendMessage({ chatId: "1", message }));
      expect(server.requests).toContain("POST /api/chats/1/messages?after=1");
    }).pipe(Effect.provide(services)),
  );
});

const line = (id: number, text = `Message ${id}`): ChatMessage => ({
  id,
  role: "user",
  status: "done",
  error: null,
  parts: [{ type: "text", text }],
});
const lines = (first: number, last: number) =>
  Array.from({ length: last - first + 1 }, (_, index) => line(first + index));
const page = (first: number, last: number, hasOlder: boolean) =>
  data({ ...makeChat("done"), messages: lines(first, last), hasOlder });
const LATEST = "GET /api/chats/1?last=50";
const older = (before: number) => `GET /api/chats/1/messages?before=${before}&last=50`;
const toSummary = (chat: Chat | undefined) => [
  chat?.messages.map(({ id }) => id).join(" "),
  chat?.hasOlder,
];

describe("a chat in pages", () => {
  it.effect("keeps the older messages when the latest ones load again", () =>
    Effect.gen(function* () {
      const server = fakeServer();
      server.answer(LATEST, page(5, 6, true));
      const chat = yield* open(chatQuery("1"));
      server.answer(older(5), data({ messages: lines(3, 4), hasOlder: true }));
      yield* loadOlderMessages("1");
      expect(toSummary(chat.read().data)).toStrictEqual(["3 4 5 6", true]);

      server.answer(LATEST, page(6, 8, true));
      yield* reloadChat("1");
      expect(toSummary(chat.read().data)).toStrictEqual(["3 4 5 6 7 8", true]);

      server.answer(older(3), data({ messages: lines(1, 2), hasOlder: false }));
      yield* loadOlderMessages("1");
      expect(toSummary(chat.read().data)).toStrictEqual(["1 2 3 4 5 6 7 8", false]);
    }).pipe(Effect.provide(services)),
  );

  it.effect("begins again at the latest messages when it missed some before those", () =>
    Effect.gen(function* () {
      const server = fakeServer();
      server.answer(LATEST, page(5, 6, true));
      const chat = yield* open(chatQuery("1"));
      server.answer(LATEST, page(8, 9, true));
      yield* reloadChat("1");
      expect(toSummary(chat.read().data)).toStrictEqual(["8 9", true]);
    }).pipe(Effect.provide(services)),
  );

  it.effect("goes on past messages that show nothing", () =>
    Effect.gen(function* () {
      const server = fakeServer();
      server.answer(LATEST, page(5, 6, true));
      const chat = yield* open(chatQuery("1"));
      const silent: ChatMessage = {
        ...line(4),
        role: "assistant",
        parts: [
          { type: "tool-call", id: "quiet", name: STAY_SILENT_TOOL, input: {}, state: "finished" },
        ],
      };
      server.answer(older(5), data({ messages: [silent], hasOlder: true }));
      server.answer(older(4), data({ messages: [line(3)], hasOlder: true }));
      yield* loadOlderMessages("1");
      expect(toSummary(chat.read().data)).toStrictEqual(["3 4 5 6", true]);
    }).pipe(Effect.provide(services)),
  );

  it.effect("saves only the latest messages on the device", () => {
    const write = vi.fn<SavedAnswersStore["write"]>(() => Effect.void);
    return Effect.gen(function* () {
      const server = fakeServer();
      server.answer(LATEST, page(1, 60, false));
      const chat = yield* open(chatQuery("1"));
      expect(chat.read().data?.messages).toHaveLength(60);
      expect(write.mock.lastCall?.[1]).toMatchObject({
        hasOlder: true,
        messages: lines(11, 60).map(({ id }) => ({ id })),
      });
    }).pipe(
      Effect.provide(
        Layer.fresh(services).pipe(
          Layer.provideMerge(
            Layer.succeed(SavedAnswers, { read: () => Effect.void, write, clear: Effect.void }),
          ),
        ),
      ),
    );
  });
});

describe("a sent message without a reply", () => {
  const message = { text: "Hi", images: [] };
  const mine: ChatMessage = {
    id: 3,
    role: "user",
    status: "done",
    error: null,
    parts: [{ type: "text", text: "Hi" }],
  };
  const CHAT = "GET /api/chats/1?last=50";
  const chat = makeChat("done");
  const withMine = { ...chat, messages: [...chat.messages, mine] };

  it.effect("is sent when the chat has it, also as the first one", () =>
    Effect.gen(function* () {
      const server = fakeServer();
      server.answer(CHAT, data(chat));
      yield* open(chatQuery("1"));
      server.answer(CHAT, data(withMine));
      yield* sendMessage({ chatId: "1", message });
      server.answer("GET /api/thread", data({ id: "1", activity: "idle" }));
      yield* sendMessage({ chatId: undefined, message });
    }).pipe(Effect.provide(services)),
  );

  it.effect("has failed when only an older one says the same, or the chat does not load", () =>
    Effect.gen(function* () {
      const server = fakeServer();
      server.answer(CHAT, data(withMine));
      yield* open(chatQuery("1"));
      const sending = sendMessage({ chatId: "1", message });
      expect(yield* Effect.flip(sending)).toBeInstanceOf(Unreachable);
      server.answer(CHAT, null);
      expect(yield* Effect.flip(sending)).toBeInstanceOf(Unreachable);
    }).pipe(Effect.provide(services)),
  );
});
