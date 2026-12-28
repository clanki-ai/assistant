import { and, eq, sql } from "drizzle-orm";
import * as Schema from "effect/Schema";

import type { Database } from "@clanki/db";
import { jobs } from "@clanki/db/schema";
import { query } from "@clanki/db/service";
import { enqueueJob, type JobType } from "@clanki/engine/jobs";

const payloadSchema = Schema.Struct({
  taskId: Schema.String,
  userId: Schema.String,
  /** The answer that reached the limit. When it is no longer the last, someone else went on. */
  answerId: Schema.Int,
});
export type TaskRetry = typeof payloadSchema.Type;

export const taskRetryJob: JobType<TaskRetry> = { name: "task-retry", payload: payloadSchema };

export const planTaskRetry = (db: Database, retry: TaskRetry, runAt: Date) =>
  enqueueJob(db, taskRetryJob, retry, { runAt });

export const dropTaskRetry = (taskId: string) =>
  query((db) =>
    db
      .delete(jobs)
      .where(
        and(
          eq(jobs.type, taskRetryJob.name),
          eq(sql`json_extract(${jobs.payload}, '$.taskId')`, taskId),
        ),
      ),
  );
