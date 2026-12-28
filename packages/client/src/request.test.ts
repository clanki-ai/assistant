import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";
import { afterEach, vi } from "vite-plus/test";

import { defineApi, endpoint, noContent, readEndpoint } from "@clanki/contracts/api/contract";

import { API_VERSION, API_VERSION_HEADER } from "@clanki/contracts/api/schemas";

import { openSession } from "./data/session.ts";
import { allowTime, request } from "./request.ts";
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
  GET: readEndpoint({
    data: Schema.Array(Schema.Struct({ seenAt: Schema.DateFromString })),
    topics: "none",
  }),
  DELETE: endpoint({ data: noContent }),
});
const gone = { _tag: "Unreachable", message: "Is Clanki running?" };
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
    ["a proxy that finds no server", () => new Response("<h1>", { status: 502 }), gone],
    ["portless that finds no server", () => Response.json({ error: "" }, { status: 404 }), gone],
    ["no server", null, gone],
  ] as const)("fails with %s", ([, answer, expected]) =>
    Effect.gen(function* () {
      fakeServer().answer("GET /api/films", answer);
      expect(yield* Effect.flip(loadFilms)).toMatchObject(expected);
    }).pipe(Effect.provide(services)),
  );

  it.effect("ends the session when the server no longer knows it", () =>
    Effect.gen(function* () {
      fakeServer().answer("GET /api/films", refusal("unauthorized", 401));
      const error = yield* Effect.flip(loadFilms);
      const session = yield* Session;
      expect(error).toMatchObject({ _tag: "SessionEnded" });
      expect(session.hasEnded()).toBe(true);
      expect(forget).toHaveBeenCalledOnce();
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

  it.effect("knows which side to update, until both have the same version", () =>
    Effect.gen(function* () {
      const server = fakeServer();
      const session = yield* Session;
      const loadFrom = (init: ResponseInit) => {
        server.answer("GET /api/films", () => Response.json({ data: [] }, init));
        return Effect.map(Effect.exit(loadFilms), session.olderSide);
      };
      const withVersion = (version: number, status = 200) =>
        loadFrom({ status, headers: { [API_VERSION_HEADER]: String(version) } });

      expect(yield* withVersion(API_VERSION - 1)).toBe("server");
      expect(yield* withVersion(API_VERSION)).toBeNull();
      // Such as an address that an older app asks for, and that the server no longer has.
      expect(yield* withVersion(API_VERSION + 1, 404)).toBe("app");
      // A proxy, which does not know.
      expect(yield* loadFrom({ status: 502 })).toBe("app");
      // A server from before it said its version.
      expect(yield* loadFrom({})).toBe("server");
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
