import type * as Effect from "effect/Effect";
import type { z } from "zod";

import type { Database } from "@clanki/db";
import type { Db } from "@clanki/db/service";

/** What it takes to store a job. */
export type JobDatabase = Pick<Database, "insert">;

/** Names a kind of job and its payload, so code can enqueue one without importing its handler. */
export type JobType<Payload> = {
  name: string;
  payload: z.ZodType<Payload>;
};

export type JobContext = {
  /**
   * Run this after saving progress. Later failures then get a full set of attempts,
   * so a job made of several steps is retried per step.
   */
  readonly checkpoint: Effect.Effect<void, never, Db>;
};

/** An expected error of a job. One that is no `AppError` is reported when the job fails for good. */
export type JobError = Error & { readonly _tag: string };

/**
 * Whatever makes `run` fail, expected or not, it is tried again later, unless it is a
 * `NonRetryableJobError`. When the server stops, or the job is no longer ours, it is interrupted.
 */
export type JobHandler<R> = {
  name: string;
  run: (payload: string, context: JobContext) => Effect.Effect<void, JobError, R>;
  /** Runs once a job has failed for good. */
  onFailed: (payload: string, error: Error) => Effect.Effect<void, never, R>;
};

/** For a handler, when trying again cannot help. */
export class NonRetryableJobError extends Error {
  readonly _tag = "NonRetryableJobError";
  override name = "NonRetryableJobError";
}
