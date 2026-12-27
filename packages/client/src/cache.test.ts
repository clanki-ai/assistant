import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";
import { afterEach, vi } from "vite-plus/test";

import { defineApi, endpoint } from "@clanki/contracts/api/contract";

import { Cache, defineQuery, invalidate, optimistic, preload, reload, update } from "./cache.ts";
import { request } from "./request.ts";
import { SavedAnswers } from "./saved.ts";
import {
  data,
  fakeServer,
  lateAnswer,
  open,
  refusal,
  reportError,
  services,
  settle,
} from "./testing/server.ts";

const FILMS = "GET /api/films";
const filmsApi = defineApi("/api/films", {
  GET: endpoint({ data: Schema.Array(Schema.String) }),
  POST: endpoint({ data: Schema.String }),
});
const filmsQuery = defineQuery(() => ({
  load: request(filmsApi, "GET"),
  refreshEvery: (films) => (films.includes("Soon") ? "3 seconds" : null),
}));
const addAlien = (films: readonly string[]) =>
  films.includes("Alien") ? films : [...films, "Alien"];

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it.effect("loads once for all screens, and again for a screen that opens much later", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer(FILMS, data(["Heat"]));
    const [first, second] = yield* Effect.all([open(filmsQuery()), open(filmsQuery())]);
    expect(first.read()).toStrictEqual({ data: ["Heat"], error: null, isLoading: false });
    expect(second.read()).toBe(first.read());
    expect(server.requests).toHaveLength(1);

    first.close();
    second.close();
    yield* TestClock.adjust("4 minutes");
    server.answer(FILMS, lateAnswer().answer);
    const later = yield* open(filmsQuery());
    // The old data, while the new one is on its way.
    expect(later.read()).toMatchObject({ data: ["Heat"], isLoading: true });

    later.close();
    yield* TestClock.adjust("5 minutes");
    expect((yield* open(filmsQuery())).read()).toMatchObject({ data: undefined });
  }).pipe(Effect.provide(services)),
);

it.effect("tells that loading fails after the second time, and recovers by itself", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    const films = yield* open(filmsQuery());
    expect(films.read()).toMatchObject({ data: undefined, error: null });
    yield* TestClock.adjust("1 second");
    yield* settle;
    expect(films.read()).toMatchObject({ data: undefined, error: { _tag: "Unreachable" } });

    server.answer(FILMS, data([]));
    yield* TestClock.adjust("3 seconds");
    yield* settle;
    expect(films.read()).toStrictEqual({ data: [], error: null, isLoading: false });
  }).pipe(Effect.provide(services)),
);

it.effect("keeps the data when loading it again fails, and does not repeat a refusal", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer(FILMS, data(["Heat"]));
    const films = yield* open(filmsQuery());
    server.answer(FILMS, refusal("broken", 500));
    yield* invalidate(filmsQuery());
    yield* settle;
    yield* TestClock.adjust("1 minute");
    yield* settle;
    expect(films.read()).toMatchObject({ data: ["Heat"], error: { code: "broken" } });
    expect(server.requests).toHaveLength(2);
  }).pipe(Effect.provide(services)),
);

it.effect("shows a mistake of our own as an error, and reports it", () =>
  Effect.gen(function* () {
    const broken = defineQuery(() => ({ load: Effect.die(new Error("Oops")) }));
    const screen = yield* open(broken());
    expect(screen.read()).toMatchObject({ error: { _tag: "Unexpected" } });
    expect(reportError).toHaveBeenCalledOnce();
  }).pipe(Effect.provide(services)),
);

it.effect("does not show an answer from before a write", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer(FILMS, data(["Heat"]));
    const films = yield* open(filmsQuery());

    const old = lateAnswer();
    server.answer(FILMS, old.answer);
    yield* invalidate(filmsQuery());
    yield* settle;
    server.answer(FILMS, data(["Heat", "Alien"]));
    yield* update(filmsQuery(), addAlien);
    expect(films.read().data).toStrictEqual(["Heat", "Alien"]);
    old.resolve(Response.json({ data: ["Heat"] }));
    yield* settle;
    expect(films.read()).toMatchObject({ data: ["Heat", "Alien"], isLoading: false });
  }).pipe(Effect.provide(services)),
);

