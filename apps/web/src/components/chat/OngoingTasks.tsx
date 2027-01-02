import { Link } from "@tanstack/react-router";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";

import { chatTasksQuery } from "@clanki/client/data/chats";
import { useQuery } from "@clanki/client/react";
import { getOngoingWork } from "@clanki/client/tasks";
import type { Task } from "@clanki/contracts/chats/tasks";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { ActivityDot } from "./ActivityDot.tsx";
import { RequestNotice } from "./RequestNotice.tsx";

const LINE =
  "touch-target flex max-w-full items-center gap-2 self-start text-left text-xs text-muted-foreground transition-colors hover:text-foreground";

type OngoingTasksProps = {
  threadId: string;
  /** Goes to what a task asks, in the thread. */
  onShowRequests: () => void;
  /** Of `findCurrentRequest`, while its card is off the screen. */
  hiddenRequest: string | null;
};

export function OngoingTasks({ threadId, onShowRequests, hiddenRequest }: OngoingTasksProps) {
  const { data: tasks, error } = useQuery(chatTasksQuery(threadId));
  const work = tasks ? getOngoingWork(tasks) : null;
  return (
    <>
      <ErrorAlert
        title={
          tasks ? "Could not refresh the background tasks" : "Could not load the background tasks"
        }
        error={error}
      />
      {work?.type === "needs-user" ? (
        <RequestNotice isCurrent={work.task.requests.some(({ id }) => id === hiddenRequest)}>
          <p className="m-0 min-w-0 flex-1 wrap-anywhere">
            <span className="font-medium">{work.task.title}</span> needs you
          </p>
          <Button size="sm" variant="outline" onClick={onShowRequests}>
            Show
          </Button>
        </RequestNotice>
      ) : null}
      {work?.type === "one" ? (
        <div className="flex px-4">
          <Link to="/chats/$chatId" params={{ chatId: work.task.id }} className={LINE}>
            <ActivityDot isWorking />
            <span className="min-w-0 truncate">Working on: {work.task.title}</span>
            <ChevronRight className="size-3.5 shrink-0" aria-hidden />
          </Link>
        </div>
      ) : null}
      {work?.type === "several" ? <SeveralTasks tasks={work.tasks} /> : null}
    </>
  );
}

function SeveralTasks({ tasks }: { tasks: readonly Task[] }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <div className="flex flex-col gap-1 px-4">
      <button
        type="button"
        className={LINE}
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
      >
        <ActivityDot isWorking />
        Working on {tasks.length} things
        <ChevronDown
          className={cn("size-3.5 shrink-0 transition-transform", isOpen && "rotate-180")}
          aria-hidden
        />
      </button>
      {isOpen ? (
        <ul className="m-0 list-none animate-in p-0 pl-4 duration-150 ease-out fade-in-0">
          {tasks.map(({ id, title }) => (
            <li key={id}>
              <Link
                to="/chats/$chatId"
                params={{ chatId: id }}
                className="flex min-h-7 items-center text-sm text-muted-foreground transition-colors hover:text-foreground pointer-coarse:min-h-11"
              >
                <span className="min-w-0 truncate">{title}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
