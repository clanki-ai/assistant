import { expect, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";
import { afterEach, beforeEach, vi } from "vite-plus/test";

import { Db } from "@clanki/db/service";
import { openTestDatabase } from "@clanki/db/testing";

import { SessionEnds } from "./session-end.ts";
import {
  createSession,
  deleteAllSessions,
  deleteDeviceSession,
  deleteSession,
  findSession,
  listSessions,
  whileSessionLasts,
} from "./sessions.ts";

const services = Layer.merge(Db.layer, SessionEnds.layer);

let database: Awaited<ReturnType<typeof openTestDatabase>>;
beforeEach(async () => {
  database = await openTestDatabase();
});
afterEach(() => database.dispose());

const openSession = Effect.gen(function* () {
  const token = yield* createSession("browser");
  return { token, id: (yield* findSession(token, "cookie"))?.id ?? "" };
});

it.effect("refuses a session from the moment that it was not used for 30 days", () =>
  Effect.gen(function* () {
    const { token } = yield* openSession;

    yield* TestClock.adjust("29 days");
    expect(yield* findSession(token, "cookie")).toMatchObject({ kind: "browser" });
    yield* TestClock.adjust("29 days");
    expect(yield* findSession(token, "cookie")).toMatchObject({ kind: "browser" });
    yield* TestClock.adjust("30 days");
    expect(yield* findSession(token, "cookie")).toBeNull();
    expect(yield* listSessions).toStrictEqual([]);
  }).pipe(Effect.provide(services)),
);

it.effect("refuses a token that only names a session", () =>
  Effect.gen(function* () {
    const { token, id } = yield* openSession;
    const other = yield* createSession("browser");

    expect(yield* findSession(`${id}.${other.split(".")[1]}`, "cookie")).toBeNull();
    expect(yield* findSession(token, "cookie")).toMatchObject({ id });
  }).pipe(Effect.provide(services)),
);

it.effect("stops what a session has open however it is removed", () =>
  Effect.gen(function* () {
    for (const remove of [deleteSession, deleteDeviceSession, () => deleteAllSessions]) {
      const { id } = yield* openSession;
      const hasStarted: Deferred.Deferred<void> = Deferred.makeUnsafe();
      const stop = vi.fn<() => void>();
      const work = Effect.andThen(Deferred.succeed(hasStarted, undefined), Effect.never).pipe(
        Effect.onInterrupt(() => Effect.sync(stop)),
      );

      const open = yield* Effect.forkChild(whileSessionLasts(id, work));
      yield* Deferred.await(hasStarted);
      expect(stop).not.toHaveBeenCalled();
      yield* remove(id);
      yield* Fiber.join(open);
      expect(stop).toHaveBeenCalledOnce();
    }
  }).pipe(Effect.provide(services)),
);

it.effect("starts nothing for a session that has ended", () =>
  Effect.gen(function* () {
    const { id } = yield* openSession;
    yield* deleteSession(id);
    const work = vi.fn<() => void>();

    yield* whileSessionLasts(id, Effect.sync(work));
    expect(work).not.toHaveBeenCalled();
  }).pipe(Effect.provide(services)),
);