it.effect("still tries again after a write that comes between two attempts", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer(FILMS, data(["Heat"]));
    (yield* open(filmsQuery())).close();
    yield* TestClock.adjust("1 minute");
    server.answer(FILMS, null);
    const films = yield* open(filmsQuery());
    yield* TestClock.adjust("1 second");
    yield* settle;
    expect(films.read()).toMatchObject({ error: { _tag: "Unreachable" } });

    server.answer(FILMS, data(["Heat", "Alien", "Jaws"]));
    yield* update(filmsQuery(), addAlien);
    yield* settle;
    yield* TestClock.adjust("3 seconds");
    yield* settle;
    expect(films.read()).toMatchObject({ data: ["Heat", "Alien", "Jaws"], error: null });
  }).pipe(Effect.provide(services)),
);

it.effect("opens the next screen with what a write made old, and loads that again", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    const filmQuery = defineQuery((id: string) => ({
      load: Effect.map(request(filmsApi, "GET"), () => id),
    }));
    server.answer(FILMS, data([]));
    yield* Effect.all([preload(filmQuery("1")), preload(filmQuery("2")), preload(filmQuery("1"))]);
    expect(server.requests).toHaveLength(2);
    yield* invalidate(filmQuery("1"));
    yield* preload(filmQuery("1"));
    expect(server.requests).toHaveLength(2);
    yield* Effect.all([open(filmQuery("1")), open(filmQuery("2"))]);
    expect(server.requests).toHaveLength(3);
  }).pipe(Effect.provide(services)),
);

it.effect("shows a change at once, also over newer data, and takes it back when it fails", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer(FILMS, data(["Heat"]));
    const refusedWrite = lateAnswer();
    server.answer("POST /api/films", refusedWrite.answer);
    const films = yield* open(filmsQuery());
    const add = optimistic(filmsQuery(), addAlien, request(filmsApi, "POST"));

    const refused = yield* Effect.forkChild(Effect.flip(add));
    yield* settle;
    server.answer(FILMS, data(["Heat", "Fargo"]));
    yield* invalidate(filmsQuery());
    yield* settle;
    expect(films.read().data).toStrictEqual(["Heat", "Fargo", "Alien"]);
    refusedWrite.resolve(refusal("broken", 500)());
    expect(yield* Fiber.join(refused)).toMatchObject({ code: "broken" });
    expect(films.read().data).toStrictEqual(["Heat", "Fargo"]);

    server.answer("POST /api/films", data("Alien"));
    yield* add;
    expect(films.read().data).toStrictEqual(["Heat", "Fargo", "Alien"]);
  }).pipe(Effect.provide(services)),
);

it.effect("does not lose a load that waits when a change is shown", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer(FILMS, data(["Heat"]));
    server.answer("POST /api/films", data("Alien"));
    const films = yield* open(filmsQuery());
    server.answer(FILMS, data(["Alien", "Heat"]));
    const save = Effect.tap(request(filmsApi, "POST"), () => invalidate(filmsQuery()));
    yield* optimistic(filmsQuery(), addAlien, save);
    yield* settle;
    expect(films.read().data).toStrictEqual(["Alien", "Heat"]);

    server.answer(FILMS, null);
    yield* invalidate(filmsQuery());
    yield* settle;
    yield* update(filmsQuery(), addAlien);
    server.answer(FILMS, data(["Fargo"]));
    yield* TestClock.adjust("1 second");
    yield* settle;
    expect(films.read().data).toStrictEqual(["Fargo"]);
  }).pipe(Effect.provide(services)),
);

it.effect("loads again and again only while that is needed and somebody can see it", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer(FILMS, data(["Soon"]));
    const films = yield* open(filmsQuery());
    const wait = Effect.andThen(TestClock.adjust("3 seconds"), settle);
    yield* wait;
    expect(server.requests).toHaveLength(2);

    const { isActive } = yield* Cache;
    yield* isActive.close;
    yield* Effect.andThen(wait, wait);
    expect(server.requests).toHaveLength(2);
    yield* isActive.open;
    yield* settle;
    expect(server.requests).toHaveLength(3);

    films.close();
    yield* Effect.andThen(wait, wait);
    expect(server.requests).toHaveLength(3);
  }).pipe(Effect.provide(services)),
);

