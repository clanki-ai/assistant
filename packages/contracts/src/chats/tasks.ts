import * as Schema from "effect/Schema";

import { nonEmptyStringSchema, trimmed } from "../schema.ts";
import { questionPartSchema } from "./questions.ts";
import { toolCallPartSchema } from "./tool-calls.ts";

export const START_TASK_TOOL = "start_background_task";

export const taskBriefSchema = trimmed({ minLength: 1, maxLength: 20_000 });

export const startTaskSchema = Schema.Struct({
  title: trimmed({ minLength: 1, maxLength: 100 }),
  brief: taskBriefSchema,
  /** Without it, the task starts at once. */
  startAt: Schema.optionalKey(
    Schema.Struct({
      /** On the clock of the time zone, so that the AI does not have to know its offset. */
      time: Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)),
      timeZone: nonEmptyStringSchema,
    }),
  ),
});

export const taskIdSchema = Schema.Struct({ id: nonEmptyStringSchema });

export const messageTaskSchema = Schema.Struct({
  ...taskIdSchema.fields,
  message: trimmed({ minLength: 1, maxLength: 20_000 }),
});

/** It is `waiting` for an approval or an answer of the user. */
const taskStateSchema = Schema.Literals(["running", "waiting", "done", "failed", "stopped"]);

/** A chat that another chat started, to work in the background. */
export const taskSchema = Schema.Struct({
  id: Schema.String,
  /** Of the call that started it. Null when an automation did. */
  callId: Schema.NullOr(Schema.String),
  title: Schema.String,
  state: taskStateSchema,
  /**
   * What it asked the user, who answers in the thread. An approved call stays until it has run, so
   * that they see that it runs.
   */
  requests: Schema.Array(Schema.Union([toolCallPartSchema, questionPartSchema])),
});

/** A task that starts later, once. Until then there is no chat for it. */
export const scheduledTaskSchema = Schema.Struct({
  /** The task keeps it when it starts. */
  id: Schema.String,
  /** Of the call that planned it. */
  callId: Schema.String,
  title: Schema.String,
  brief: Schema.String,
  startsAt: Schema.DateFromString,
});

/** How an answer of a task ended, as the chat that started it got it. */
export const taskReportSchema = Schema.Struct({
  type: Schema.Literal("report"),
  taskId: Schema.String,
  title: Schema.String,
  status: Schema.Literals(["done", "failed", "stopped"]),
  error: Schema.NullOr(Schema.String),
  text: Schema.String,
});

export type Task = typeof taskSchema.Type;
export type ScheduledTask = typeof scheduledTaskSchema.Type;
export type TaskReport = typeof taskReportSchema.Type;
export type StartTaskInput = typeof startTaskSchema.Type;
export type MessageTaskInput = typeof messageTaskSchema.Type;
