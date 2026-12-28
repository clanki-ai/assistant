import { Link, useLocation } from "@tanstack/react-router";

import { chatTasksQuery, threadQuery } from "@clanki/client/data/chats";
import { useQuery } from "@clanki/client/react";
import { isAtWork, TASK_STATE_LABELS } from "@clanki/client/tasks";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";

import { ActivityDot } from "./ActivityDot.tsx";

export function TaskList({ onOpen }: { onOpen: () => void }) {
  const pathname = useLocation({ select: (location) => location.pathname });
  const { data: thread } = useQuery(threadQuery());
  const { data: tasks, error } = useQuery(thread ? chatTasksQuery(thread.id) : null);
  const atWork = tasks?.filter((task) => isAtWork(task)) ?? [];

  if (atWork.length === 0 && !error) {
    return null;
  }
  return (
    <SidebarGroup>
      <SidebarGroupLabel>Background tasks</SidebarGroupLabel>
      <div className="pb-2 empty:hidden">
        <ErrorAlert
          title={
            tasks ? "Could not refresh the background tasks" : "Could not load the background tasks"
          }
          error={error}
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
      </SidebarMenu>
    </SidebarGroup>
  );
}
