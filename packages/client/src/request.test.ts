import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";
import { afterEach, vi } from "vite-plus/test";

import { defineApi, endpoint, noContent } from "@clanki/contracts/api/contract";

import { openSession } from "./data/session.ts";
import { allowTime, request } from "./request.ts";
import { SavedAnswers } from "./saved.ts";
import { Session } from "./session.ts";
import {
  data,
  fakeServer,
  forget,
  lateAnswer,
  refusal,
  services,
  servicesFor,
  settle,
} from "./testing/server.ts";

const filmsApi = defineApi("/api/films", {
  GET: endpoint({ data: Schema.Array(Schema.Struct({ seenAt: Schema.DateFromString })) }),
  DELETE: endpoint({ data: noContent }),
});
const loadFilms = request(filmsApi, "GET");

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("request", () => {
  it.effect("gives the data of an answer, also when there is nothing to tell", () =>
    Effect.gen(function* () {
      const server = fakeServer();
      server.answer("GET /api/films", data([{ seenAt: "2026-01-02T00:00:00.000Z" }]));
      server.answer("DELETE /api/films", () => new Response(null, { status: 204 }));
      expect(yield* loadFilms).toStrictEqual([{ seenAt: new Date("2026-01-02") }]);
      expect(yield* request(filmsApi, "DELETE")).toBeUndefined();
    }).pipe(Effect.provide(services)),
  );

  it.effect.each([
    ["what the server says", refusal("gone", 404), { _tag: "Refused", code: "gone" }],
    ["data of another shape", data([{ seenAt: 1 }]), { _tag: "Unreadable" }],
    ["an error of a proxy", () => new Response("<h1>", { status: 502 }), { _tag: "Unreadable" }],
    ["no server", null, { _tag: "Unreachable", message: "Is Clanki running?" }],
  ] as const)("fails with %s", ([, answer, expected]) =>
    Effect.gen(function* () {
      fakeServer().answer("GET /api/films", answer);
      expect(yield* Effect.flip(loadFilms)).toMatchObject(expected);
    }).pipe(Effect.provide(services)),
  );

  it.effect("ends the session and what was saved when the server no longer knows it", () =>
    Effect.gen(function* () {
      const clear = vi.fn<() => void>();
      fakeServer().answer("GET /api/films", refusal("unauthorized", 401));
      const error = yield* loadFilms.pipe(
        Effect.flip,
        Effect.provideService(SavedAnswers, {
          read: () => Effect.void,
          write: () => Effect.void,
          clear: Effect.sync(clear),
        }),
      );
      const session = yield* Session;
      expect(error).toMatchObject({ _tag: "SessionEnded" });
      expect(session.hasEnded()).toBe(true);
      expect(forget).toHaveBeenCalledOnce();
      expect(clear).toHaveBeenCalledOnce();
    }).pipe(Effect.provide(services)),
  );

  it.effect("keeps the session when only a link is refused", () =>
    Effect.gen(function* () {
      fakeServer().answer("POST /api/session", refusal("unauthorized", 401));
      const error = yield* Effect.flip(openSession({ link: "used" }));
      const session = yield* Session;
      expect(error).toMatchObject({ _tag: "Refused", message: "The server says why" });
      expect(session.hasEnded()).toBe(false);
    }).pipe(Effect.provide(services)),
  );

  it.effect("sends a token only to its own server, and no cookies with it", () =>
    Effect.gen(function* () {
      const server = fakeServer();
      server.answer("GET https://mac.example/api/films", data([]));
      yield* loadFilms;
      expect(server.fetch.mock.lastCall?.[1]).toMatchObject({
        redirect: "error",
        credentials: "omit",
        headers: { authorization: "Bearer a.b" },
      });
    }).pipe(
      Effect.provide(servicesFor({ type: "token", origin: "https://mac.example", token: "a.b" })),
    ),
  );

  it.effect("gives up on a silent server after the time that the app allows", () =>
    Effect.gen(function* () {
      const server = fakeServer();
      server.answer("GET https://mac.example/api/films", lateAnswer().answer);
      const usual = yield* Effect.forkChild(Effect.flip(loadFilms));
      const slow = yield* Effect.forkChild(Effect.flip(loadFilms.pipe(allowTime("1 minute"))));
      yield* settle;
      yield* TestClock.adjust("10 seconds");
      expect(yield* Fiber.join(usual)).toMatchObject({ _tag: "Unreachable" });
      expect(slow.pollUnsafe()).toBeUndefined();
      yield* TestClock.adjust("50 seconds");
      expect(yield* Fiber.join(slow)).toMatchObject({ _tag: "Unreachable" });
    }).pipe(
      Effect.provide(servicesFor({ type: "token", origin: "https://mac.example", token: "a.b" })),
    ),
  );

  it.effect("aborts the request when it is interrupted", () =>
    Effect.gen(function* () {
      let signal: AbortSignal | null | undefined;
      fakeServer().answer("GET /api/films", (init) => {
        signal = init.signal;
        return lateAnswer().answer();
      });
      const loading = yield* Effect.forkChild(loadFilms);
      yield* settle;
      yield* Fiber.interrupt(loading);
      expect(signal?.aborted).toBe(true);
    }).pipe(Effect.provide(services)),
  );
});
