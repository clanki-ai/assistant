import { randomUUID } from "node:crypto";

import { and, asc, eq, inArray, isNull, lt, lte, notInArray, or } from "drizzle-orm";

import { removeStatementValues } from "@clanki/db/errors";

import { jobs } from "@clanki/db/jobs-schema";
import {
  NonRetryableJobError,
  type JobContext,
  type JobDatabase,
  type JobHandler,
  type Schedule,
} from "./types.ts";
import { log } from "@clanki/contracts/log";

const FAILED_JOB_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_RETRY_DELAY_MS = 60 * 60 * 1000;
/** How long an aborted job gets to wind down before shutdown stops waiting for it. */
const ABORT_GRACE_MS = 1_000;

/** How many jobs run at the same time. */
const CONCURRENCY = 8;

export type JobRunnerOptions = {
  db: JobDatabase;
  handlers: JobHandler[];
  schedules?: Schedule[];
  onError?: (error: unknown, context: Record<string, unknown>) => void;
  maxAttempts?: number;
  pollIntervalMs?: number;
  /** A job whose process died is picked up again after this long. */
  leaseMs?: number;
  /** Delay before the second attempt. Doubles with each further attempt. */
  retryDelayMs?: number;
};

export type JobRunner = {
  start: () => Promise<void>;
  /** Stops taking jobs, waits up to `graceMs` for running ones, then interrupts them. */
  stop: (graceMs?: number) => Promise<void>;
};

type JobRow = typeof jobs.$inferSelect;
type ActiveJob = { controller: AbortController; done: Promise<void> };

const scheduleJobName = (schedule: Schedule) => `schedule:${schedule.name}`;

/** Its message is stored and logged, so it has no values of a failed statement. */
function toError(thrown: unknown): Error {
  const error = thrown instanceof Error ? thrown : new Error(String(thrown));
  removeStatementValues(error);
  return error;
}

async function settlesWithin(work: Promise<unknown>, ms: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([
    work,
    new Promise((resolve) => {
      timer = setTimeout(resolve, ms);
    }),
  ]);
  clearTimeout(timer);
}

/**
 * Runs jobs stored in the `jobs` table inside this process.
 *
 * A running job holds a lease that is renewed while the process lives. When the
 * process dies the lease expires and the job runs again, so handlers must cope
 * with being repeated: delivery is at least once.
 */
