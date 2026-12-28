import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { useState } from "react";

import { chatTasksQuery, scheduledTasksQuery } from "@clanki/client/data/chats";
import { useQuery } from "@clanki/client/react";
import { formatStart, REPORT_LABELS, TASK_STATE_LABELS } from "@clanki/client/tasks";
import type { StartTaskInput, TaskReport } from "@clanki/contracts/chats/tasks";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { MarkdownContent } from "#/components/MarkdownContent.tsx";
import { Fold } from "#/components/tool-approval/ApprovalBlocks.tsx";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

import { ScheduledTaskDialog } from "./ScheduledTaskDialog.tsx";

const STATE_VARIANTS = {
  running: "secondary",
  waiting: "default",
  done: "outline",
  failed: "destructive",
  stopped: "outline",
} as const;

export function TaskCard({
  chatId,
  callId,
  started: { title, startAt },
}: {
  chatId: string;
  callId: string;
  started: StartTaskInput;
}) {
  const { data: tasks, error } = useQuery(chatTasksQuery(chatId));
  const task = tasks?.find((candidate) => candidate.callId === callId);
  const later = useQuery(startAt ? scheduledTasksQuery() : null);
  const scheduled = later.data?.find((candidate) => candidate.callId === callId);
  const isCancelled = tasks !== undefined && !task && later.data !== undefined && !scheduled;
  const [isOpen, setIsOpen] = useState(false);
  const content = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-xs text-muted-foreground">
          {scheduled ? "Background task, starts later" : "Background task"}
        </span>
        <span className="block font-medium wrap-anywhere">{title}</span>
      </span>
      {task ? (
        <Badge variant={STATE_VARIANTS[task.state]}>
          {task.state === "running" ? (
            <span className="size-1.5 animate-pulse rounded-full bg-current" aria-hidden />
          ) : null}
          {TASK_STATE_LABELS[task.state]}
        </Badge>
      ) : null}
      {scheduled ? <Badge variant="outline">{formatStart(scheduled)}</Badge> : null}
      {isCancelled ? <Badge variant="outline">Cancelled</Badge> : null}
      {task || scheduled ? (
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      ) : null}
    </>
  );
  const className = "flex items-center gap-3 px-3.5 py-3";
  return (
    <Card className="my-0.75 w-full gap-0 rounded-2xl py-0 md:max-w-[90%]">
      {task ? (
        <Link
          to="/chats/$chatId"
          params={{ chatId: task.id }}
          className={cn(className, "text-inherit no-underline transition-colors hover:bg-muted")}
        >
          {content}
        </Link>
      ) : scheduled ? (
        <>
          <button
            type="button"
            className={cn(className, "w-full text-left transition-colors hover:bg-muted")}
            onClick={() => setIsOpen(true)}
          >
            {content}
          </button>
          <ScheduledTaskDialog task={scheduled} open={isOpen} onOpenChange={setIsOpen} />
        </>
      ) : (
        <div className={className}>{content}</div>
      )}
      <ErrorAlert title="Could not load the state of this task" error={error ?? later.error} />
    </Card>
  );
}

export function TaskReportNote({
  report: { taskId, title, status, error, text },
}: {
  report: TaskReport;
}) {
  return (
    <section className="flex w-full flex-col items-start gap-2 border-l-2 border-border py-0.5 pl-3 text-sm md:ml-4 md:max-w-[90%]">
      <p className="m-0 wrap-anywhere">
        <span className="text-muted-foreground">{REPORT_LABELS[status]}: </span>
        <Link
          to="/chats/$chatId"
          params={{ chatId: taskId }}
          className="underline underline-offset-4"
        >
          {title}
        </Link>
      </p>
      {error === null ? null : <p className="m-0 text-muted-foreground">{error}</p>}
      {text === "" ? null : (
        <Fold title="Report">
          <div className="w-full">
            <MarkdownContent content={text} variant="assistant" />
          </div>
        </Fold>
      )}
    </section>
  );
}

/** What the AI of the chat that started this task wrote to it. */
export function TaskBrief({ text }: { text: string }) {
  return (
    <section className="flex w-full flex-col gap-1 rounded-2xl border border-dashed border-border px-4 py-3 text-sm md:max-w-[90%]">
      <h2 className="m-0 text-xs font-normal text-muted-foreground">Written by Clanki</h2>
      <MarkdownContent content={text} variant="assistant" />
    </section>
  );
}
