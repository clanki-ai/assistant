import { expect, it } from "@effect/vitest";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as TestClock from "effect/testing/TestClock";
import { afterEach, vi } from "vite-plus/test";

import { topics } from "@clanki/contracts/topics";

import {
  data,
  eventStream,
  fakeServer,
  open,
  refusal,
  services,
  settle,
} from "../testing/server.ts";
import {
  connectQuery,
  desktopUpdateQuery,
  devicesQuery,
  disconnectFromAccount,
  diskSpaceQuery,
  lookForUpdateQuery,
  removeDevice,
  signInToConnect,
  switchConnect,
  switchTailscale,
  tailscaleQuery,
  updateComputer,
} from "./account.ts";

const DEVICES = "GET /api/devices";
const makeDevice = (id: string) => ({
  id,
  kind: "browser",
  device: "Safari on iPhone",
  createdAt: "2026-01-01T10:00:00.000Z",
  lastUsedAt: "2026-01-02T10:00:00.000Z",
  isCurrent: false,
});

const connectState = (state: object) => ({
  isOn: false,
  isConnected: false,
  account: null,
  signIn: null,
  ...state,
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it.effect("takes a removed device off the list", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer(DEVICES, data([makeDevice("1"), makeDevice("2")]));
    server.answer("DELETE /api/devices/1", data(null));
    const devices = yield* open(devicesQuery());
    server.answer(DEVICES, data([makeDevice("2")]));
    yield* removeDevice("1");
    expect(devices.read().data).toMatchObject([{ id: "2" }]);
    yield* settle;
    expect(devices.read()).toMatchObject({ data: [{ id: "2" }], error: null });
  }).pipe(Effect.provide(services)),
);

it.effect("takes a device off the list that was gone already", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer(DEVICES, data([makeDevice("1")]));
    server.answer("DELETE /api/devices/1", refusal("not_found", 404));
    const devices = yield* open(devicesQuery());
    server.answer(DEVICES, data([]));
    const error = yield* Effect.flip(removeDevice("1"));
    yield* settle;
    expect(error).toMatchObject({ code: "not_found" });
    expect(devices.read().data).toStrictEqual([]);
  }).pipe(Effect.provide(services)),
);

it.effect("has no disk space of a server that is too old to tell", () =>
  Effect.gen(function* () {
    fakeServer().answer("GET /api/disk-space", refusal("not_found", 404));
    const space = yield* open(diskSpaceQuery());
    expect(space.read()).toMatchObject({ data: null, error: null });
  }).pipe(Effect.provide(services)),
);

it.effect("shows what turning the Tailscale switch did", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    const address = "https://mac.example.ts.net";
    server.answer("GET /api/tailscale", data({ isOn: false, address: null, problem: null }));
    server.answer("PUT /api/tailscale", data({ isOn: true, address, problem: null }));
    const tailscale = yield* open(tailscaleQuery());
    yield* switchTailscale(true);
    yield* settle;
    expect(tailscale.read().data).toMatchObject({ isOn: true, address });
  }).pipe(Effect.provide(services)),
);

it.effect("hears that the server reaches the relay after Connect was turned on here", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    const changes = eventStream();
    server.answer("GET /api/changes", changes.answer);
    server.answer("GET /api/connect", data(connectState({})));
    server.answer("PUT /api/connect", data(connectState({ isOn: true })));
    const connect = yield* open(connectQuery());
    changes.send({ type: "following" });
    yield* settle;
    yield* TestClock.adjust("1 second");
    yield* settle;
    server.answer("GET /api/connect", data(connectState({ isOn: true, isConnected: true })));
    yield* switchConnect(true);
    expect(connect.read().data).toMatchObject({ isOn: true, isConnected: false });
    changes.send({ type: "changed", topics: [topics.connect] });
    yield* settle;
    yield* TestClock.adjust("1 second");
    yield* settle;
    expect(connect.read().data).toMatchObject({ isOn: true, isConnected: true });
  }).pipe(Effect.provide(services)),
);

