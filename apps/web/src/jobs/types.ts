import type { LibSQLDatabase } from "drizzle-orm/libsql";
import type { z } from "zod";

/** Any Drizzle libSQL database, whatever schema it was created with. */
export type JobDatabase = Pick<LibSQLDatabase, "select" | "insert" | "update" | "delete">;

/** Names a kind of job and its payload, so code can enqueue one without importing its handler. */
export type JobType<Payload> = {
  name: string;
  payload: z.ZodType<Payload>;
};

export type JobContext = {
  /** Aborts when the server shuts down before the job is done, or when its lock is lost. */
  signal: AbortSignal;
  /**
   * Call after saving progress. Later failures then get a full set of attempts,
   * so a job made of several steps is retried per step.
   */
  checkpoint: () => Promise<void>;
};

export type JobHandler = {
  name: string;
  run: (payload: unknown, context: JobContext) => Promise<void>;
  /** Called once a job has failed for good. */
  onFailed?: (payload: unknown, error: Error) => Promise<void>;
};

/** Recurring work. A run missed while the server was down happens once, at the next start. */
export type Schedule = {
  name: string;
  next: (after: Date) => Date;
  run: (context: JobContext) => Promise<void>;
};

/** Throw this from a handler when trying again cannot help. */
export class NonRetryableJobError extends Error {
  override name = "NonRetryableJobError";
}
