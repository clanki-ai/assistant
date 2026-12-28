import type * as Effect from "effect/Effect";
import type * as Schema from "effect/Schema";

import type { Db } from "@clanki/db/service";

export type JobType<Payload> = {
  name: string;
  payload: Schema.Decoder<Payload>;
};

export type JobContext = {
  /** Run this after saving progress: later failures then get a full set of attempts. */
  readonly checkpoint: Effect.Effect<void, never, Db>;
};

export type JobError = Error & { readonly _tag: string };

export type JobHandler<R> = {
  name: string;
  run: (payload: string, context: JobContext) => Effect.Effect<void, JobError, R>;
  onFailed: (payload: string, error: Error) => Effect.Effect<void, never, R>;
};

/** Nothing went wrong, but the job has to wait. It is tried again soon, for as long as it takes. */
export class JobPostponed extends Error {
  readonly _tag = "JobPostponed";
}

export class NonRetryableJobError extends Error {
  readonly _tag = "NonRetryableJobError";
  override name = "NonRetryableJobError";
}
