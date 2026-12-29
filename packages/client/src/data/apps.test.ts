import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as TestClock from "effect/testing/TestClock";
import { afterEach, vi } from "vite-plus/test";

import { topics } from "@clanki/contracts/topics";

import { composeAppPage } from "../apps/page.ts";
import {
  data,
  eventStream,
  fakeServer,
  lateAnswer,
  refusal,
  services,
  settle,
} from "../testing/server.ts";
import { serveApp } from "./apps.ts";

const QUERY = "POST /api/app-query";
const CHANGES = "GET /api/changes";

afterEach(() => {
  vi.unstubAllGlobals();
});

const openApp = Effect.fnUntraced(function* () {
  const answers: unknown[] = [];
  const page = new EventTarget();
  const visibility = { hide: (): void => undefined, show: (): void => undefined };
  const serving = yield* Effect.forkChild(
    serveApp({
      slug: "parcels",
      source: "<p>Hello",
      listen: (receive) => {
        const listener = (event: Event) => receive(event instanceof MessageEvent && event.data);
        page.addEventListener("message", listener);
        return () => page.removeEventListener("message", listener);
      },
      whileVisible: (start) => {
        let stop = start();
        const { hide, show } = visibility;
        visibility.hide = () => {
          hide();
          stop();
        };
        visibility.show = () => {
          show();
          stop = start();
        };
        return () => stop();
      },
      send: (message) => void answers.push(JSON.parse(message)),
    }),
  );
  yield* settle;
  return {
    answers,
    visibility,
    say: (message: unknown) => {
      page.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(message) }));
      return settle;
    },
    close: Effect.andThen(Fiber.interrupt(serving), settle),
  };
});

const anyQuery = { sql: "SELECT 1" };
const call = (id: string, method: string, params: object = anyQuery) => ({
  type: "call",
  id,
  method,
  params,
});
const rows = (value: number, ...entities: string[]) => data({ rows: [{ value }], entities });
const result = (id: string, value: number) => ({ type: "result", id, value: [{ value }] });
const later = Effect.andThen(TestClock.adjust("1 second"), settle);

/** An app with the live query "1", which reads parcels and has its first answer. */
const openLiveApp = Effect.fnUntraced(function* () {
  const server = fakeServer();
  const stream = eventStream();
  server.answer(CHANGES, stream.answer);
  server.answer(QUERY, rows(1, "parcel"));
  const app = yield* openApp();
  yield* app.say(call("1", "live"));
  stream.send({ type: "following" });
  yield* settle;
  const change = (...entities: string[]) => {
    stream.send({ type: "changed", topics: entities.map((entity) => topics.rows(entity)) });
    return settle;
  };
  const countQueries = () => server.requests.filter((name) => name === QUERY).length;
  return { ...app, server, stream, change, countQueries };
});

it.effect("answers a frame that is ready with the page, in which the policy comes first", () =>
  Effect.gen(function* () {
    const { say, answers } = yield* openApp();
    yield* say({ type: "ready" });
    const html = composeAppPage("<p>Hello");
    expect(answers).toStrictEqual([{ type: "document", html }]);
    expect(html).toMatch(
      /^<!doctype html>\n<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:">\n.*<script>.*window\.clanki = .*<\/script>\n<p>Hello$/s,
    );
  }).pipe(Effect.provide(services)),
);

it.effect("says itself which app a query is of, whatever the page claims", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer(QUERY, rows(1, "parcel"));
    const { say } = yield* openApp();
    yield* say({ ...call("1", "sql", { ...anyQuery, app: "diary" }), app: "diary" });
    expect(server.fetch.mock.lastCall?.[1].body).toBe(
      JSON.stringify({ ...anyQuery, params: [], app: "parcels" }),
    );
  }).pipe(Effect.provide(services)),
);

it.effect("answers a query with its rows, or with why the server refused it", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    const { say, answers } = yield* openApp();
    const params = { sql: "SELECT * FROM entity_parcel WHERE shop = ?", params: ["Bol"] };
    server.answer(QUERY, rows(7, "parcel"));
    yield* say(call("1", "sql", params));
    expect(server.fetch.mock.lastCall?.[1].body).toBe(
      JSON.stringify({ ...params, app: "parcels" }),
    );
    server.answer(QUERY, refusal("query_failed", 400));
    yield* say(call("2", "sql", params));
    expect(answers).toStrictEqual([
      result("1", 7),
      { type: "error", id: "2", message: "The server says why" },
    ]);
  }).pipe(Effect.provide(services)),
);

it.effect("asks the server nothing for a message that is not a query", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    const { say, answers } = yield* openApp();
    for (const message of [null, "sql", { type: "delete", id: "1" }, { type: "call" }]) {
      yield* say(message);
    }
    expect(answers).toStrictEqual([]);

    yield* say(call("1", "deleteRow"));
    yield* say(call("2", "sql", { sql: "SELECT ?", params: { shop: "Bol" } }));
    expect(answers).toMatchObject([
      { id: "1", message: 'Clanki has no "deleteRow" for apps' },
      { id: "2", type: "error", message: "params: Expected array" },
    ]);
    expect(server.requests).toStrictEqual([]);
  }).pipe(Effect.provide(services)),
);

