import { randomUUID } from "node:crypto";

import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import type { Database } from "@clanki/db/service";
import { jobs } from "@clanki/db/schema";
import {
  NonRetryableJobError,
  type JobContext,
  type JobError,
  type JobHandler,
  type JobType,
} from "./types.ts";

export function enqueueJob<Payload>(
  db: Database,
  type: JobType<Payload>,
  payload: Payload,
  options: { id?: string; runAt?: Date; queue?: string | undefined } = {},
) {
  return db
    .insert(jobs)
    .values({
      id: options.id ?? randomUUID(),
      type: type.name,
      payload: JSON.stringify(payload),
      runAt: options.runAt ?? new Date(),
      queue: options.queue ?? null,
    })
    .onConflictDoNothing();
}

export function handleJob<Payload, R, FailedR = never>(
  type: JobType<Payload>,
  handler: {
    run: (payload: Payload, context: JobContext) => Effect.Effect<void, JobError, R>;
    onFailed?:
      | ((payload: Payload, error: Error) => Effect.Effect<void, never, FailedR>)
      | undefined;
  },
): JobHandler<R | FailedR> {
  const parse = Schema.decodeEffect(Schema.fromJsonString(type.payload));
  return {
    name: type.name,
    run: Effect.fnUntraced(function* (raw, context) {
      const payload = yield* parse(raw).pipe(
        Effect.mapError(
          (cause) => new NonRetryableJobError(`Invalid payload for job "${type.name}"`, { cause }),
        ),
      );
      yield* handler.run(payload, context);
    }),
    onFailed: Effect.fnUntraced(function* (raw, error) {
      const payload = yield* Effect.option(parse(raw));
      if (Option.isSome(payload) && handler.onFailed) {
        yield* handler.onFailed(payload.value, error);
      }
    }),
  };
}
