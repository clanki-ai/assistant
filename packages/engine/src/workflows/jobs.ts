import { randomUUID } from "node:crypto";

import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";
import * as Activity from "effect/workflow/Activity";
import * as DurableClock from "effect/workflow/DurableClock";

import { log } from "@clanki/contracts/log";
import type { Database } from "@clanki/db/service";

import { toError } from "../causes.ts";
import { type JobError, NonRetryableJobError } from "../jobs/types.ts";
import { insertRequest } from "./requests.ts";
import { runWorkflow } from "./workflow.ts";

/** Together over two hours, which outlasts most failures of a service or a connection. */
const RETRY_DELAYS_MS = [10_000, 60_000, 5 * 60_000, 30 * 60_000, 90 * 60_000];

export type Job<Payload> = { name: string; payload: Schema.Codec<Payload, unknown> };

/** Work of one step. Its name is stored, so changing it leaves the work that has started behind. */
export const defineJob = <Payload>(job: Job<Payload>): Job<Payload> => job;

/**
 * A statement to store in the same batch as the change that the job follows from. While a job waits for
 * its time it is a row of `workflowRequests`, and deleting that cancels it. Until a job has ended,
 * another one with the same key does nothing.
 */
export function requestJob<Payload>(
  db: Database,
  job: Job<Payload>,
  payload: Payload,
  { key, queue, runAt }: { key?: string; queue?: string; runAt?: Date } = {},
) {
  return insertRequest(db, job.name, {
    key: key ?? randomUUID(),
    queue: queue ?? null,
    payload: Schema.encodeSync(Schema.fromJsonString(job.payload))(payload),
    runAt: runAt ?? new Date(),
  });
}

/**
 * Runs again after a failure, and when the process died halfway, so `handle` must cope with repeats.
 * What still fails in the end is reported and forgotten.
 */
export const runJob = <Payload, R>(
  { name, payload: schema }: Job<Payload>,
  handle: (payload: Payload) => Effect.Effect<void, JobError, R>,
) =>
  runWorkflow(
    name,
    Effect.fnUntraced(function* ({ key, queue, payload }, { begin, report }) {
      const work = Schema.decodeEffect(Schema.fromJsonString(schema))(payload).pipe(
        Effect.mapError(
          (cause) => new NonRetryableJobError(`Invalid payload for job "${name}"`, { cause }),
        ),
        Effect.flatMap(handle),
      );

      /** How long to wait before the next try, or null when there is none. */
      const tryOnce = Effect.fnUntraced(function* (begun: number) {
        const end =
          begun > RETRY_DELAYS_MS.length + 1
            ? Exit.fail(
                new NonRetryableJobError("The server stopped every time this job was running"),
              )
            : yield* Effect.exit(work);
        if (Exit.isSuccess(end)) {
          return null;
        }
        const error = toError(end.cause);
        const delay = RETRY_DELAYS_MS[begun - 1];
        if (error instanceof NonRetryableJobError || delay === undefined) {
          // Here and not in the workflow, which would get only what the engine can store of an error.
          yield* report(error, { source: "job", jobType: name, jobKey: key, attempts: begun });
          return null;
        }
        log.warn(`Job "${name}" failed; will retry`, { jobKey: key, error: error.message });
        return delay;
      });

      for (let attempt = 1; ; attempt += 1) {
        // The names are stored with a run. Under others, a run that has started would do its work again.
        const delay = yield* Activity.make({
          name: `try/${attempt}`,
          success: Schema.NullOr(Schema.Number),
          execute: begin("try", queue, tryOnce),
        });
        if (delay === null) {
          return;
        }
        yield* DurableClock.sleep({ name: `retry/${attempt}`, duration: delay });
      }
    }),
  );
