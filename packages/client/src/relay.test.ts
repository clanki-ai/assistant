import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";
import { afterEach, vi } from "vite-plus/test";

import { defineApi, readEndpoint } from "@clanki/contracts/api/contract";

import { leaveSpace } from "./data/session.ts";
import { request, requestDataUrl, requestEvents } from "./request.ts";
import { Session } from "./session.ts";
import {
  data,
  eventStream,
  fakeRelay,
  fakeServer,
  forget,
  lateAnswer,
  settle,
} from "./testing/server.ts";

const FILMS = "GET https://mac.example/api/films";
const EVENTS = "GET https://mac.example/api/events";
const filmsApi = defineApi("/api/films", {
  GET: readEndpoint({ data: Schema.Array(Schema.String), topics: "none" }),
});
const eventSchema = Schema.Struct({ title: Schema.String });
const loadFilms = request(filmsApi, "GET");

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it.effect("shares one tunnel between requests, files and events", () => {
  const server = fakeServer();
  const { relay, services } = fakeRelay(server);
  return Effect.gen(function* () {
    const stream = eventStream();
    server.answer(FILMS, data(["Amélie"]));
    server.answer(EVENTS, stream.answer);
    const events: string[] = [];
    const following = yield* Effect.forkChild(
      requestEvents({ path: "/api/events" }, {}, eventSchema, ({ title }) => {
        events.push(title);
      }),
    );
    yield* settle;
    expect(yield* loadFilms).toStrictEqual(["Amélie"]);
    expect(server.fetch.mock.lastCall?.[1].headers).toMatchObject({ authorization: "Bearer a.b" });
    stream.send({ title: "Alien" });
    yield* settle;
    expect(events).toStrictEqual(["Alien"]);

    server.answer(FILMS, () => new Response("hi", { headers: { "content-type": "image/png" } }));
    expect(yield* requestDataUrl(filmsApi, {})).toBe("data:image/png;base64,aGk=");
    expect(relay.breaks).toHaveLength(1);

    yield* Fiber.interrupt(following);
    yield* settle;
    expect(stream.state.isAborted).toBe(true);
  }).pipe(Effect.provide(services));
});

it.effect("fails when the tunnel breaks, and opens a new one for the next request", () => {
  const server = fakeServer();
  const { relay, services } = fakeRelay(server);
  return Effect.gen(function* () {
    server.answer(FILMS, lateAnswer().answer);
    const loading = yield* Effect.forkChild(Effect.flip(loadFilms));
    yield* settle;
    relay.breaks[0]?.({ isTold: true });
    expect(yield* Fiber.join(loading)).toMatchObject({
      _tag: "Unreachable",
      message: "Is Clanki running?",
    });
    server.answer(FILMS, data(["Amélie"]));
    expect(yield* loadFilms).toStrictEqual(["Amélie"]);
    expect(relay.breaks).toHaveLength(2);
  }).pipe(Effect.provide(services));
});

it.effect("notices a tunnel that died in silence before it is used again", () => {
  const server = fakeServer();
  const { relay, services } = fakeRelay(server);
  return Effect.gen(function* () {
    server.answer(FILMS, data(["Amélie"]));
    yield* loadFilms;
    yield* TestClock.adjust("1 minute");
    yield* loadFilms;
    expect(relay.breaks).toHaveLength(1);

    relay.breaks[0]?.({ isTold: false });
    yield* TestClock.adjust("1 minute");
    const loading = yield* Effect.forkChild(Effect.all([loadFilms, loadFilms], { concurrency: 2 }));
    yield* settle;
    yield* TestClock.adjust("2 seconds");
    expect(yield* Fiber.join(loading)).toStrictEqual([["Amélie"], ["Amélie"]]);
    expect(relay.breaks).toHaveLength(2);
  }).pipe(Effect.provide(services));
});

it.effect("keeps the session when the relay refuses this device, and tries again", () => {
  const server = fakeServer();
  const { relay, services } = fakeRelay(server);
  relay.refuses = true;
  return Effect.gen(function* () {
    server.answer(FILMS, data(["Amélie"]));
    const error = yield* Effect.flip(loadFilms);
    const session = yield* Session;
    expect(error).toMatchObject({ _tag: "Refused", code: "relay_refused" });
    expect(session.hasEnded()).toBe(false);
    relay.refuses = false;
    expect(yield* loadFilms).toStrictEqual(["Amélie"]);
  }).pipe(Effect.provide(services));
});

it.effect("ends the session of a guest when the relay refuses them", () => {
  const { relay, services } = fakeRelay(fakeServer(), "Home");
  relay.refuses = true;
  return Effect.gen(function* () {
    expect(yield* Effect.flip(loadFilms)).toMatchObject({ _tag: "SessionEnded" });
    expect((yield* Session).hasEnded()).toBe(true);
    expect(forget).toHaveBeenCalledWith("refused");
  }).pipe(Effect.provide(services));
});

it.effect("lets a guest leave while the computer of the owner is off", () => {
  const { services } = fakeRelay(fakeServer(), "Home");
  return Effect.gen(function* () {
    yield* leaveSpace;
    expect((yield* Session).hasEnded()).toBe(true);
    expect(forget).toHaveBeenCalledWith("signed-out");
  }).pipe(Effect.provide(services));
});
