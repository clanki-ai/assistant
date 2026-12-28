import { cancelScheduledTask } from "@clanki/client/data/chats";
import { useMutation } from "@clanki/client/react";
import type { ScheduledTask } from "@clanki/contracts/chats/tasks";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { MarkdownContent } from "#/components/MarkdownContent.tsx";
import { formatEntityDate } from "#/lib/entities/display.ts";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/** What a task will do that starts later. */
export function ScheduledTaskDialog({
  task: { id, title, brief, startsAt },
  open,
  onOpenChange,
}: {
  task: ScheduledTask;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const cancel = useMutation(cancelScheduledTask);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader className="pr-8">
          <DialogTitle className="leading-snug wrap-anywhere">{title}</DialogTitle>
          <DialogDescription>Starts {formatEntityDate(startsAt)}</DialogDescription>
        </DialogHeader>
        <section className="flex min-w-0 flex-col gap-1">
          <h3 className="m-0 text-xs font-normal text-muted-foreground">What Clanki will do</h3>
          <div className="max-h-[50dvh] overflow-y-auto">
            <MarkdownContent content={brief} variant="assistant" />
          </div>
        </section>
        <ErrorAlert title="Could not cancel the task" error={cancel.error} />
        <Button
          variant="outline"
          className="justify-self-end"
          disabled={cancel.isPending}
          onClick={() => cancel.run(id)}
        >
          Cancel task
        </Button>
      </DialogContent>
    </Dialog>
  );
}
