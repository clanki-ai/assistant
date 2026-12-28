import * as Schema from "effect/Schema";

import { nonEmptyStringSchema, trimmed } from "../schema.ts";

export const START_TASK_TOOL = "start_background_task";

export const taskBriefSchema = trimmed({ minLength: 1, maxLength: 20_000 });

export const startTaskSchema = Schema.Struct({
  title: trimmed({ minLength: 1, maxLength: 100 }),
  brief: taskBriefSchema,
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
export type TaskReport = typeof taskReportSchema.Type;
export type StartTaskInput = typeof startTaskSchema.Type;
export type MessageTaskInput = typeof messageTaskSchema.Type;
