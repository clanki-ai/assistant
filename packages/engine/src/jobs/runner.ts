import { randomUUID } from "node:crypto";

import { and, asc, eq, inArray, isNull, lt, lte, notInArray, or } from "drizzle-orm";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as FiberHandle from "effect/FiberHandle";
import * as FiberMap from "effect/FiberMap";
import * as Layer from "effect/Layer";
import * as Semaphore from "effect/Semaphore";

import type { ReportError } from "@clanki/contracts/errors";
import { log } from "@clanki/contracts/log";
import { removeStatementValues } from "@clanki/db/errors";
import { jobs } from "@clanki/db/jobs-schema";
import { query, type Db } from "@clanki/db/service";

import { NonRetryableJobError, type JobHandler } from "./types.ts";

const CONCURRENCY = 8;
const MAX_ATTEMPTS = 6;
const POLL_INTERVAL = "1 second";
/** A job whose process died is picked up again after this long. */
const LEASE_MS = 15_000;
/** Doubles with each further attempt. */
const FIRST_RETRY_DELAY_MS = 10_000;
const MAX_RETRY_DELAY_MS = 60 * 60 * 1000;
const FAILED_JOB_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

type JobRow = typeof jobs.$inferSelect;

type JobRunnerOptions<R> = {
  handlers: Array<JobHandler<R>>;
  onError: ReportError;
  /** How long an interrupted job gets to end. Then `stop()` goes on without it. */
  endLimit: Duration.Input;
};

/**
 * Runs jobs stored in the `jobs` table inside this process.
 *
 * A running job holds a lease that is renewed while the process lives. When the
 * process dies the lease expires and the job runs again, so handlers must cope
 * with being repeated: delivery is at least once.
 */
export class JobRunner extends Context.Service<
  JobRunner,
  {
    /** Begins to take jobs. The layer does not, because the server first cleans up at startup. */
    readonly start: Effect.Effect<void>;
    /**
     * Takes no more jobs, waits this long for the running ones, then interrupts them and hands them
     * back. When the services stop, they do not wait. Goes on without a job that does not end.
     */
    readonly stop: (grace: Duration.Input) => Effect.Effect<void>;
  }
>()("@clanki/engine/jobs/JobRunner") {
  static readonly layer = <R>(options: JobRunnerOptions<R>) =>
    Layer.effect(this, makeJobRunner(options));
}

/** Its message is stored and logged, so it has no values of a failed statement. */
function toError(cause: Cause.Cause<unknown>): Error {
  const thrown = Cause.squash(cause);
  const error = thrown instanceof Error ? thrown : new Error(String(thrown));
  removeStatementValues(error);
  return error;
}

const retryDelay = (attempts: number) =>
  Math.min(FIRST_RETRY_DELAY_MS * 2 ** (attempts - 1), MAX_RETRY_DELAY_MS);

const inFuture = (ms: number) =>
  Clock.currentTimeMillis.pipe(Effect.map((now) => new Date(now + ms)));

/** Whether this fiber has to stop. The cause of an exit can be about a fiber that the work waited for. */
const isInterrupted = Effect.interruptible(Effect.void).pipe(
  Effect.exit,
  Effect.map((exit) => Exit.isFailure(exit)),
);