it.effect("shows what a sign-in at the relay led to", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    const signIn = { url: "https://account.test/connect/1", code: "ABC-DEF" };
    const missing = connectState({ isOn: true, account: "missing" });
    server.answer("GET /api/connect", data(missing));
    server.answer("POST /api/connect/account", data({ ...missing, signIn }));
    server.answer("DELETE /api/connect/account", data(missing));
    const connect = yield* open(connectQuery());
    yield* signInToConnect;
    expect(connect.read().data).toMatchObject({ account: "missing", signIn });
    yield* disconnectFromAccount;
    expect(connect.read().data).toMatchObject({ account: "missing", signIn: null });
  }).pipe(Effect.provide(services)),
);

const UPDATE = "GET /api/desktop-update";
const downloaded = { current: "1.0.0", version: "1.1.0", notes: "Faster" };

const startUpdate = Effect.fnUntraced(function* (server: ReturnType<typeof fakeServer>) {
  server.answer(UPDATE, data(downloaded));
  server.answer("POST /api/desktop-update", data(downloaded));
  const update = yield* open(desktopUpdateQuery());
  const updating = yield* Effect.forkChild(Effect.exit(updateComputer));
  yield* settle;
  return { update, updating };
});

const wait = (duration: Duration.Input) => Effect.andThen(TestClock.adjust(duration), settle);

const LOOK = "POST /api/desktop-update/look";
const upToDate = { current: "1.0.0", version: null, notes: null };

it.effect("shows a newer version as soon as the computer has it", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer(UPDATE, data(upToDate));
    const update = yield* open(desktopUpdateQuery());
    server.answer(LOOK, data({ ...upToDate, isLooking: true }));
    server.answer(UPDATE, data({ ...upToDate, isLooking: true }));
    yield* open(lookForUpdateQuery());
    yield* wait("3 seconds");
    expect(update.read().data).toMatchObject({ version: null, isLooking: true });

    server.answer(UPDATE, data({ ...downloaded, isLooking: false }));
    yield* wait("3 seconds");
    expect(update.read().data).toMatchObject({ version: "1.1.0", isLooking: false });
  }).pipe(Effect.provide(services)),
);

it.effect("shows the version of a server that cannot look when asked", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer(UPDATE, data(upToDate));
    server.answer(LOOK, refusal("not_found", 404));
    const update = yield* open(desktopUpdateQuery());
    const look = yield* open(lookForUpdateQuery());
    yield* settle;
    expect(look.read().error).toBeNull();
    expect(update.read()).toMatchObject({ data: upToDate, error: null });
  }).pipe(Effect.provide(services)),
);

it.effect("waits until the computer is back with the new version", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    const { update, updating } = yield* startUpdate(server);
    // It still answers while it closes, then refuses, and then is gone.
    yield* wait("3 seconds");
    server.answer(UPDATE, refusal("unavailable", 503));
    yield* wait("3 seconds");
    server.answer(UPDATE, null);
    yield* wait("60 seconds");
    expect(updating.pollUnsafe()).toBeUndefined();

    server.answer(UPDATE, data({ current: "1.1.0", version: null, notes: null }));
    yield* wait("3 seconds");
    expect(yield* Fiber.join(updating)).toMatchObject({ _tag: "Success" });
    expect(update.read()).toMatchObject({ data: { current: "1.1.0" }, error: null });
  }).pipe(Effect.provide(services)),
);

it.effect("stops waiting when the computer went back to the version it had", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    const { update, updating } = yield* startUpdate(server);
    server.answer(UPDATE, null);
    yield* wait("3 seconds");
    server.answer(UPDATE, data({ ...downloaded, hasFailed: true }));
    yield* wait("3 seconds");
    expect(yield* Fiber.join(updating)).toMatchObject({ _tag: "Success" });
    expect(update.read().data).toMatchObject({ current: "1.0.0", hasFailed: true });
  }).pipe(Effect.provide(services)),
);

it.effect("says so when the computer does not come back from an update", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    const { updating } = yield* startUpdate(server);
    server.answer(UPDATE, null);
    for (let waited = 0; waited < 180; waited += 3) {
      yield* wait("3 seconds");
    }
    const error = yield* Effect.flip(Effect.flatten(Fiber.join(updating)));
    expect(error.message).toContain("has not come back yet");
  }).pipe(Effect.provide(services)),
);
