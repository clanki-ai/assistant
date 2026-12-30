import type { ScheduledTask, Task, TaskReport } from "@clanki/contracts/chats/tasks";
import type { Thread } from "@clanki/contracts/chats/types";

const start = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});

export const formatStart = ({ startsAt }: ScheduledTask) => start.format(startsAt);

/** The tasks that have a card in the thread, for what they ask. */
export const getRequestingTasks = (tasks: readonly Task[]): readonly Task[] =>
  tasks.filter(({ requests }) => requests.length > 0);

/** Of the thread and its tasks together. What needs the user goes first. */
export function getActivity(thread: Thread | undefined, tasks: readonly Task[]) {
  const activity = thread?.activity ?? "idle";
  if (activity === "waiting" || activity === "asking") {
    return activity;
  }
  const waiting = tasks.filter(({ state }) => state === "waiting");
  if (waiting.length === 0) {
    return tasks.some(({ state }) => state === "running") ? "running" : activity;
  }
  return waiting.some(({ requests }) => requests.some(({ type }) => type === "tool-call"))
    ? "waiting"
    : "asking";
}

export const REPORT_LABELS: Record<TaskReport["status"], string> = {
  done: "Done",
  failed: "Failed",
  stopped: "Stopped",
};

type OngoingWork =
  | { type: "needs-user"; task: Task }
  | { type: "one"; task: Task }
  | { type: "several"; tasks: readonly Task[] };

/**
 * The one thing to say about the background tasks. A task that waits for the user goes first: the
 * first of them, which `findCurrentRequest` makes stand out in the thread.
 */
export function getOngoingWork(tasks: readonly Task[]): OngoingWork | null {
  const waiting = tasks.find(({ state }) => state === "waiting");
  if (waiting) {
    return { type: "needs-user", task: waiting };
  }
  const running = tasks.filter(({ state }) => state === "running");
  const [task] = running;
  if (!task) {
    return null;
  }
  return running.length === 1 ? { type: "one", task } : { type: "several", tasks: running };
}
