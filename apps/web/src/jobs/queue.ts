import { randomUUID } from "node:crypto";

import { jobs } from "@clanki/db/jobs-schema";
import {
  NonRetryableJobError,
  type JobContext,
  type JobDatabase,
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
  options: { id?: string; runAt?: Date } = {},
) {
  return db
    .insert(jobs)
    .values({
      id: options.id ?? randomUUID(),
      type: type.name,
      payload: JSON.stringify(payload),
      runAt: options.runAt ?? new Date(),
    })
    .onConflictDoNothing();
}

/** Pairs a job type with the code that runs it, validating stored payloads on the way in. */
export function handleJob<Payload>(
  type: JobType<Payload>,
  handler: {
    run: (payload: Payload, context: JobContext) => Promise<void>;
    onFailed?: (payload: Payload, error: Error) => Promise<void>;
  },
): JobHandler {
  return {
    name: type.name,
    run: async (raw, context) => {
      const parsed = type.payload.safeParse(raw);
      if (!parsed.success) {
        throw new NonRetryableJobError(`Invalid payload for job "${type.name}"`, {
          cause: parsed.error,
        });
      }
      await handler.run(parsed.data, context);
    },
    onFailed: async (raw, error) => {
      const parsed = type.payload.safeParse(raw);
      if (parsed.success) {
        await handler.onFailed?.(parsed.data, error);
      }
    },
  };
}
