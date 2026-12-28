import { Link, useLocation } from "@tanstack/react-router";
import { useState } from "react";

import { chatTasksQuery, scheduledTasksQuery, threadQuery } from "@clanki/client/data/chats";
import { useQuery } from "@clanki/client/react";
import { formatStart, isAtWork, TASK_STATE_LABELS } from "@clanki/client/tasks";
import type { ScheduledTask } from "@clanki/contracts/chats/tasks";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";

import { ActivityDot } from "./ActivityDot.tsx";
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

export function TaskList({ onOpen }: { onOpen: () => void }) {
  const pathname = useLocation({ select: (location) => location.pathname });
  const { data: thread } = useQuery(threadQuery());
  const { data: tasks, error } = useQuery(thread ? chatTasksQuery(thread.id) : null);
  const atWork = tasks?.filter((task) => isAtWork(task)) ?? [];
  const scheduled = useQuery(scheduledTasksQuery());
  const hasScheduled = scheduled.data !== undefined && scheduled.data.length > 0;
  const problem = error ?? scheduled.error;

  if (atWork.length === 0 && !hasScheduled && !problem) {
    return null;
  }
  return (
    <SidebarGroup>
      <SidebarGroupLabel>Background tasks</SidebarGroupLabel>
      <div className="pb-2 empty:hidden">
        <ErrorAlert
          title={
            (tasks || thread === null) && scheduled.data
              ? "Could not refresh the background tasks"
              : "Could not load the background tasks"
          }
          error={problem}
        />
      </div>
      <SidebarMenu>
        {atWork.map(({ id, title, state }) => (
          <SidebarMenuItem key={id}>
            <SidebarMenuButton
              isActive={pathname === `/chats/${id}`}
              render={<Link to="/chats/$chatId" params={{ chatId: id }} onClick={onOpen} />}
            >
              <ActivityDot isWorking={state === "running"} />
              <span className="min-w-0 flex-1 truncate">{title}</span>
              <span className="text-xs text-muted-foreground">{TASK_STATE_LABELS[state]}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        ))}
        {scheduled.data?.map((task) => (
          <ScheduledTaskItem key={task.id} task={task} />
        ))}
      </SidebarMenu>
    </SidebarGroup>
  );
}
