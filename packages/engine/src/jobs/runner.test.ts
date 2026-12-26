/* oxlint-disable clanki/no-real-time-wait-in-tests, clanki/no-wall-clock-in-tests -- the runner polls a real database, and these tests check its delays and leases on that clock */
import { setTimeout as sleep } from "node:timers/promises";
import { inspect } from "node:util";

import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";

import type { Database } from "@clanki/db";
import { openTestDatabase } from "@clanki/db/testing";

import {
  createJobRunner,
  enqueueJob,
  handleJob,
  NonRetryableJobError,
  type JobContext,
  type JobRunner,
  type JobType,
} from "./index.ts";
import type { Schedule } from "./types.ts";
import { jobs } from "@clanki/db/jobs-schema";

const greet: JobType<{ name: string }> = {
  name: "greet",
  payload: z.object({ name: z.string() }),
};

let database: Awaited<ReturnType<typeof openTestDatabase>>;
let db: Database;
let runner: JobRunner | undefined;
const onError = vi.fn<(error: unknown) => void>();

beforeEach(async () => {
  onError.mockClear();
  database = await openTestDatabase();
  db = database.db;
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  await runner?.stop(0);
  runner = undefined;
  database.dispose();
  vi.restoreAllMocks();
});

type Handler = (payload: { name: string }, context: JobContext) => Promise<void>;

async function startRunner(
  run: Handler,
  options: { onFailed?: () => Promise<void>; schedules?: Schedule[]; leaseMs?: number } = {},
) {
  runner = createJobRunner({
    db,
    handlers: [handleJob(greet, { run, onFailed: options.onFailed })],
    schedules: options.schedules,
    onError,
    maxAttempts: 3,
    pollIntervalMs: 5,
    retryDelayMs: 10,
    leaseMs: options.leaseMs ?? 300,
  });
  await runner.start();
}

const storedJobs = () => db.select().from(jobs);
const waitForNoJobs = () => vi.waitFor(async () => expect(await storedJobs()).toStrictEqual([]));

