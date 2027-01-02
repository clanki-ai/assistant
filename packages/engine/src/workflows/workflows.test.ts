import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";

import { expect, it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Latch from "effect/Latch";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";
import { afterEach, beforeEach, vi } from "vite-plus/test";

import type { ReportError } from "@clanki/contracts/errors";
import { workflowRequests } from "@clanki/db/schema";
import { Db, query } from "@clanki/db/service";
import { openLibraryDatabase } from "@clanki/db/startup";
import { setUpTestDatabase } from "@clanki/db/testing";

import { type JobError, NonRetryableJobError } from "../jobs/types.ts";
import { defineJob, requestJob, runJob, Workflows } from "./index.ts";

const greet = defineJob({ name: "greet", payload: Schema.Struct({ name: Schema.String }) });
type Greet = (payload: { name: string }) => Effect.Effect<void, JobError>;
type Options = Parameters<typeof requestJob>[3];

class NotYet extends Error {
  readonly _tag = "NotYet";
}

// Later than the real time at which `requestJob()` makes a job due. The ids of Effect end in 2094.
const NOW = Date.parse("2050-01-01T00:00:00Z");

const database = setUpTestDatabase();
const onError = vi.fn<ReportError>();
const getFile = () => join(database.directory, "workflows.db");

beforeEach(() => {
  onError.mockClear();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

const makeEngine = (handle: Greet) =>
  Layer.build(
    Workflows.layer({
      workflows: [runJob(greet, handle)],
      getFile,
      onError,
      endLimit: "5 seconds",
    }),
  ).pipe(Effect.map((services) => Context.get(services, Workflows)));
const startEngine = (handle: Greet) => Effect.tap(makeEngine(handle), ({ start }) => start);

const request = (name: string, options?: Options) =>
  query((db) => requestJob(db, greet, { name }, options));
const waiting = query((db) => db.$count(workflowRequests));

const inEngineFile = (statement: string) =>
  Effect.promise(async () => {
    const client = await openLibraryDatabase(getFile());
    try {
      return (await client.execute(statement)).rows;
    } finally {
      client.close();
    }
  });
/** What is left of runs, in the tables of Effect and in ours. */
const stored = inEngineFile(`
  SELECT 1 FROM cluster_messages UNION ALL SELECT 1 FROM cluster_replies
  UNION ALL SELECT 1 FROM clanki_begun_steps UNION ALL SELECT 1 FROM clanki_ended_runs`);

/** The databases answer outside of the test clock. */
const pass = Effect.andThen(
  TestClock.adjust("1 second"),
  Effect.promise(() => setImmediate()),
);
const passUntil = Effect.fnUntraced(function* (isReached: () => boolean) {
  while (!isReached()) {
    yield* pass;
  }
});
const untilNothingIsStored = Effect.gen(function* () {
  while ((yield* stored).length > 0) {
    yield* pass;
  }
});

const run = <A, E, R>(test: Effect.Effect<A, E, R>) =>
  Effect.andThen(TestClock.setTime(NOW), test).pipe(Effect.provide(Db.layer));

it.effect("starts a request once and forgets it, in a file that only its owner can read", () =>
  run(
    Effect.gen(function* () {
      const names: string[] = [];
      const finish = yield* Latch.make();
      yield* request("Ada", { key: "1" });
      yield* request("Ada, again", { key: "1" });
      const { start, isRunning } = yield* makeEngine(({ name }) => {
        names.push(name);
        return finish.await;
      });
      expect(existsSync(getFile())).toBe(false);

      yield* start;
      yield* passUntil(() => names.length > 0);
      expect(yield* isRunning).toBe(true);
      expect(statSync(getFile()).mode & 0o777).toBe(0o600);
      // As after a crash before the request was deleted.
      yield* request("Ada", { key: "1" });
      yield* pass;
      yield* pass;
      expect(yield* waiting).toBe(0);
      yield* finish.open;
      yield* untilNothingIsStored;

      expect(names).toStrictEqual(["Ada"]);
      expect(yield* isRunning).toBe(false);
      expect(onError).not.toHaveBeenCalled();
    }),
  ),
);

it.effect("tries again what fails, each time later, and reports it once when it gives up", () =>
  run(
    Effect.gen(function* () {
      const startedAt: number[] = [];
      const error = new NotYet("broken");
      yield* request("Ada");
      yield* startEngine(
        Effect.fnUntraced(function* () {
          startedAt.push(yield* Clock.currentTimeMillis);
          return yield* startedAt.length === 1
            ? Effect.die(new Error("a bug"))
            : Effect.fail(error);
        }),
      );

      yield* passUntil(() => startedAt.length === 3);
      // In place of two more hours, in which the engine looks for work every second.
      yield* inEngineFile("UPDATE clanki_begun_steps SET times = 5");
      yield* passUntil(() => onError.mock.calls.length > 0);
      yield* untilNothingIsStored;
      expect(startedAt).toHaveLength(4);
      const waits = startedAt.slice(1).map((at, index) => at - (startedAt[index] ?? 0));
      expect(waits).toStrictEqual(waits.toSorted((a, b) => a - b));
      expect(onError).toHaveBeenCalledExactlyOnceWith(
        error,
        expect.objectContaining({ jobType: "greet", attempts: 6 }),
      );
    }),
  ),
);

it.effect("does not try again when that is pointless", () =>
  run(
    Effect.gen(function* () {
      const handle = vi.fn<Greet>(() => Effect.fail(new NonRetryableJobError("no key")));
      yield* request("Ada");
      yield* query((db) =>
        db.insert(workflowRequests).values({
          workflow: greet.name,
          key: "of an older version",
          payload: "{}",
          runAt: new Date(0),
        }),
      );
      yield* startEngine(handle);

      yield* passUntil(() => onError.mock.calls.length === 2);
      yield* untilNothingIsStored;
      expect(handle).toHaveBeenCalledOnce();
      expect(onError.mock.calls.map(([error]) => String(error)).toSorted()).toStrictEqual([
        expect.stringContaining('Invalid payload for job "greet"'),
        expect.stringContaining("no key"),
      ]);
    }),
  ),
);

it.effect("goes on after a normal stop, but not with what stopped the process every time", () =>
  run(
    Effect.gen(function* () {
      const handle = vi.fn<Greet>(() => Effect.never);
      yield* request("Ada");
      const { start, stop } = yield* startEngine(handle);
      const begun = inEngineFile("SELECT times FROM clanki_begun_steps");

      yield* passUntil(() => handle.mock.calls.length === 1);
      yield* stop(0);
      expect(yield* begun).toMatchObject([{ times: 0 }]);
      yield* start;
      yield* passUntil(() => handle.mock.calls.length === 2);
      yield* stop(0);

      yield* inEngineFile("UPDATE clanki_begun_steps SET times = 6");
      yield* start;
      yield* passUntil(() => onError.mock.calls.length > 0);
      yield* untilNothingIsStored;
      expect(handle).toHaveBeenCalledTimes(2);
      expect(String(onError.mock.calls[0]?.[0])).toContain("stopped every time");
    }),
  ),
);

it.effect("runs eight at once, and only one of each queue", () =>
  run(
    Effect.gen(function* () {
      const running = new Set<string>();
      const ended: string[] = [];
      const next = yield* Latch.make();
      const handle: Greet = ({ name }) =>
        Effect.acquireUseRelease(
          Effect.sync(() => running.add(name)),
          () => next.await,
          () =>
            Effect.sync(() => {
              running.delete(name);
              ended.push(name);
            }),
        );
      const inQueue = ["a", "b", "c"];
      yield* Effect.forEach(inQueue, (name) => request(name, { queue: "one" }));
      yield* startEngine(handle);
      yield* passUntil(() => running.size > 0);
      yield* pass;
      expect(running.size).toBe(1);

      yield* Effect.forEach(
        Array.from({ length: 9 }, (_, index) => String(index)),
        (name) => request(name),
      );
      yield* passUntil(() => running.size >= 8);
      yield* pass;
      expect(running.size).toBe(8);
      expect(inQueue.filter((name) => running.has(name))).toHaveLength(1);

      yield* next.open;
      yield* passUntil(() => ended.length === 12);
    }),
  ),
);

it.effect("leaves a request alone until its time, so that it can be cancelled", () =>
  run(
    Effect.gen(function* () {
      const names: string[] = [];
      const runAt = new Date(NOW + 60_000);
      yield* request("Ada", { runAt });
      yield* request("Grace", { key: "cancelled", runAt });
      yield* startEngine(({ name }) => Effect.sync(() => void names.push(name)));
      yield* Effect.repeat(pass, { times: 50 });
      expect(names).toStrictEqual([]);

      yield* query((db) =>
        db.delete(workflowRequests).where(eq(workflowRequests.key, "cancelled")),
      );
      yield* passUntil(() => names.length > 0);
      yield* untilNothingIsStored;
      expect(names).toStrictEqual(["Ada"]);
    }),
  ),
);

it.effect("stops without work that does not end, and starts it again only after it did", () =>
  run(
    Effect.gen(function* () {
      const finish = yield* Latch.make();
      const handle = vi.fn<Greet>(() => Effect.uninterruptible(finish.await));
      yield* request("Ada");
      const { start, stop } = yield* startEngine(handle);
      yield* passUntil(() => handle.mock.calls.length === 1);

      const since = yield* Clock.currentTimeMillis;
      const stopping = yield* Effect.forkChild(stop("5 seconds"));
      yield* passUntil(() => stopping.pollUnsafe() !== undefined);
      expect((yield* Clock.currentTimeMillis) - since).toBeLessThanOrEqual(11_000);

      yield* start;
      yield* Effect.repeat(pass, { times: 20 });
      expect(handle).toHaveBeenCalledOnce();
      yield* finish.open;
      yield* untilNothingIsStored;
      expect(onError).not.toHaveBeenCalled();
    }),
  ),
);
