import { randomUUID } from "node:crypto";

import * as Effect from "effect/Effect";

import { jobs } from "@clanki/db/jobs-schema";
import {
  NonRetryableJobError,
  type JobContext,
  type JobDatabase,
  type JobError,
  type JobHandler,
  type JobType,
} from "./types.ts";

/**
 * Builds the insert for a job. Await it, or pass it to `db.batch()` to store the
 * job together with other rows. Enqueueing an id that is already waiting does nothing.
 */
export function enqueueJob<Payload>(
  db: JobDatabase,
  type: JobType<Payload>,
  payload: Payload,
  options: { id?: string } = {},
) {
  return db
    .insert(jobs)
    .values({
      id: options.id ?? randomUUID(),
      type: type.name,
      payload: JSON.stringify(payload),
      runAt: new Date(),
    })
    .onConflictDoNothing();
}

function parsePayload<Payload>({ payload }: JobType<Payload>, raw: string) {
  try {
    return payload.safeParse(JSON.parse(raw));
  } catch (error) {
    return { success: false as const, error };
  }
}

/** Pairs a job type with the code that runs it, validating stored payloads on the way in. */
export function handleJob<Payload, R, FailedR = never>(
  type: JobType<Payload>,
  handler: {
    run: (payload: Payload, context: JobContext) => Effect.Effect<void, JobError, R>;
    onFailed?:
      | ((payload: Payload, error: Error) => Effect.Effect<void, never, FailedR>)
      | undefined;
  },
): JobHandler<R | FailedR> {
  return {
    name: type.name,
    run: Effect.fnUntraced(function* (raw, context) {
      const parsed = parsePayload(type, raw);
      if (!parsed.success) {
        return yield* Effect.fail(
          new NonRetryableJobError(`Invalid payload for job "${type.name}"`, {
            cause: parsed.error,
          }),
        );
      }
      yield* handler.run(parsed.data, context);
    }),
    onFailed: Effect.fnUntraced(function* (raw, error) {
      const parsed = parsePayload(type, raw);
      if (parsed.success && handler.onFailed) {
        yield* handler.onFailed(parsed.data, error);
      }
    }),
  };
}