describe("job runner", () => {
  it("retries a failing job, waiting longer each time", async () => {
    const startedAt: number[] = [];
    await enqueueJob(db, greet, { name: "Ada" });
    await startRunner(() => {
      startedAt.push(Date.now());
      return startedAt.length < 3 ? Promise.reject(new Error("not yet")) : Promise.resolve();
    });

    await waitForNoJobs();
    expect(startedAt).toHaveLength(3);
    const [first = Number.NaN, second = Number.NaN, third = Number.NaN] = startedAt;
    expect(second - first).toBeGreaterThanOrEqual(10);
    expect(third - second).toBeGreaterThanOrEqual(20);
  });

  it("records a job that keeps failing and reports it once", async () => {
    const run = vi.fn<Handler>().mockRejectedValue(new Error("broken"));
    const onFailed = vi.fn<() => Promise<void>>(async () => {});
    await enqueueJob(db, greet, { name: "Ada" });
    await startRunner(run, { onFailed });

    await vi.waitFor(async () =>
      expect(await storedJobs()).toMatchObject([
        { status: "failed", attempts: 3, lastError: "broken", lockedBy: null },
      ]),
    );
    expect(run).toHaveBeenCalledTimes(3);
    expect(onFailed).toHaveBeenCalledOnce();
  });

  it("does not retry when a handler says it is pointless", async () => {
    const run = vi.fn<Handler>().mockRejectedValue(new NonRetryableJobError("no key"));
    await enqueueJob(db, greet, { name: "Ada" });
    await startRunner(run);

    await vi.waitFor(async () =>
      expect(await storedJobs()).toMatchObject([{ status: "failed", lastError: "no key" }]),
    );
    expect(run).toHaveBeenCalledOnce();
  });

  it("stores and logs a failed statement without its values", async () => {
    await enqueueJob(db, greet, { name: "Ada" });
    await startRunner(async () => {
      await db.run(sql`INSERT INTO missing VALUES (${"in-the-row"})`).catch((error: unknown) => {
        // As a step of an automation does.
        throw new Error(`The step failed: ${String(error)}`, { cause: error });
      });
    });

    await vi.waitFor(async () => expect(await storedJobs()).toMatchObject([{ status: "failed" }]));
    const written = inspect(
      [await storedJobs(), vi.mocked(console.warn).mock.calls, onError.mock.calls],
      { depth: 10, showHidden: true },
    );
    expect(written).toContain("INSERT INTO missing");
    expect(written).not.toContain("in-the-row");
  });

  it("gives every checkpoint its own set of attempts", async () => {
    let calls = 0;
    await enqueueJob(db, greet, { name: "Ada" });
    await startRunner(async (_payload, { checkpoint }) => {
      calls += 1;
      if (calls === 3) {
        await checkpoint();
      }
      if (calls < 5) {
        throw new Error("not yet");
      }
    });

    await waitForNoJobs();
    expect(calls).toBe(5);
  });

  it("takes over a job from a dead process only after its lease ends", async () => {
    const lockedUntil = new Date(Date.now() + 100);
    let startedAt = 0;
    await enqueueJob(db, greet, { name: "Ada" });
    await db.update(jobs).set({ lockedBy: "dead", lockedUntil, attempts: 1 });
    await startRunner(() => {
      startedAt = Date.now();
      return Promise.resolve();
    });

    await waitForNoJobs();
    expect(startedAt).toBeGreaterThanOrEqual(lockedUntil.getTime());
  });

  it("gives up on a job that killed the process at every attempt", async () => {
    const run = vi.fn<Handler>();
    const onFailed = vi.fn<() => Promise<void>>(async () => {});
    await enqueueJob(db, greet, { name: "Ada" });
    await db.update(jobs).set({ lockedBy: "dead", lockedUntil: new Date(0), attempts: 3 });
    await startRunner(run, { onFailed });

    await vi.waitFor(async () => expect(await storedJobs()).toMatchObject([{ status: "failed" }]));
    expect(run).not.toHaveBeenCalled();
    expect(onFailed).toHaveBeenCalledOnce();
  });

  it("does not start a job twice while it outlasts its lease", async () => {
    const run = vi.fn<Handler>(() => sleep(200));
    await enqueueJob(db, greet, { name: "Ada" });
    await startRunner(run, { leaseMs: 60 });
    const second = createJobRunner({
      db,
      handlers: [handleJob(greet, { run })],
      pollIntervalMs: 5,
      leaseMs: 60,
    });
    await second.start();

    await waitForNoJobs();
    await second.stop(0);
    expect(run).toHaveBeenCalledOnce();
  });

  it("hands an interrupted job back at shutdown without using up an attempt", async () => {
    let started = false;
    await enqueueJob(db, greet, { name: "Ada" });
    await startRunner(async (_payload, { signal }) => {
      started = true;
      await new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(new Error("interrupted")));
      });
    });
    await vi.waitFor(() => expect(started).toBe(true));

    await runner?.stop(0);

    expect(await storedJobs()).toMatchObject([
      { status: "pending", attempts: 0, lockedBy: null, lockedUntil: null },
    ]);
  });

  it("catches up on a schedule missed while the server was down, once", async () => {
    const hourMs = 60 * 60 * 1000;
    const run = vi.fn<() => Promise<void>>(async () => {});
    const schedule: Schedule = {
      name: "hourly",
      next: (after) => new Date(after.getTime() + hourMs),
      run,
    };

    await startRunner(async () => {}, { schedules: [schedule] });
    await sleep(30);
    expect(run).not.toHaveBeenCalled();
    await runner?.stop(0);

    await db.update(jobs).set({ runAt: new Date(Date.now() - 5 * hourMs) });
    await startRunner(async () => {}, { schedules: [schedule] });

    await vi.waitFor(async () => {
      const [job] = await storedJobs();
      expect(job?.runAt.getTime()).toBeGreaterThan(Date.now());
    });
    expect(run).toHaveBeenCalledOnce();
  });
});