export function createJobRunner({
  db,
  handlers,
  schedules = [],
  onError = (error, context) => log.error(error, context),
  maxAttempts = 6,
  pollIntervalMs = 1_000,
  leaseMs = 15_000,
  retryDelayMs = 10_000,
}: JobRunnerOptions): JobRunner {
  const runnerId = randomUUID();
  const handlerByName = new Map(handlers.map((handler) => [handler.name, handler]));
  const scheduleByName = new Map(schedules.map((entry) => [scheduleJobName(entry), entry]));
  const jobNames = [...handlerByName.keys(), ...scheduleByName.keys()];

  const active = new Map<string, ActiveJob>();
  let timers: NodeJS.Timeout[] = [];
  let stopping = false;
  let claiming: Promise<void> | undefined;

  const leaseEnd = () => new Date(Date.now() + leaseMs);
  const retryDelay = (attempts: number) =>
    Math.min(retryDelayMs * 2 ** (attempts - 1), MAX_RETRY_DELAY_MS);
  const ownedJob = (id: string) => and(eq(jobs.id, id), eq(jobs.lockedBy, runnerId));

  async function claimNext(): Promise<JobRow | undefined> {
    const now = new Date();
    const claimable = and(
      eq(jobs.status, "pending"),
      inArray(jobs.type, jobNames),
      lte(jobs.runAt, now),
      or(isNull(jobs.lockedUntil), lte(jobs.lockedUntil, now)),
      // After the machine slept, our own leases look expired while the jobs still run.
      notInArray(jobs.id, [...active.keys()]),
    );
    const nextId = db
      .select({ id: jobs.id })
      .from(jobs)
      .where(claimable)
      .orderBy(asc(jobs.runAt))
      .limit(1);

    const candidate = (await nextId).at(0);
    if (!candidate) {
      return undefined;
    }

    // Repeating the conditions makes this a no-op if another process got there first.
    const claimed = await db
      .update(jobs)
      .set({ lockedBy: runnerId, lockedUntil: leaseEnd() })
      .where(and(eq(jobs.id, candidate.id), claimable))
      .returning();
    return claimed.at(0);
  }

  /** Ends this attempt: the job waits until `runAt` with nobody holding it. */
  async function release(job: JobRow, changes: Partial<JobRow>) {
    await db
      .update(jobs)
      .set({ lockedBy: null, lockedUntil: null, ...changes })
      .where(ownedJob(job.id));
  }

  async function complete(job: JobRow) {
    const schedule = scheduleByName.get(job.type);
    if (schedule) {
      await release(job, { attempts: 0, lastError: null, runAt: schedule.next(new Date()) });
      return;
    }
    await db.delete(jobs).where(ownedJob(job.id));
  }

  async function failForGood(job: JobRow, payload: unknown, attempts: number, error: Error) {
    onError(error, { source: "job", jobType: job.type, jobId: job.id, attempts });

    const schedule = scheduleByName.get(job.type);
    if (schedule) {
      await release(job, {
        attempts: 0,
        lastError: error.message,
        runAt: schedule.next(new Date()),
      });
      return;
    }

    try {
      await handlerByName.get(job.type)?.onFailed?.(payload, error);
    } catch (hookError) {
      // Keep the job so the failure is recorded on a later try. Its attempts stay
      // used up, which means the handler itself will not run again.
      onError(hookError, { source: "job_failure_hook", jobType: job.type, jobId: job.id });
      await release(job, {
        attempts: maxAttempts,
        lastError: error.message,
        runAt: new Date(Date.now() + retryDelay(maxAttempts)),
      });
      return;
    }

    await release(job, { status: "failed", attempts, lastError: error.message });
  }

  async function execute(job: JobRow, controller: AbortController) {
    let attempts = job.attempts + 1;
    const context: JobContext = {
      signal: controller.signal,
      checkpoint: async () => {
        attempts = 1;
        await db.update(jobs).set({ attempts }).where(ownedJob(job.id));
      },
    };

    let payload: unknown;
    try {
      payload = JSON.parse(job.payload);

      if (attempts > maxAttempts) {
        throw new NonRetryableJobError(
          job.lastError ?? "The server stopped every time this job was running",
        );
      }

      // Counted before running, so a job that kills the process runs out of attempts too.
      await db.update(jobs).set({ attempts }).where(ownedJob(job.id));

      const schedule = scheduleByName.get(job.type);
      if (schedule) {
        await schedule.run(context);
      } else {
        await handlerByName.get(job.type)?.run(payload, context);
      }
      await complete(job);
    } catch (error_) {
      const error = toError(error_);

      if (controller.signal.aborted) {
        await release(job, { attempts: attempts - 1 });
        return;
      }

      if (error instanceof NonRetryableJobError || attempts >= maxAttempts) {
        await failForGood(job, payload, Math.min(attempts, maxAttempts), error);
        return;
      }

      log.warn(`Job "${job.type}" failed; will retry`, {
        jobId: job.id,
        attempts,
        error: error.message,
      });
      await release(job, {
        lastError: error.message,
        runAt: new Date(Date.now() + retryDelay(attempts)),
      });
    }
  }

  function launch(job: JobRow) {
    const controller = new AbortController();
    const done = execute(job, controller)
      .catch((error: unknown) => {
        onError(error, { source: "job_runner", jobType: job.type, jobId: job.id });
      })
      .finally(() => {
        active.delete(job.id);
        fill();
      });
    active.set(job.id, { controller, done });
  }

  /** Starts due jobs until all slots are taken or none are left. */
  function fill() {
    if (stopping || claiming) {
      return;
    }

    claiming = (async () => {
      while (active.size < CONCURRENCY) {
        const job = await claimNext();
        if (!job) {
          return;
        }
        launch(job);
      }
    })()
      .catch((error: unknown) => onError(error, { source: "job_runner" }))
      .finally(() => {
        claiming = undefined;
      });
  }

  async function renewLeases() {
    const ids = [...active.keys()];
    if (ids.length === 0) {
      return;
    }

    const renewed = await db
      .update(jobs)
      .set({ lockedUntil: leaseEnd() })
      .where(and(inArray(jobs.id, ids), eq(jobs.lockedBy, runnerId)))
      .returning({ id: jobs.id });
    const held = new Set(renewed.map((row) => row.id));

    for (const id of ids) {
      if (!held.has(id)) {
        active.get(id)?.controller.abort(new Error("The job was taken over or removed"));
      }
    }
  }

  return {
    async start() {
      const now = new Date();
      await db
        .delete(jobs)
        .where(
          and(
            eq(jobs.status, "failed"),
            lt(jobs.updatedAt, new Date(now.getTime() - FAILED_JOB_RETENTION_MS)),
          ),
        );

      for (const schedule of schedules) {
        const name = scheduleJobName(schedule);
        await db
          .insert(jobs)
          .values({ id: name, type: name, payload: "null", runAt: schedule.next(now) })
          .onConflictDoNothing();
      }

      timers = [
        setInterval(fill, pollIntervalMs),
        setInterval(() => {
          renewLeases().catch((error: unknown) => onError(error, { source: "job_runner" }));
        }, leaseMs / 3),
      ];
      fill();
    },

    async stop(graceMs = 10_000) {
      stopping = true;
      clearInterval(timers[0]);
      await claiming;

      const running = [...active.values()];
      const finished = Promise.all(running.map((job) => job.done));
      if (running.length > 0) {
        await settlesWithin(finished, graceMs);
        for (const { controller } of active.values()) {
          controller.abort(new Error("The server is shutting down"));
        }
        // Whatever ignores the signal keeps its lease, so nothing else starts it too early.
        await settlesWithin(finished, ABORT_GRACE_MS);
      }
      clearInterval(timers[1]);
    },
  };
}
