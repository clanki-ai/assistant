import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";
import { afterEach, vi } from "vite-plus/test";

import type { Chat, ChatMessage } from "@clanki/contracts/chats/types";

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
import { chatQuery, chatsQuery, deleteChat, getAssistantActivity, sendMessage } from "./chats.ts";

const EVENTS = "GET /api/chats/1/events";
const makeChat = (status: "running" | "done", text = ""): Chat => ({
  id: "1",
  title: "Films",
  provider: "claude",
  model: null,
  messages: [{ id: 1, role: "assistant", status, error: null, parts: [{ type: "text", text }] }],
});
const summary = { id: "1", title: "Films", activity: "idle" };
const after = (duration: "1 second" | "3 seconds" | "45 seconds") =>
  Effect.andThen(TestClock.adjust(duration), settle);

afterEach(() => {
  vi.unstubAllGlobals();
});

it.effect("follows an answer, also when the connection breaks, until it is done", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    const stream = eventStream();
    server.answer("GET /api/chats/1", data(makeChat("running")));
    server.answer("GET /api/chats", data([summary]));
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
    const count = server.requests.length;
    yield* after("45 seconds");
    expect(server.requests).toHaveLength(count);
  }).pipe(Effect.provide(services)),
);

it.effect("closes the stream when the screen goes away, and when it went silent", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    const streams = [eventStream(), eventStream()] as const;
    server.answer("GET /api/chats/1", data(makeChat("running")));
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
    server.answer("GET /api/chats/1", data(makeChat("running")));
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
    server.answer("GET /api/chats/1", data(makeChat("running")));
    server.answer(EVENTS, stream.answer);
    const chat = yield* open(chatQuery("1"));
    server.answer("GET /api/chats/1", data(makeChat("done", "Hello")));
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
    server.answer("GET /api/chats/1", data(makeChat("running")));
    server.answer(EVENTS, stream.answer);
    const chat = yield* open(chatQuery("1"));
    stream.send({ type: "new-in-a-later-version" });
    yield* settle;
    expect(chat.read()).toMatchObject({ error: { _tag: "Unreadable" } });
  }).pipe(Effect.provide(services)),
);

it.effect("shows a sent message without loading the chat, and the list again", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer("GET /api/chats", data([]));
    server.answer("POST /api/chats", data(makeChat("running", "Hi")));
    server.answer(EVENTS, eventStream().answer);
    const chats = yield* open(chatsQuery());
    server.answer("GET /api/chats", data([summary]));
    yield* sendMessage({ chatId: undefined, message: { text: "Hi", images: [] } });
    const chat = yield* open(chatQuery("1"));
    expect(chat.read().data).toStrictEqual(makeChat("running", "Hi"));
    expect(chats.read().data).toStrictEqual([summary]);
    expect(server.requests).not.toContain("GET /api/chats/1");
  }).pipe(Effect.provide(services)),
);

it.effect("takes a deleted chat off the list at once, and does not ask for it again", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer("GET /api/chats", data([summary]));
    server.answer("GET /api/chats/1", data(makeChat("done")));
    server.answer("DELETE /api/chats/1", data({ deleted: true }));
    const chats = yield* open(chatsQuery());
    const chat = yield* open(chatQuery("1"));
    server.answer("GET /api/chats", lateAnswer().answer);
    yield* deleteChat("1");
    yield* settle;
    expect(chats.read().data).toStrictEqual([]);
    expect(chat.read().error).toBeNull();
    expect(server.requests.filter((name) => name === "GET /api/chats/1")).toHaveLength(1);
  }).pipe(Effect.provide(services)),
);

it("tells what the assistant does besides writing, without empty reasoning", () => {
  const answer: ChatMessage = { id: 1, role: "assistant", status: "done", error: null, parts: [] };
  const text = { type: "text", text: "Hi." } as const;
  const call = {
    type: "tool-call",
    id: "call-1",
    name: "list_entities",
    input: {},
    state: "finished",
  } as const;
  expect(getAssistantActivity({ ...answer, parts: [text] })).toBeNull();
  expect(getAssistantActivity({ ...answer, status: "running" })).toMatchObject({ isRunning: true });
  const parts = [
    { type: "reasoning", text: "First." },
    { type: "reasoning", text: " " },
    call,
    { type: "reasoning", text: "Then." },
    text,
  ] as const;
  expect(getAssistantActivity({ ...answer, parts: [...parts] })).toStrictEqual({
    isRunning: false,
    thinking: "First.\n\nThen.",
    toolCalls: [call],
  });
});
