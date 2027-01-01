import { inspect } from "node:util";

import { expect, it } from "@effect/vitest";
import { sql } from "drizzle-orm";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Latch from "effect/Latch";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";
import { afterEach, beforeEach, vi } from "vite-plus/test";

import type { ReportError } from "@clanki/contracts/errors";
import { jobs } from "@clanki/db/schema";
import { Db, query } from "@clanki/db/service";
import { setUpTestDatabase } from "@clanki/db/testing";

import {
  enqueueJob,
  handleJob,
  JobPostponed,
  JobRunner,
  NonRetryableJobError,
  type JobContext,
  type JobType,
} from "./index.ts";

const greet: JobType<{ name: string }> = {
  name: "greet",
  payload: Schema.Struct({ name: Schema.String }),
};

class NotYet extends Error {
  readonly _tag = "NotYet";
}

// Later than the real time at which `enqueueJob()` makes a job due.
const NOW = Date.parse("2100-01-01T00:00:00Z");
const MAX_ATTEMPTS = 6;

setUpTestDatabase();
const onError = vi.fn<ReportError>();

beforeEach(() => {
  onError.mockClear();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

type Handler = Parameters<typeof handleJob<{ name: string }, Db>>[1];

const makeRunner = (handler: Handler) =>
  Layer.build(
    JobRunner.layer({ handlers: [handleJob(greet, handler)], onError, endLimit: "5 seconds" }),
  ).pipe(Effect.map((services) => Context.get(services, JobRunner)));

const startRunner = (handler: Handler) => Effect.tap(makeRunner(handler), ({ start }) => start);

const enqueue = Effect.gen(function* () {
  yield* TestClock.setTime(NOW);
  yield* query((db) => enqueueJob(db, greet, { name: "Ada" }));
});

const storedJobs = query((db) => db.select().from(jobs));

// The database runs one statement at a time, so reading the jobs also waits for the runner.
const passTimeUntil = Effect.fnUntraced(function* (
  isReached: (rows: Array<typeof jobs.$inferSelect>) => boolean,
  beforeEachStep: Effect.Effect<unknown, never, Db> = Effect.void,
) {
  let rows = yield* storedJobs;
  while (!isReached(rows)) {
    yield* beforeEachStep;
    yield* TestClock.adjust("1 second");
    rows = yield* storedJobs;
  }
  return rows;
});
// All attempts together wait more than 5 minutes, and the clock is slow on a busy machine.
const skipDelay = query((db) => db.update(jobs).set({ runAt: new Date(NOW) }));
const untilDone = passTimeUntil((rows) => rows.length === 0);
const untilFailed = passTimeUntil((rows) => rows[0]?.status === "failed", skipDelay);

it.effect("retries a failing job, waiting longer each time", () =>
  Effect.gen(function* () {
    const startedAt: number[] = [];
    yield* enqueue;
    yield* startRunner({
      run: Effect.fnUntraced(function* () {
        startedAt.push(yield* Clock.currentTimeMillis);
        if (startedAt.length === 1) {
          return yield* Effect.fail(new NotYet());
        }
        if (startedAt.length === 2) {
          return yield* Effect.die(new Error("not yet, and not expected"));
        }
      }),
    });

    yield* untilDone;
    expect(startedAt).toHaveLength(3);
    const [first = Number.NaN, second = Number.NaN, third = Number.NaN] = startedAt;
    expect(second - first).toBeGreaterThanOrEqual(10_000);
    expect(third - second).toBeGreaterThanOrEqual(20_000);
  }).pipe(Effect.provide(Db.layer)),
);

it.effect("counts an attempt that something else interrupted as failed", () =>
  Effect.gen(function* () {
    yield* enqueue;
    yield* startRunner({ run: () => Effect.interrupt });

    expect(yield* passTimeUntil((rows) => rows[0]?.lastError !== null)).toMatchObject([
      { attempts: 1, lockedBy: null },
    ]);
  }).pipe(Effect.provide(Db.layer)),
);

it.effect("records a job that keeps failing and reports it once", () =>
  Effect.gen(function* () {
    const run = vi.fn<Handler["run"]>(() => Effect.fail(new NotYet("broken")));
    const onFailed = vi.fn<() => Effect.Effect<void>>(() => Effect.void);
    yield* enqueue;
    yield* startRunner({ run, onFailed });

    expect(yield* untilFailed).toMatchObject([
      { attempts: MAX_ATTEMPTS, lastError: "broken", lockedBy: null },
    ]);
    expect(run).toHaveBeenCalledTimes(MAX_ATTEMPTS);
    expect(onFailed).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledOnce();
  }).pipe(Effect.provide(Db.layer)),
);

it.effect("does not retry when a handler says it is pointless", () =>
  Effect.gen(function* () {
    const run = vi.fn<Handler["run"]>(() => Effect.fail(new NonRetryableJobError("no key")));
    yield* enqueue;
    yield* startRunner({ run });

    expect(yield* untilFailed).toMatchObject([{ lastError: "no key" }]);
    expect(run).toHaveBeenCalledOnce();
  }).pipe(Effect.provide(Db.layer)),
);

it.effect("stores and logs a failed statement without its values", () =>
  Effect.gen(function* () {
    yield* enqueue;
    yield* startRunner({
      run: () =>
        query((db) => db.run(sql`INSERT INTO missing VALUES (${"in-the-row"})`)).pipe(
          Effect.asVoid,
          Effect.catchDefect((cause) =>
            Effect.fail(new NotYet(`The step failed: ${String(cause)}`, { cause })),
          ),
        ),
    });

    const written = inspect(
      [yield* untilFailed, vi.mocked(console.warn).mock.calls, onError.mock.calls],
      { depth: 10, showHidden: true },
    );
    expect(written).toContain("INSERT INTO missing");
    expect(written).not.toContain("in-the-row");
  }).pipe(Effect.provide(Db.layer)),
);

it.effect("gives every checkpoint its own set of attempts", () =>
  Effect.gen(function* () {
    let calls = 0;
    yield* enqueue;
    yield* startRunner({
      run: Effect.fnUntraced(function* (_payload, { checkpoint }: JobContext) {
        calls += 1;
        if (calls === MAX_ATTEMPTS) {
          yield* checkpoint;
        }
        if (calls < 2 * MAX_ATTEMPTS - 1) {
          return yield* Effect.fail(new NotYet());
        }
      }),
    });

    yield* passTimeUntil((rows) => rows.length === 0, skipDelay);
    expect(calls).toBe(2 * MAX_ATTEMPTS - 1);
  }).pipe(Effect.provide(Db.layer)),
);

it.effect("takes over a job from a dead process only after its lease ends", () =>
  Effect.gen(function* () {
    let startedAt = 0;
    yield* enqueue;
    yield* query((db) =>
      db.update(jobs).set({ lockedBy: "dead", lockedUntil: new Date(NOW + 9_000), attempts: 1 }),
    );
    yield* startRunner({
      run: Effect.fnUntraced(function* () {
        startedAt = yield* Clock.currentTimeMillis;
      }),
    });

    yield* untilDone;
    expect(startedAt).toBeGreaterThanOrEqual(NOW + 9_000);
  }).pipe(Effect.provide(Db.layer)),
);

it.effect("gives up on a job that killed the process at every attempt", () =>
  Effect.gen(function* () {
    const run = vi.fn<Handler["run"]>(() => Effect.void);
    const onFailed = vi.fn<() => Effect.Effect<void>>(() => Effect.void);
    yield* enqueue;
    yield* query((db) =>
      db.update(jobs).set({ lockedBy: "dead", lockedUntil: new Date(0), attempts: MAX_ATTEMPTS }),
    );
    yield* startRunner({ run, onFailed });

    yield* untilFailed;
    expect(run).not.toHaveBeenCalled();
    expect(onFailed).toHaveBeenCalledOnce();
  }).pipe(Effect.provide(Db.layer)),
);

it.effect("does not start a job twice while it outlasts its lease", () =>
  Effect.gen(function* () {
    const finish = yield* Latch.make();
    const run = vi.fn<Handler["run"]>(() => Latch.await(finish));
    yield* enqueue;
    yield* startRunner({ run });
    yield* startRunner({ run });

    let seconds = 0;
    yield* passTimeUntil(() => {
      seconds += 1;
      return seconds > 60;
    });
    yield* Latch.open(finish);

    yield* untilDone;
    expect(run).toHaveBeenCalledOnce();
  }).pipe(Effect.provide(Db.layer)),
);

const makeEndless = Effect.gen(function* () {
  const started = yield* Latch.make();
  const holdersAtEnd: Array<string | null> = [];
  const atEnd = Effect.gen(function* () {
    for (const { lockedBy } of yield* storedJobs) {
      holdersAtEnd.push(lockedBy);
    }
  });
  const run = () =>
    Latch.open(started).pipe(
      Effect.andThen(Effect.never),
      Effect.onInterrupt(() => atEnd),
    );
  return { run, holdersAtEnd, untilStarted: Latch.await(started) };
});

it.effect("hands an interrupted job back at shutdown, once it has ended, without an attempt", () =>
  Effect.gen(function* () {
    const { run, holdersAtEnd, untilStarted } = yield* makeEndless;
    yield* enqueue;
    const { stop } = yield* startRunner({ run });
    yield* untilStarted;

    yield* stop(0);

    expect(holdersAtEnd).toStrictEqual([expect.any(String)]);
    expect(yield* storedJobs).toMatchObject([
      { status: "pending", attempts: 0, lockedBy: null, lockedUntil: null },
    ]);
  }).pipe(Effect.provide(Db.layer)),
);

it.effect("hands a job back when the services stop", () =>
  Effect.gen(function* () {
    const { run, untilStarted } = yield* makeEndless;
    yield* enqueue;
    yield* Effect.scoped(Effect.andThen(startRunner({ run }), untilStarted));

    expect(yield* storedJobs).toMatchObject([{ status: "pending", attempts: 0, lockedBy: null }]);
  }).pipe(Effect.provide(Db.layer)),
);

it.effect(
  "waits for an interrupted job that needs a moment, and hands it back without an attempt",
  () =>
    Effect.gen(function* () {
      const started = yield* Latch.make();
      const run = () =>
        Latch.open(started).pipe(
          Effect.andThen(Effect.never),
          Effect.onInterrupt(() => Effect.sleep("4 seconds")),
        );
      yield* enqueue;
      const { stop } = yield* startRunner({ run });
      yield* Latch.await(started);

      const stopping = yield* Effect.forkChild(stop(0));
      yield* passTimeUntil(() => stopping.pollUnsafe() !== undefined);

      expect(yield* storedJobs).toMatchObject([{ status: "pending", attempts: 0, lockedBy: null }]);
    }).pipe(Effect.provide(Db.layer)),
);

it.effect("stops without a job that does not end, which keeps its lease until it does", () =>
  Effect.gen(function* () {
    const started = yield* Latch.make();
    const finish = yield* Latch.make();
    const run = () =>
      Latch.open(started).pipe(Effect.andThen(Latch.await(finish)), Effect.uninterruptible);
    yield* enqueue;
    const services = Effect.scoped(Effect.andThen(startRunner({ run }), Latch.await(started)));

    const stopping = yield* Effect.forkChild(services);
    yield* Latch.await(started);
    const stoppingSince = yield* Clock.currentTimeMillis;
    yield* passTimeUntil(() => stopping.pollUnsafe() !== undefined);
    expect((yield* Clock.currentTimeMillis) - stoppingSince).toBeLessThan(10_000);

    // Longer than a lease lasts.
    let seconds = 0;
    yield* passTimeUntil(() => {
      seconds += 1;
      return seconds > 30;
    });
    const now = yield* Clock.currentTimeMillis;
    const [job] = yield* storedJobs;
    expect(job?.lockedUntil?.getTime()).toBeGreaterThan(now);

    yield* Latch.open(finish);
    expect(yield* passTimeUntil((rows) => rows[0]?.lockedBy === null)).toMatchObject([
      { status: "pending", attempts: 0 },
    ]);
  }).pipe(Effect.provide(Db.layer)),
);

it.effect("keeps trying a job that has to wait, without counting that as a failure", () =>
  Effect.gen(function* () {
    let tries = 0;
    const run = () =>
      Effect.suspend(() => {
        tries += 1;
        return tries > MAX_ATTEMPTS + 1 ? Effect.void : Effect.fail(new JobPostponed("Full"));
      });
    yield* enqueue;
    yield* startRunner({ run });

    yield* passTimeUntil((rows) => rows[0]?.runAt.getTime() === NOW + 60_000);
    expect(yield* storedJobs).toMatchObject([{ status: "pending", attempts: 0, lockedBy: null }]);
    yield* passTimeUntil((rows) => rows.length === 0, skipDelay);

    expect(tries).toBe(MAX_ATTEMPTS + 2);
    expect(onError).not.toHaveBeenCalled();
  }).pipe(Effect.provide(Db.layer)),
);

it.effect("fails a job at once when its payload cannot be read", () =>
  Effect.gen(function* () {
    yield* enqueue;
    yield* query((db) => db.update(jobs).set({ payload: "{" }));
    yield* startRunner({ run: () => Effect.void, onFailed: () => Effect.void });

    expect(yield* untilFailed).toMatchObject([{ attempts: 1, lockedBy: null }]);
    expect(onError).toHaveBeenCalledOnce();
  }).pipe(Effect.provide(Db.layer)),
);

it.effect("lets a job finish at shutdown when that does not take long", () =>
  Effect.gen(function* () {
    const started = yield* Latch.make();
    yield* enqueue;
    const { stop } = yield* startRunner({
      run: () => Effect.andThen(Latch.open(started), Effect.sleep("5 seconds")),
    });
    yield* Latch.await(started);

    const stopping = yield* Effect.forkChild(stop("10 seconds"), { startImmediately: true });
    yield* TestClock.adjust("5 seconds");
    yield* Fiber.join(stopping);

    expect(yield* storedJobs).toStrictEqual([]);
  }).pipe(Effect.provide(Db.layer)),
);

it.effect("interrupts a job that somebody else has taken over, and leaves it to them", () =>
  Effect.gen(function* () {
    const { run, holdersAtEnd, untilStarted } = yield* makeEndless;
    yield* enqueue;
    yield* startRunner({ run });
    yield* untilStarted;
    const lockedUntil = new Date(NOW + 60 * 60_000);
    yield* query((db) => db.update(jobs).set({ lockedBy: "other", lockedUntil }));

    yield* passTimeUntil(() => holdersAtEnd.length > 0);

    expect(yield* storedJobs).toMatchObject([{ lockedBy: "other", lockedUntil, attempts: 1 }]);
  }).pipe(Effect.provide(Db.layer)),
);

it.effect("takes no job before it is started", () =>
  Effect.gen(function* () {
    const run = vi.fn<Handler["run"]>(() => Effect.void);
    yield* enqueue;
    const { start } = yield* makeRunner({ run });
    yield* TestClock.adjust("1 minute");
    expect(yield* storedJobs).toMatchObject([{ lockedBy: null }]);

    yield* start;
    yield* untilDone;
    expect(run).toHaveBeenCalledOnce();
  }).pipe(Effect.provide(Db.layer)),
);

it.effect("runs the jobs of one queue one after another, next to the others", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(NOW);
    yield* query((db) =>
      db.batch([
        enqueueJob(db, greet, { name: "first" }, { queue: "a" }),
        enqueueJob(db, greet, { name: "second" }, { queue: "a" }),
        enqueueJob(db, greet, { name: "other" }, { queue: "b" }),
        enqueueJob(db, greet, { name: "free" }),
      ]),
    );
    const started: string[] = [];
    const latch = yield* Latch.make();
    yield* startRunner({
      run: ({ name }) =>
        Effect.suspend(() => {
          started.push(name);
          return latch.await;
        }),
    });

    yield* passTimeUntil(() => started.length >= 3);
    // Time in which the second would start as well.
    yield* TestClock.adjust("5 seconds");
    yield* storedJobs;
    expect(started.filter((name) => name === "first" || name === "second")).toHaveLength(1);
    expect(started).toHaveLength(3);

    yield* latch.open;
    yield* untilDone;
    expect(started).toHaveLength(4);
  }).pipe(Effect.provide(Db.layer)),
);
