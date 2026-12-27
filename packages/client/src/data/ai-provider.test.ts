import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { afterEach, vi } from "vite-plus/test";

import { data, fakeServer, open, refusal, services, settle } from "../testing/server.ts";
import { providersQuery, startSignIn, waitForSignIn } from "./ai-provider.ts";

const provider = {
  name: "acme",
  displayName: "Acme",
  status: { state: "signed-out", message: "Not signed in" },
  sharesSignIn: false,
  signInMethods: [],
  signIn: null,
};
const signIn = { url: "https://example.com/sign-in", needsCode: true, localUrl: null };

afterEach(() => {
  vi.unstubAllGlobals();
});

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