const makeJobRunner = Effect.fnUntraced(function* <R>({
  handlers,
  onError,
  endLimit,
}: JobRunnerOptions<R>) {
  const runnerId = randomUUID();
  const handlerByName = new Map(handlers.map((handler) => [handler.name, handler]));

  const places = yield* Semaphore.make(CONCURRENCY);
  const running = yield* FiberMap.make<string, unknown, never>();
  // Made last, so that it stops first.
  const polling = yield* FiberHandle.make();
  const runPolling = yield* FiberHandle.runtime(polling)<Db | R>();

  const report = (error: unknown, context: Record<string, unknown>) =>
    Effect.sync(() => onError(error, context));

  /** Does nothing when the job is no longer ours. */
  const update = (job: JobRow, changes: Partial<JobRow>) =>
    query((db) =>
      db
        .update(jobs)
        .set(changes)
        .where(and(eq(jobs.id, job.id), eq(jobs.lockedBy, runnerId)))
        .returning({ id: jobs.id }),
    );

  /** Ends this attempt: the job waits until `runAt` with nobody holding it. */
  const release = (job: JobRow, changes: Partial<JobRow>) =>
    update(job, { lockedBy: null, lockedUntil: null, ...changes });

  const claimNext = Effect.gen(function* () {
    const now = yield* inFuture(0);
    const lockedUntil = yield* inFuture(LEASE_MS);
    const claimable = and(
      eq(jobs.status, "pending"),
      inArray(jobs.type, [...handlerByName.keys()]),
      lte(jobs.runAt, now),
      or(isNull(jobs.lockedUntil), lte(jobs.lockedUntil, now)),
      // After the machine slept, our own leases look expired while the jobs still run.
      notInArray(
        jobs.id,
        Array.from(running, ([id]) => id),
      ),
    );
    const due = yield* query((db) =>
      db.select({ id: jobs.id }).from(jobs).where(claimable).orderBy(asc(jobs.runAt)).limit(1),
    );
    const next = due.at(0);
    if (!next) {
      return;
    }
    // Repeating the conditions makes this a no-op if another process got there first.
    const claimed = yield* query((db) =>
      db
        .update(jobs)
        .set({ lockedBy: runnerId, lockedUntil })
        .where(and(eq(jobs.id, next.id), claimable))
        .returning(),
    );
    return claimed.at(0);
  });

  /** Renews the lease until the job was taken over or removed. */
  const keepLease = (job: JobRow) =>
    inFuture(LEASE_MS).pipe(
      Effect.flatMap((lockedUntil) => update(job, { lockedUntil })),
      Effect.map((renewed) => renewed.length > 0),
      Effect.catchCause((cause) =>
        Effect.as(report(toError(cause), { source: "job_runner" }), true),
      ),
      Effect.delay(LEASE_MS / 3),
      Effect.repeat({ while: (isOurs) => isOurs }),
    );

  /** Says whether the job is still ours. Holds the lease until `work` has ended, also if interrupted. */
  const whileOurs = <E>(job: JobRow, work: Effect.Effect<void, E, Db | R>) =>
    Effect.gen(function* () {
      const lease = yield* Effect.forkScoped(keepLease(job));
      return yield* Effect.raceFirst(Effect.as(work, true), Effect.as(Fiber.join(lease), false));
    }).pipe(Effect.scoped);

  const failForGood = Effect.fnUntraced(function* (
    { onFailed }: JobHandler<R>,
    job: JobRow,
    attempts: number,
    error: Error,
  ) {
    const context = { jobType: job.type, jobId: job.id };
    const lastError = error.message;
    yield* report(error, { source: "job", ...context, attempts });

    const recorded = yield* Effect.exit(onFailed(job.payload, error));
    if (Exit.isSuccess(recorded)) {
      yield* release(job, { status: "failed", attempts, lastError });
      return;
    }
    // Keep the job so the failure is recorded on a later try. Its attempts stay
    // used up, which means the handler itself will not run again.
    yield* report(toError(recorded.cause), { source: "job_failure_hook", ...context });
    const runAt = yield* inFuture(retryDelay(MAX_ATTEMPTS));
    yield* release(job, { attempts: MAX_ATTEMPTS, lastError, runAt });
  });

  const runJob = Effect.fn("runJob")(
    function* (job: JobRow, handler: JobHandler<R>) {
      let attempts = job.attempts + 1;
      // Counted before running, so a job that kills the process runs out of attempts too.
      const countAttempt = Effect.suspend(() => update(job, { attempts }));
      const checkpoint = Effect.suspend(() => {
        attempts = 1;
        return Effect.asVoid(countAttempt);
      });
      const work =
        attempts > MAX_ATTEMPTS
          ? Effect.fail(
              new NonRetryableJobError(
                job.lastError ?? "The server stopped every time this job was running",
              ),
            )
          : Effect.andThen(countAttempt, handler.run(job.payload, { checkpoint }));

      const end = yield* Effect.exit(Effect.interruptible(whileOurs(job, work)));

      if (Exit.isSuccess(end)) {
        if (end.value) {
          yield* query((db) =>
            db.delete(jobs).where(and(eq(jobs.id, job.id), eq(jobs.lockedBy, runnerId))),
          );
        }
        return;
      }
      if (yield* isInterrupted) {
        yield* release(job, { attempts: attempts - 1 });
        return;
      }
      const error = toError(end.cause);
      if (error instanceof NonRetryableJobError || attempts >= MAX_ATTEMPTS) {
        yield* failForGood(handler, job, Math.min(attempts, MAX_ATTEMPTS), error);
        return;
      }
      log.warn(`Job "${job.type}" failed; will retry`, {
        jobId: job.id,
        attempts,
        error: error.message,
      });
      const runAt = yield* inFuture(retryDelay(attempts));
      yield* release(job, { lastError: error.message, runAt });
    },
    (work, job) =>
      Effect.catchCause(work, (cause) =>
        report(toError(cause), { source: "job_runner", jobType: job.type, jobId: job.id }),
      ),
    Effect.ensuring(Semaphore.release(places, 1)),
    Effect.uninterruptible,
  );

  /** Says whether there was one. Uninterruptible, so that a job that was claimed is also handed back. */
  const startNext = Effect.gen(function* () {
    const job = yield* claimNext;
    const handler = job && handlerByName.get(job.type);
    if (!handler) {
      yield* Semaphore.release(places, 1);
      return false;
    }
    const fiber = yield* Effect.forkDetach(runJob(job, handler), { startImmediately: true });
    // Whoever stops it goes on when it does not end. It keeps its lease, so nothing else starts it.
    const end = Effect.timeoutOption(Fiber.interrupt(fiber), endLimit);
    yield* FiberMap.run(
      running,
      job.id,
      Effect.onInterrupt(Fiber.await(fiber), () => end),
      { startImmediately: true },
    );
    return true;
  }).pipe(
    Effect.catchCause((cause) =>
      Semaphore.release(places, 1).pipe(
        Effect.andThen(report(toError(cause), { source: "job_runner" })),
        Effect.as(false),
      ),
    ),
    Effect.uninterruptible,
  );

  const forgetOldFailures = inFuture(-FAILED_JOB_RETENTION_MS).pipe(
    Effect.flatMap((oldest) =>
      query((db) =>
        db.delete(jobs).where(and(eq(jobs.status, "failed"), lt(jobs.updatedAt, oldest))),
      ),
    ),
    Effect.catchCause((cause) => report(toError(cause), { source: "job_runner" })),
  );

  const poll = Effect.gen(function* () {
    yield* Semaphore.take(places, 1);
    if (!(yield* startNext)) {
      yield* Effect.sleep(POLL_INTERVAL);
    }
  }).pipe(Effect.forever);

  return {
    start: Effect.sync(() => {
      runPolling(Effect.andThen(forgetOldFailures, poll));
    }),

    stop: Effect.fnUntraced(function* (grace: Duration.Input) {
      yield* FiberHandle.clear(polling);
      yield* Effect.timeoutOption(FiberMap.awaitEmpty(running), grace);
      yield* FiberMap.clear(running);
    }),
  };
});
