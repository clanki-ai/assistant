import { setImmediate } from "node:timers/promises";

import { expect, it } from "@effect/vitest";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";
import { beforeEach, vi } from "vite-plus/test";

import type { DesktopUpdate } from "@clanki/contracts/api/desktop-update";
import { Db } from "@clanki/db/service";
import { setUpTestDatabase } from "@clanki/db/testing";
import { JobRunner } from "@clanki/engine/jobs";
import { chatsLayer } from "#/lib/chats/index.ts";

import { AutomaticUpdates, startAutomaticUpdates } from "./automatic-updates.ts";

let update: DesktopUpdate;
let isBusy: boolean;
const install = vi.fn<() => void>();
vi.mock(import("#/config/index.ts"), async (importOriginal) => {
  const original = await importOriginal();
  const config = original.parseConfig({ CLANKI_HOME: "/nonexistent" });
  return { ...original, getConfig: () => ({ ...config, isInstalled: true }) };
});
vi.mock(import("./desktop-update.ts"), async (importOriginal) => ({
  ...(await importOriginal()),
  runDesktopUpdate: (action) =>
    Effect.sync(() => {
      if (action === "install") {
        install();
      }
      return update;
    }),
}));

setUpTestDatabase();
beforeEach(() => {
  install.mockReset();
  vi.spyOn(console, "info").mockImplementation(() => {});
  isBusy = false;
  update = { current: "1.0.0", version: "1.1.0", notes: null, isAutomatic: true };
});

const services = Layer.mergeAll(
  AutomaticUpdates.layer,
  Db.layer,
  chatsLayer,
  Layer.succeed(JobRunner, {
    start: Effect.void,
    stop: () => Effect.void,
    hasRunningJobs: Effect.sync(() => isBusy),
  }),
);

/** In the time zone of this computer. */
const startAt = (hour: number) =>
  Effect.andThen(TestClock.setTime(new Date(2026, 0, 2, hour).getTime()), startAutomaticUpdates);

const wait = (duration: Duration.Input) =>
  Effect.gen(function* () {
    yield* TestClock.adjust(duration);
    // The database answers outside of the test clock.
    yield* Effect.promise(() => setImmediate());
  });

it.effect("installs a new version at night, and not before", () =>
  Effect.gen(function* () {
    yield* startAt(1);
    yield* wait("110 minutes");
    expect(install).not.toHaveBeenCalled();
    yield* wait("10 minutes");
    expect(install).toHaveBeenCalledOnce();
  }).pipe(Effect.provide(services)),
);

it.effect("waits until nothing is busy", () =>
  Effect.gen(function* () {
    isBusy = true;
    yield* startAt(3);
    yield* wait("10 minutes");
    expect(install).not.toHaveBeenCalled();
    isBusy = false;
    yield* wait("10 minutes");
    expect(install).toHaveBeenCalledOnce();
  }).pipe(Effect.provide(services)),
);

it.effect("tries each version once, because one that failed is still there the next time", () =>
  Effect.gen(function* () {
    yield* startAt(3);
    yield* wait("30 minutes");
    expect(install).toHaveBeenCalledOnce();
    update = { ...update, version: "1.2.0", hasFailed: true };
    yield* wait("10 minutes");
    expect(install).toHaveBeenCalledTimes(2);
  }).pipe(Effect.provide(services)),
);

it.effect("installs nothing when the user turned it off", () =>
  Effect.gen(function* () {
    update = { ...update, isAutomatic: false };
    yield* startAt(3);
    yield* wait("1 hour");
    expect(install).not.toHaveBeenCalled();
  }).pipe(Effect.provide(services)),
);