it.effect("runs at most two queries at once", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    const { answer, resolve } = lateAnswer();
    server.answer(QUERY, answer);
    const { say, answers } = yield* openApp();
    for (const id of ["1", "2", "3"]) {
      yield* say(call(id, "sql"));
    }
    expect(server.requests).toHaveLength(2);

    server.answer(QUERY, rows(3));
    resolve(rows(1)().clone());
    yield* settle;
    expect(answers).toContainEqual(result("3", 3));
  }).pipe(Effect.provide(services)),
);

it.effect("runs a live query again only when an entity that it read changes", () =>
  Effect.gen(function* () {
    const { answers, change, countQueries, server } = yield* openLiveApp();
    expect(answers.splice(0)).toStrictEqual([result("1", 1)]);
    yield* later;
    yield* change("email");
    expect(countQueries()).toBe(1);

    server.answer(QUERY, rows(2, "parcel"));
    yield* change("email", "parcel");
    expect(answers).toStrictEqual([result("1", 2)]);
  }).pipe(Effect.provide(services)),
);

it.effect("runs a live query once more after many changes, and not while it is still busy", () =>
  Effect.gen(function* () {
    const { answers, change, countQueries, server } = yield* openLiveApp();
    yield* later;
    const { answer, resolve } = lateAnswer();
    server.answer(QUERY, answer);
    for (let count = 0; count < 50; count += 1) {
      yield* change("parcel");
    }
    expect(countQueries()).toBe(2);

    resolve(rows(2, "parcel")());
    server.answer(QUERY, rows(50, "parcel"));
    yield* settle;
    expect(countQueries()).toBe(2);
    yield* later;
    yield* later;
    expect(countQueries()).toBe(3);
    expect(answers).toStrictEqual([result("1", 1), result("1", 2), result("1", 50)]);
  }).pipe(Effect.provide(services)),
);

it.effect("tells that a live query fails, and gives its rows once it works again", () =>
  Effect.gen(function* () {
    const { answers, change, server, stream } = yield* openLiveApp();
    server.answer(QUERY, refusal("query_failed", 400));
    yield* change("parcel");
    yield* later;
    expect(answers.splice(0, 2).slice(1)).toMatchObject([
      { type: "error", message: "The server says why" },
    ]);

    server.answer(QUERY, null);
    server.answer(CHANGES, null);
    stream.end();
    yield* later;
    yield* later;
    expect(answers.splice(0)).toMatchObject([{ type: "error", message: "Is Clanki running?" }]);

    const next = eventStream();
    server.answer(CHANGES, next.answer);
    server.answer(QUERY, rows(3, "parcel"));
    yield* TestClock.adjust("3 seconds");
    yield* settle;
    next.send({ type: "following" });
    yield* settle;
    yield* later;
    expect(answers).toStrictEqual([result("1", 3)]);
  }).pipe(Effect.provide(services)),
);

it.effect("has no connection while the page is hidden, and runs a live query once after that", () =>
  Effect.gen(function* () {
    const { answers, countQueries, server, stream, visibility } = yield* openLiveApp();
    visibility.hide();
    yield* settle;
    expect(stream.state.isAborted).toBe(true);
    yield* TestClock.adjust("10 minutes");
    yield* settle;
    expect(countQueries()).toBe(1);

    const next = eventStream();
    server.answer(CHANGES, next.answer);
    server.answer(QUERY, rows(2, "parcel"));
    visibility.show();
    yield* settle;
    next.send({ type: "following" });
    yield* settle;
    yield* later;
    yield* later;
    expect(answers).toStrictEqual([result("1", 1), result("1", 2)]);
    expect(countQueries()).toBe(2);
  }).pipe(Effect.provide(services)),
);

it.effect("asks the server nothing while the page is hidden", () =>
  Effect.gen(function* () {
    const { change, countQueries, say, server, visibility } = yield* openLiveApp();
    yield* later;
    server.answer(QUERY, refusal("too_many_queries", 429));
    yield* change("parcel");
    visibility.hide();
    yield* say(call("2", "sql"));
    yield* TestClock.adjust("10 minutes");
    yield* settle;
    expect(countQueries()).toBe(2);

    visibility.show();
    yield* settle;
    expect(countQueries()).toBe(4);
  }).pipe(Effect.provide(services)),
);

it.effect("runs a live query again by itself when the server was only busy", () =>
  Effect.gen(function* () {
    const { answers, change, countQueries, server } = yield* openLiveApp();
    yield* later;
    server.answer(QUERY, refusal("too_many_queries", 429));
    yield* change("parcel");
    server.answer(QUERY, rows(2, "parcel"));
    yield* later;
    yield* TestClock.adjust("3 seconds");
    yield* settle;
    expect(answers).toMatchObject([result("1", 1), { type: "error" }, result("1", 2)]);
    yield* TestClock.adjust("1 minute");
    yield* settle;
    expect(countQueries()).toBe(3);
  }).pipe(Effect.provide(services)),
);

it.effect.each([
  ["the page stops it", { type: "stop", id: "1" }],
  ["the page loads again", { type: "start" }],
  ["the screen closes", null],
] as const)("ends a live query and its connection when %s", ([, message]) =>
  Effect.gen(function* () {
    const { close, say, change, countQueries, stream } = yield* openLiveApp();
    yield* message ? say(message) : close;
    expect(stream.state.isAborted).toBe(true);
    yield* change("parcel");
    yield* later;
    expect(countQueries()).toBe(1);
  }).pipe(Effect.provide(services)),
);
