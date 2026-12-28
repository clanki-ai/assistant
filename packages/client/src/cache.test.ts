import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";
import { afterEach, vi } from "vite-plus/test";

import { defineApi, endpoint, readEndpoint } from "@clanki/contracts/api/contract";
import { topics } from "@clanki/contracts/topics";

import { Cache, defineQuery, invalidate, optimistic, preload, reload, update } from "./cache.ts";
import { request } from "./request.ts";
import { SavedAnswers } from "./saved.ts";
import {
  data,
  eventStream,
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
  GET: readEndpoint({ data: Schema.Array(Schema.String), topics: "none" }),
  POST: endpoint({ data: Schema.String }),
});
const filmsQuery = defineQuery(() => ({ load: request(filmsApi, "GET") }));
const pollingQuery = defineQuery(() => ({
  load: request(filmsApi, "GET"),
  refreshEvery: "3 seconds",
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

it.effect("loads again and again only while somebody can see it", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer(FILMS, data(["Soon"]));
    const films = yield* open(pollingQuery());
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
    const films = yield* open(pollingQuery());
    server.answer(FILMS, refusal("unauthorized", 401));
    const wait = Effect.andThen(TestClock.adjust("3 seconds"), settle);
    yield* wait;
    expect(films.read().data).toBeUndefined();
    expect(server.requests).toHaveLength(2);
    yield* Effect.andThen(wait, wait);
    expect(server.requests).toHaveLength(2);
    expect(yield* Effect.flip(preload(pollingQuery()))).toMatchObject({ _tag: "SessionEnded" });
  }).pipe(Effect.provide(services)),
);

it.effect("loads nothing for a screen that nobody can see, and goes on when it is back", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer(FILMS, data(["Soon"]));
    const wait = Effect.andThen(TestClock.adjust("10 minutes"), settle);
    const films = yield* open(pollingQuery());
    // As React does it: the new subscription comes after the end of the old one.
    films.close();
    const entry = pollingQuery().find(yield* Cache);
    const release = entry.hold(() => undefined);
    yield* wait;
    expect(server.requests).toHaveLength(1);
    expect(entry.getState().data).toStrictEqual(["Soon"]);

    release();
    server.answer(FILMS, data(["Heat"]));
    expect((yield* open(pollingQuery())).read().data).toStrictEqual(["Heat"]);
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

describe("topics", () => {
  const HEAT = "GET /api/films/heat/actors";
  const actorsApi = defineApi("/api/films/$film/actors", {
    GET: readEndpoint({
      data: Schema.Array(Schema.String),
      topics: (getParam) => [topics.rows(getParam("film"))],
    }),
    POST: endpoint({ data: Schema.String }),
  });
  const actorsQuery = defineQuery((film: string) => ({
    load: request(actorsApi, "GET", { params: { film } }),
  }));
  const later = Effect.andThen(TestClock.adjust("1 second"), settle);

  /** Has the actors of Heat on screen, and follows the changes. */
  const openHeat = Effect.fnUntraced(function* () {
    const server = fakeServer();
    const connect = () => {
      const stream = eventStream();
      server.answer("GET /api/changes", stream.answer);
      return stream;
    };
    const stream = connect();
    server.answer(HEAT, data(["Pacino"]));
    const actors = yield* open(actorsQuery("heat"));
    stream.send({ type: "following" });
    yield* settle;
    // The first connection loads it again, and then it rests.
    yield* later;
    yield* later;
    const change = (film: string) => {
      stream.send({ type: "changed", topics: [topics.rows(film)] });
      return settle;
    };
    const count = (name = HEAT) => server.requests.filter((asked) => asked === name).length;
    return { server, stream, connect, actors, change, count };
  });

  it.effect("loads again what is on screen when its topic changes, and nothing else", () =>
    Effect.gen(function* () {
      const { server, actors, change, count } = yield* openHeat();
      server.answer(HEAT, data(["Pacino", "De Niro"]));
      yield* change("alien");
      expect(count()).toBe(2);
      yield* change("heat");
      expect(count()).toBe(3);
      expect(actors.read().data).toStrictEqual(["Pacino", "De Niro"]);
    }).pipe(Effect.provide(services)),
  );

  it.effect("loads again after the first connection, which came after the first load", () =>
    Effect.gen(function* () {
      const server = fakeServer();
      const stream = eventStream();
      server.answer("GET /api/changes", stream.answer);
      server.answer(HEAT, data(["Pacino"]));
      const actors = yield* open(actorsQuery("heat"));
      server.answer(HEAT, data(["Pacino", "De Niro"]));
      stream.send({ type: "following" });
      yield* settle;
      yield* later;
      expect(actors.read().data).toStrictEqual(["Pacino", "De Niro"]);
    }).pipe(Effect.provide(services)),
  );

  it.effect("loads what is not on screen only once a screen shows it", () =>
    Effect.gen(function* () {
      const { server, change, count } = yield* openHeat();
      const ALIEN = "GET /api/films/alien/actors";
      const late = lateAnswer();
      server.answer(ALIEN, late.answer);
      const loading = yield* Effect.forkChild(preload(actorsQuery("alien")));
      yield* settle;
      yield* change("alien");
      late.resolve(data(["Holm"])());
      yield* Fiber.join(loading);
      yield* later;
      expect(count(ALIEN)).toBe(1);
      server.answer(ALIEN, data(["Holm", "Weaver"]));
      expect((yield* open(actorsQuery("alien"))).read().data).toStrictEqual(["Holm", "Weaver"]);
    }).pipe(Effect.provide(services)),
  );

  it.effect("loads once a second while a topic goes on changing, and once after that", () =>
    Effect.gen(function* () {
      const { server, actors, change, count } = yield* openHeat();
      for (let turn = 0; turn < 10; turn += 1) {
        yield* change("heat");
        yield* TestClock.adjust("200 millis");
        yield* settle;
      }
      expect(count()).toBe(5);
      yield* change("heat");
      server.answer(HEAT, data(["Kilmer"]));
      yield* later;
      expect(actors.read().data).toStrictEqual(["Kilmer"]);
      yield* later;
      expect(count()).toBe(6);
    }).pipe(Effect.provide(services)),
  );

  it.effect("lets a slow load end, and loads again for what changed meanwhile", () =>
    Effect.gen(function* () {
      const { server, actors, change, count } = yield* openHeat();
      const slow = lateAnswer();
      server.answer(HEAT, slow.answer);
      yield* change("heat");
      yield* later;
      yield* change("heat");
      yield* later;
      expect(count()).toBe(3);
      server.answer(HEAT, data(["Kilmer"]));
      slow.resolve(data(["De Niro"])());
      yield* settle;
      expect(count()).toBe(4);
      expect(actors.read().data).toStrictEqual(["Kilmer"]);
    }).pipe(Effect.provide(services)),
  );

  it.effect("does not load again for a change that its last answer has", () =>
    Effect.gen(function* () {
      const { server, stream, actors, count } = yield* openHeat();
      const change = (number: number) => {
        stream.send({ type: "changed", topics: [topics.rows("heat")], change: number });
        return settle;
      };
      const slow = lateAnswer();
      server.answer(HEAT, slow.answer);
      yield* change(1);
      yield* change(2);
      slow.resolve(data(["De Niro"], 3)());
      yield* settle;
      yield* later;
      yield* change(3);
      yield* later;
      expect(count()).toBe(3);

      server.answer(HEAT, data(["Kilmer"], 4));
      yield* change(4);
      expect(count()).toBe(4);
      expect(actors.read().data).toStrictEqual(["Kilmer"]);
    }).pipe(Effect.provide(services)),
  );

  it.effect("hears of a change while it loads from a server that counts from the start again", () =>
    Effect.gen(function* () {
      const { server, stream, connect, actors } = yield* openHeat();
      server.answer(HEAT, data(["De Niro"], 500));
      stream.send({ type: "changed", topics: [topics.rows("heat")], change: 500 });
      yield* settle;
      const next = connect();
      stream.end();
      yield* settle;
      yield* later;
      const slow = lateAnswer();
      server.answer(HEAT, slow.answer);
      next.send({ type: "following" });
      yield* settle;
      next.send({ type: "changed", topics: [topics.rows("heat")], change: 3 });
      yield* settle;
      server.answer(HEAT, data(["Kilmer"], 3));
      slow.resolve(data(["De Niro"], 2)());
      yield* settle;
      yield* later;
      expect(actors.read().data).toStrictEqual(["Kilmer"]);
    }).pipe(Effect.provide(services)),
  );

  it.effect("loads again on every new connection, which can have missed a change", () =>
    Effect.gen(function* () {
      const { server, stream, connect, actors, count } = yield* openHeat();
      expect(count()).toBe(2);
      const next = connect();
      server.answer(HEAT, data(["Kilmer"]));
      stream.end();
      yield* settle;
      yield* later;
      expect(count()).toBe(2);
      next.send({ type: "following" });
      yield* settle;
      expect(actors.read()).toStrictEqual({ data: ["Kilmer"], error: null, isLoading: false });
    }).pipe(Effect.provide(services)),
  );

  it.effect("keeps a change on screen while its write runs, also when its topic changes", () =>
    Effect.gen(function* () {
      const { server, actors, change } = yield* openHeat();
      const write = lateAnswer();
      server.answer("POST /api/films/heat/actors", write.answer);
      const writing = yield* Effect.forkChild(
        optimistic(
          actorsQuery("heat"),
          addAlien,
          request(actorsApi, "POST", { params: { film: "heat" } }),
        ),
      );
      yield* settle;
      yield* change("heat");
      expect(actors.read().data).toStrictEqual(["Pacino", "Alien"]);

      const old = lateAnswer();
      server.answer(HEAT, old.answer);
      yield* later;
      yield* change("heat");
      server.answer(HEAT, data(["Pacino", "Alien", "Voight"]));
      write.resolve(data("Alien")());
      yield* Fiber.join(writing);
      old.resolve(data(["Pacino"])());
      yield* settle;
      expect(actors.read().data).toStrictEqual(["Pacino", "Alien", "Voight"]);
    }).pipe(Effect.provide(services)),
  );

  it.effect("has a connection only while a query with topics is on a screen that can be seen", () =>
    Effect.gen(function* () {
      const { stream, connect, actors } = yield* openHeat();
      const { isActive, followChanges } = yield* Cache;
      const second = connect();
      yield* isActive.close;
      followChanges();
      yield* settle;
      expect(stream.state.isAborted).toBe(true);

      yield* isActive.open;
      followChanges();
      yield* settle;
      second.send({ type: "following" });
      yield* settle;
      expect(second.state.isAborted).toBe(false);
      actors.close();
      yield* settle;
      expect(second.state.isAborted).toBe(true);
    }).pipe(Effect.provide(services)),
  );
});
