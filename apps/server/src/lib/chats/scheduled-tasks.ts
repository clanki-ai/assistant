import { and, asc, eq, isNull, notExists, sql } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import {
  type ScheduledTask,
  scheduledTaskSchema,
  type StartTaskInput,
} from "@clanki/contracts/chats/tasks";
import { AppError } from "@clanki/contracts/errors";
import { topics } from "@clanki/contracts/topics";
import { announce } from "@clanki/db/changes";
import { chats, jobs } from "@clanki/db/schema";
import { query } from "@clanki/db/service";
import { enqueueJob, type JobType } from "@clanki/engine/jobs";

const { id, callId, title, brief } = scheduledTaskSchema.fields;
const payloadSchema = Schema.Struct({ userId: Schema.String, id, callId, title, brief });

/** The job has the ID of the task, so that a job that runs twice starts one task. */
export const scheduledTaskJob: JobType<typeof payloadSchema.Type> = {
  name: "scheduled-task",
  payload: payloadSchema,
};
const parsePayload = Schema.decodeUnknownSync(Schema.fromJsonString(payloadSchema));

class InvalidStart extends AppError {
  readonly _tag = "InvalidStart";

  constructor(message: string) {
    super(message, "invalid_start", 400);
  }
}

class ScheduledTaskNotFound extends AppError {
  readonly _tag = "ScheduledTaskNotFound";

  constructor() {
    super("It has started already, or was cancelled", "scheduled_task_not_found", 404);
  }
}

const getTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

const formatTime = (date: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", { dateStyle: "full", timeStyle: "short", timeZone }).format(
    date,
  );

export const describeNow = Effect.map(DateTime.nowAsDate, (now) => {
  const timeZone = getTimeZone();
  return `[Note from Clanki: it is now ${formatTime(now, timeZone)}, in the time zone ${timeZone}.]`;
});

const parseStart = Effect.fnUntraced(function* ({
  time,
  timeZone,
}: NonNullable<StartTaskInput["startAt"]>) {
  const start = DateTime.makeZoned(`${time}Z`, { timeZone, adjustForTimeZone: true });
  if (Option.isNone(start)) {
    return yield* Effect.fail(
      new InvalidStart(
        `There is no time ${time} in the time zone ${JSON.stringify(timeZone)}. Use a time such as 2026-01-31T09:00 and a time zone such as Europe/Amsterdam.`,
      ),
    );
  }
  const now = yield* DateTime.nowAsDate;
  const startsAt = DateTime.toDateUtc(start.value);
  if (startsAt <= now) {
    return yield* Effect.fail(
      new InvalidStart(
        `That time has passed. It is now ${formatTime(now, timeZone)} in ${timeZone}. Leave out startAt to start at once.`,
      ),
    );
  }
  return startsAt;
});

export const scheduleTask = Effect.fnUntraced(function* (
  userId: string,
  task: Pick<ScheduledTask, "callId" | "title" | "brief">,
  startAt: NonNullable<StartTaskInput["startAt"]>,
) {
  const runAt = yield* parseStart(startAt);
  const taskId = crypto.randomUUID();
  yield* query((db) =>
    enqueueJob(db, scheduledTaskJob, { userId, id: taskId, ...task }, { id: taskId, runAt }),
  );
  announce([topics.scheduledTasks]);
  return { id: taskId, title: task.title, state: "scheduled", startsAt: runAt };
});

const isScheduledBy = (userId: string) =>
  and(
    eq(jobs.type, scheduledTaskJob.name),
    eq(jobs.status, "pending"),
    eq(sql`json_extract(${jobs.payload}, '$.userId')`, userId),
  );

/** Leaves out one that has just started, whose job is deleted a moment later. */
export const listScheduledTasks = (userId: string) =>
  query((db) =>
    db
      .select({ payload: jobs.payload, startsAt: jobs.runAt })
      .from(jobs)
      .where(
        and(
          isScheduledBy(userId),
          notExists(db.select({ id: chats.id }).from(chats).where(eq(chats.id, jobs.id))),
        ),
      )
      .orderBy(asc(jobs.runAt)),
  ).pipe(
    Effect.map((rows) =>
      rows.map(({ payload, startsAt }): ScheduledTask => {
        const { userId: _, ...task } = parsePayload(payload);
        return { ...task, startsAt };
      }),
    ),
  );

/** Not one whose job runs, because that starts the task right now. */
export const cancelScheduledTask = Effect.fnUntraced(function* (userId: string, taskId: string) {
  const cancelled = yield* query((db) =>
    db
      .delete(jobs)
      .where(and(isScheduledBy(userId), eq(jobs.id, taskId), isNull(jobs.lockedBy)))
      .returning({ id: jobs.id }),
  );
  if (cancelled.length === 0) {
    return yield* Effect.fail(new ScheduledTaskNotFound());
  }
  announce([topics.scheduledTasks]);
});
