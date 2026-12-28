import { useState } from "react";

import { scheduledTasksQuery } from "@clanki/client/data/chats";
import { useQuery } from "@clanki/client/react";
import { formatStart } from "@clanki/client/tasks";
import type { ScheduledTask } from "@clanki/contracts/chats/tasks";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";

import { ScheduledTaskDialog } from "./ScheduledTaskDialog.tsx";

function ScheduledTaskItem({ task }: { task: ScheduledTask }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <SidebarMenuItem>
      <SidebarMenuButton className="h-auto" onClick={() => setIsOpen(true)}>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate">{task.title}</span>
          <span className="text-xs text-muted-foreground">Starts {formatStart(task)}</span>
        </span>
      </SidebarMenuButton>
      <ScheduledTaskDialog task={task} open={isOpen} onOpenChange={setIsOpen} />
    </SidebarMenuItem>
  );
}

/** Tasks that run already are in the chat. */
export function ScheduledTaskList() {
  const { data: tasks, error } = useQuery(scheduledTasksQuery());
  if (!error && (tasks === undefined || tasks.length === 0)) {
    return null;
  }
  return (
    <SidebarGroup>
      <SidebarGroupLabel>Scheduled tasks</SidebarGroupLabel>
      <div className="pb-2 empty:hidden">
        <ErrorAlert
          title={
            tasks ? "Could not refresh the scheduled tasks" : "Could not load the scheduled tasks"
          }
          error={error}
        />
      </div>
      <SidebarMenu>
        {tasks?.map((task) => (
          <ScheduledTaskItem key={task.id} task={task} />
        ))}
      </SidebarMenu>
    </SidebarGroup>
  );
}
