import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import { afterEach, vi } from "vite-plus/test";

import {
  data,
  fakeServer,
  lateAnswer,
  open,
  refusal,
  services,
  settle,
} from "../testing/server.ts";
import {
  connectGmail,
  disconnectIntegration,
  integrationsQuery,
  syncIntegration,
} from "./integrations.ts";

const LIST = "GET /api/integrations";
const input = { address: "ada@example.com", key: "abcdefghijklmnop" };
const connected = {
  id: 1,
  type: "gmail",
  status: "connected",
  address: input.address,
  lastSyncAt: null,
  lastSyncError: null,
  failedMessages: 0,
};
const disconnected = { ...connected, status: "disconnected", address: null };

afterEach(() => {
  vi.unstubAllGlobals();
});

it.effect("shows at once that Gmail is connected, and that it is disconnected", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer(LIST, data([]));
    server.answer("POST /api/integrations", data(connected));
    server.answer("DELETE /api/integrations/1", data(disconnected));
    const integrations = yield* open(integrationsQuery());
    server.answer(LIST, lateAnswer().answer);
    yield* connectGmail(input);
    expect(integrations.read().data).toStrictEqual([connected]);
    yield* disconnectIntegration(1);
    expect(integrations.read().data).toStrictEqual([disconnected]);
  }).pipe(Effect.provide(services)),
);

it.effect("asks what the server did when the user leaves while it connects", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer(LIST, data([]));
    server.answer("POST /api/integrations", lateAnswer().answer);
    const integrations = yield* open(integrationsQuery());
    const connecting = yield* Effect.forkChild(connectGmail(input));
    yield* settle;
    server.answer(LIST, data([connected]));
    yield* Fiber.interrupt(connecting);
    yield* settle;
    expect(integrations.read().data).toStrictEqual([connected]);
  }).pipe(Effect.provide(services)),
);

it.effect("shows why a sync failed", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    const failed = { ...connected, status: "error", lastSyncError: "Google refused the password" };
    server.answer(LIST, data([connected]));
    server.answer("POST /api/integrations/1/sync", refusal("mail_key_refused", 422));
    const integrations = yield* open(integrationsQuery());
    server.answer(LIST, data([failed]));
    yield* Effect.flip(syncIntegration(1));
    yield* settle;
    expect(integrations.read().data).toStrictEqual([failed]);
  }).pipe(Effect.provide(services)),
);
