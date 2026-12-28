import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import {
  START_TASK_TOOL,
  type StartTaskInput,
  type ScheduledTask,
  startTaskSchema,
  type Task,
  type TaskReport,
} from "@clanki/contracts/chats/tasks";
import type { ChatPart } from "@clanki/contracts/chats/types";

const parseStart = Schema.decodeUnknownOption(startTaskSchema);

export const TASK_STATE_LABELS: Record<Task["state"], string> = {
  running: "Running",
  waiting: "Needs you",
  done: "Done",
  failed: "Failed",
  stopped: "Stopped",
};

/** Those that run or wait for the user. One that ended is found in the thread. */
export const isAtWork = ({ state }: Task) => state === "running" || state === "waiting";

const start = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});

/** When a task starts that is planned for later. */
export const formatStart = ({ startsAt }: ScheduledTask) => start.format(startsAt);

export const REPORT_LABELS: Record<TaskReport["status"], string> = {
  done: "Background task done",
  failed: "Background task failed",
  stopped: "Background task stopped",
};

/** The task that the AI started or planned here, or null when this is something else. */
export function getStartedTask(part: ChatPart): StartTaskInput | null {
  if (
    part.type !== "tool-call" ||
    part.name !== START_TASK_TOOL ||
    part.origin ||
    part.state !== "finished"
  ) {
    return null;
  }
  return Option.getOrNull(parseStart(part.input));
}