it.effect("forgets everything and asks for nothing more when the session ends", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer(FILMS, data(["Soon"]));
    const films = yield* open(filmsQuery());
    server.answer(FILMS, refusal("unauthorized", 401));
    const wait = Effect.andThen(TestClock.adjust("3 seconds"), settle);
    yield* wait;
    expect(films.read().data).toBeUndefined();
    expect(server.requests).toHaveLength(2);
    yield* Effect.andThen(wait, wait);
    expect(server.requests).toHaveLength(2);
    expect(yield* Effect.flip(preload(filmsQuery()))).toMatchObject({ _tag: "SessionEnded" });
  }).pipe(Effect.provide(services)),
);

it.effect("loads nothing for a screen that nobody can see, and goes on when it is back", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer(FILMS, data(["Soon"]));
    const wait = Effect.andThen(TestClock.adjust("10 minutes"), settle);
    const films = yield* open(filmsQuery());
    // As React does it: the new subscription comes after the end of the old one.
    films.close();
    const entry = filmsQuery().find(yield* Cache);
    const release = entry.hold(() => undefined);
    yield* wait;
    expect(server.requests).toHaveLength(1);
    expect(entry.getState().data).toStrictEqual(["Soon"]);

    release();
    server.answer(FILMS, data(["Heat"]));
    expect((yield* open(filmsQuery())).read().data).toStrictEqual(["Heat"]);
    expect(server.requests).toHaveLength(2);
  }).pipe(Effect.provide(services)),
);

it.effect("tells at once why loading failed that the user asked for", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer(FILMS, data(["Heat"]));
    const films = yield* open(filmsQuery());
    server.answer(FILMS, null);
    expect(yield* Effect.flip(reload(filmsQuery()))).toMatchObject({ _tag: "Unreachable" });
    expect(films.read()).toMatchObject({ data: ["Heat"], error: { _tag: "Unreachable" } });
    server.answer(FILMS, data(["Alien"]));
    yield* reload(filmsQuery());
    expect(films.read()).toMatchObject({ data: ["Alien"], error: null });
  }).pipe(Effect.provide(services)),
);

/** Another start of the app has a new cache, and the same files. */
const startApp = (files: Map<string, unknown>) =>
  Layer.fresh(services).pipe(
    Layer.provideMerge(
      Layer.succeed(SavedAnswers, {
        read: (key) => Effect.sync(() => files.get(key)),
        write: (key, answer) => Effect.sync(() => void files.set(key, answer)),
        clear: Effect.sync(() => files.clear()),
      }),
    ),
  );

describe("saved data", () => {
  const savedQuery = defineQuery(() => ({
    load: request(filmsApi, "GET"),
    saved: { name: "films", schema: Schema.Array(Schema.String) },
  }));
  it.effect("shows at the next start while it loads, also without a server", () =>
    Effect.gen(function* () {
      const files = new Map<string, unknown>();
      const server = fakeServer();
      server.answer(FILMS, data(["Heat"]));
      yield* open(savedQuery()).pipe(Effect.provide(startApp(files)));

      yield* Effect.gen(function* () {
        server.answer(FILMS, null);
        const films = yield* open(savedQuery());
        expect(films.read()).toMatchObject({ data: ["Heat"], error: null });
        yield* TestClock.adjust("1 second");
        yield* settle;
        expect(films.read()).toMatchObject({ data: ["Heat"], error: { _tag: "Unreachable" } });
        server.answer(FILMS, data(["Alien"]));
        yield* TestClock.adjust("3 seconds");
        yield* settle;
        expect(films.read()).toMatchObject({ data: ["Alien"], error: null });
      }).pipe(Effect.provide(startApp(files)));
    }),
  );

  it.effect("leaves out what another version of the app saved", () =>
    Effect.gen(function* () {
      fakeServer();
      const files = new Map<string, unknown>([["films []", [1, 2]]]);
      const films = yield* open(savedQuery()).pipe(Effect.provide(startApp(files)));
      expect(films.read().data).toBeUndefined();
    }),
  );

  it.effect("is gone when the session ends", () =>
    Effect.gen(function* () {
      const files = new Map<string, unknown>();
      const server = fakeServer();
      yield* Effect.gen(function* () {
        server.answer(FILMS, data(["Heat"]));
        yield* open(savedQuery());
        expect(files.size).toBe(1);
        server.answer(FILMS, refusal("unauthorized", 401));
        yield* invalidate(savedQuery());
        yield* settle;
        expect(files.size).toBe(0);
      }).pipe(Effect.provide(startApp(files)));
    }),
  );
});
