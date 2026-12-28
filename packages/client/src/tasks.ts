import type { ScheduledTask, Task, TaskReport } from "@clanki/contracts/chats/tasks";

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
  done: "Done",
  failed: "Failed",
  stopped: "Stopped",
};

type OngoingWork =
  | { type: "needs-user"; task: Task }
  | { type: "one"; task: Task }
  | { type: "several"; tasks: readonly Task[] };

/** The one thing to say about the background tasks. A task that waits for the user goes first. */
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
