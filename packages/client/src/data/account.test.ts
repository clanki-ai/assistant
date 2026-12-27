import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";
import { afterEach, vi } from "vite-plus/test";

import { data, fakeServer, open, refusal, services, settle } from "../testing/server.ts";
import {
  connectQuery,
  devicesQuery,
  disconnectFromAccount,
  newDevicesQuery,
  phoneAccessQuery,
  removeDevice,
  savePhoneAddress,
  signInToConnect,
  switchConnect,
  switchTailscale,
  tailscaleQuery,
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

it.effect("puts a phone on the list that connects while a screen waits for it", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer(DEVICES, data([]));
    const devices = yield* open(devicesQuery());
    server.answer(DEVICES, data([makeDevice("1")]));
    yield* open(newDevicesQuery());
    expect(devices.read().data).toMatchObject([{ id: "1" }]);
  }).pipe(Effect.provide(services)),
);

it.effect("shows the address as the server saved it", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    const saved = { address: "https://mac.example.ts.net", port: 3000 };
    server.answer("GET /api/phone-address", data({ address: null, port: 3000 }));
    server.answer("PUT /api/phone-address", data(saved));
    const access = yield* open(phoneAccessQuery());
    yield* savePhoneAddress("mac.example.ts.net/");
    expect(access.read().data).toStrictEqual(saved);
  }).pipe(Effect.provide(services)),
);

it.effect("shows what turning the Tailscale switch did, also to the address for phones", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    const address = "https://mac.example.ts.net";
    server.answer("GET /api/phone-address", data({ address: null, port: 3000 }));
    server.answer("GET /api/tailscale", data({ isOn: false, address: null, problem: null }));
    server.answer("PUT /api/tailscale", data({ isOn: true, address, problem: null }));
    const access = yield* open(phoneAccessQuery());
    const tailscale = yield* open(tailscaleQuery());
    server.answer("GET /api/phone-address", data({ address, port: 3000 }));
    yield* switchTailscale(true);
    yield* settle;
    expect(tailscale.read().data).toMatchObject({ isOn: true, address });
    expect(access.read().data).toMatchObject({ address });
  }).pipe(Effect.provide(services)),
);

it.effect("follows whether the server reaches the relay once Connect is on", () =>
  Effect.gen(function* () {
    const server = fakeServer();
    server.answer("GET /api/connect", data(connectState({})));
    server.answer("PUT /api/connect", data(connectState({ isOn: true })));
    const connect = yield* open(connectQuery());
    server.answer("GET /api/connect", data(connectState({ isOn: true, isConnected: true })));
    yield* switchConnect(true);
    expect(connect.read().data).toMatchObject({ isOn: true, isConnected: false });
    yield* TestClock.adjust("2 seconds");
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
