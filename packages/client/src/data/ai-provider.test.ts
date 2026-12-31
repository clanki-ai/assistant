import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as TestClock from "effect/testing/TestClock";
import { afterEach, vi } from "vite-plus/test";

import { data, fakeServer, open, refusal, services, settle } from "../testing/server.ts";
import {
  aiSettingsQuery,
  connectAi,
  keepWaitingForSignIn,
  providersQuery,
  setUpProvider,
  startSignIn,
  waitForSignIn,
} from "./ai-provider.ts";

const provider = {
  name: "acme",
  displayName: "Acme",
  status: { state: "signed-out", message: "Not signed in" },
  sharesSignIn: false,
  fileTypes: [],
  signInMethods: [],
  signIn: null,
};
const signIn = { url: "https://example.com/sign-in", needsCode: true, localUrl: null };

afterEach(() => {
  vi.unstubAllGlobals();
});

it.effect("shows the providers of a server that is too old to take files", () =>
  Effect.gen(function* () {
    const { fileTypes: _, ...oldProvider } = provider;
    fakeServer().answer("GET /api/ai-provider", data([oldProvider]));
    const providers = yield* open(providersQuery());
    expect(providers.read().data).toMatchObject([{ name: "acme", fileTypes: [] }]);
  }).pipe(Effect.provide(services)),
);

it.effect("keeps a sign-in for a screen that opens again, until it is over", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer("GET /api/ai-provider", data([provider]));
    server.answer("POST /api/ai-provider/acme/sign-in", data(signIn));
    const first = yield* open(providersQuery());
    yield* startSignIn({ provider: "acme", method: null });
    first.close();
    const second = yield* open(providersQuery());
    expect(second.read().data).toMatchObject([{ signIn }]);

    server.answer("GET /api/ai-provider/acme/sign-in", refusal("no_sign_in", 409));
    yield* Effect.flip(waitForSignIn("acme"));
    yield* settle;
    expect(second.read().data).toMatchObject([{ signIn: null }]);
  }).pipe(Effect.provide(services)),
);

it.effect("keeps waiting for a sign-in while the phone is in another app", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    const waiting = yield* Effect.forkChild(keepWaitingForSignIn("acme"));
    yield* settle;
    server.answer("GET /api/ai-provider/acme/sign-in", data({ signedIn: true }));
    yield* TestClock.adjust("2 seconds");
    yield* Fiber.join(waiting);
    expect(server.requests).toHaveLength(2);
  }).pipe(Effect.provide(services)),
);

it.effect("has a model for new threads once a sign-in is over", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer("GET /api/ai-settings", data({ chat: null }));
    const settings = yield* open(aiSettingsQuery());

    const chat = { provider: "acme", model: null };
    server.answer("GET /api/ai-settings", data({ chat }));
    server.answer("GET /api/ai-provider/acme/sign-in", data({ signedIn: true }));
    yield* waitForSignIn("acme");
    yield* settle;
    expect(settings.read().data).toStrictEqual({ chat });
  }).pipe(Effect.provide(services)),
);

it.effect("takes the AI that the user connects for new threads, once it answers", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer("GET /api/ai-settings", data({ chat: { provider: "other", model: "big" } }));
    const problem = { code: "no_answer", message: "Try again." };
    server.answer("POST /api/ai-provider/acme/check", data({ problem }));
    const settings = yield* open(aiSettingsQuery());
    expect(yield* connectAi("acme")).toStrictEqual(problem);
    expect(settings.read().data?.chat?.provider).toBe("other");

    const chat = { provider: "acme", model: null };
    server.answer("POST /api/ai-provider/acme/check", data({ problem: null }));
    server.answer("PATCH /api/ai-settings", data({ chat }));
    expect(yield* connectAi("acme")).toBeNull();
    expect(settings.read().data).toStrictEqual({ chat });
  }).pipe(Effect.provide(services)),
);

it.effect("goes on with the sign-in once the program of an AI is installed", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    const missing = { state: "unavailable", message: "Missing", setup: "install" };
    server.answer("GET /api/ai-provider", data([{ ...provider, status: missing }]));
    server.answer("POST /api/ai-provider/acme/install", data({ started: true }));
    const providers = yield* open(providersQuery());
    const settingUp = yield* Effect.forkChild(setUpProvider("acme"));
    yield* settle;
    expect(providers.read().data).toMatchObject([{ install: { state: "running" } }]);

    server.answer("GET /api/ai-provider", data([provider]));
    server.answer("POST /api/ai-provider/acme/sign-in", data(signIn));
    server.answer("GET /api/ai-provider/acme/install", data({ installed: true }));
    yield* TestClock.adjust("2 seconds");
    expect(yield* Fiber.join(settingUp)).toStrictEqual(signIn);
    expect(providers.read().data).toMatchObject([{ install: null, signIn }]);
  }).pipe(Effect.provide(services)),
);

it.effect("asks for no sign-in after an update of an AI that is signed in", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer("POST /api/ai-provider/acme/install", data({ started: true }));
    server.answer("GET /api/ai-provider/acme/install", data({ installed: true }));
    server.answer("GET /api/ai-provider", data([{ ...provider, status: { state: "ready" } }]));
    expect(yield* setUpProvider("acme")).toBeNull();
  }).pipe(Effect.provide(services)),
);
