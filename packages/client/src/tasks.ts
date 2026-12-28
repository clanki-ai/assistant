import type { ScheduledTask, Task, TaskReport } from "@clanki/contracts/chats/tasks";
import type { Thread } from "@clanki/contracts/chats/types";

import { isApprovalVisible } from "./approvals.ts";

const start = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});

/** When a task starts that is planned for later. */
export const formatStart = ({ startsAt }: ScheduledTask) => start.format(startsAt);

/** The tasks that have a card in the thread: for what they ask, or for what runs since the user approved it. */
export const getRequestingTasks = (tasks: readonly Task[]): readonly Task[] =>
  tasks
    .map((task) => ({
      ...task,
      requests: task.requests.filter(
        (request) => request.type === "question" || isApprovalVisible(request),
      ),
    }))
    .filter(({ requests }) => requests.length > 0);

/** Of the thread, or of its tasks when one of those needs the user. */
export function getActivity(thread: Thread | undefined, tasks: readonly Task[]) {
  const activity = thread?.activity ?? "idle";
  if (activity === "waiting" || activity === "asking") {
    return activity;
  }
  const waiting = tasks.filter(({ state }) => state === "waiting");
  if (waiting.length === 0) {
    return activity;
  }
  return waiting.some(({ requests }) => requests.some(isRequestForApproval)) ? "waiting" : "asking";
}

const isRequestForApproval = ({ type, state }: Task["requests"][number]) =>
  type === "tool-call" && state === "waiting";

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
 * last of them, because the thread shows its card at the end.
 */
export function getOngoingWork(tasks: readonly Task[]): OngoingWork | null {
  const waiting = tasks.findLast(({ state }) => state === "waiting");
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
