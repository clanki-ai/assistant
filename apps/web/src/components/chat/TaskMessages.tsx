import { Link } from "@tanstack/react-router";

import { REPORT_LABELS } from "@clanki/client/tasks";
import type { TaskReport } from "@clanki/contracts/chats/tasks";
import { MarkdownContent } from "#/components/MarkdownContent.tsx";

/** The report itself is the last answer of the task. */
export function TaskReportLine({ report: { taskId, title, status } }: { report: TaskReport }) {
  return (
    <p className="m-0 px-1 text-xs wrap-anywhere text-muted-foreground md:px-4">
      {REPORT_LABELS[status]}:{" "}
      <Link
        to="/chats/$chatId"
        params={{ chatId: taskId }}
        className="touch-target underline underline-offset-4 transition-colors hover:text-foreground"
      >
        {title}
      </Link>
    </p>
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
