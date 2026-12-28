import { getRouteApi, Link, useLocation } from "@tanstack/react-router";
import {
  ArrowDownToLine,
  CircleCheck,
  Bug,
  Database,
  MessageCircle,
  Settings,
  Workflow,
} from "lucide-react";

import { chatTasksQuery, threadQuery } from "@clanki/client/data/chats";
import { desktopUpdateQuery, installDesktopUpdate } from "@clanki/client/data/account";
import { useMutation, useQuery } from "@clanki/client/react";
import { getActivity } from "@clanki/client/tasks";
import { AppList } from "#/components/apps/AppList.tsx";
import { ActivityDot } from "#/components/chat/ActivityDot.tsx";
import { ScheduledTaskList } from "#/components/chat/ScheduledTaskList.tsx";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { openReportIssueDialog } from "#/lib/sentry/report-issue.ts";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";

const PAGES = [
  { to: "/data", label: "Data", icon: Database },
  { to: "/automations", label: "Automations", icon: Workflow },
] as const;

const ACTIVITY_LABELS = {
  running: "Answering",
  waiting: "Waiting for your approval",
  asking: "Has a question for you",
};

const route = getRouteApi("/_authenticated");

export function AppSidebar() {
  const { session } = route.useRouteContext();
  const { setOpenMobile } = useSidebar();
  const { data: thread } = useQuery(threadQuery());
  // The chat says so when these did not load.
  const { data: tasks } = useQuery(thread ? chatTasksQuery(thread.id) : null);
  const activity = getActivity(thread, tasks ?? []);
  // Only the desktop app updates itself, and only its own window may ask it.
  const update = useQuery(session.kind === "desktop" ? desktopUpdateQuery() : null);
  const install = useMutation(installDesktopUpdate);
  const currentVersion = update.data?.current ?? null;
  const newVersion = update.data?.version ?? null;
  const pathname = useLocation({ select: (location) => location.pathname });
  const closeSheet = () => setOpenMobile(false);

  return (
    <Sidebar>
      <SidebarHeader className="pl-[calc(0.5rem+env(safe-area-inset-left))] pt-[max(0.5rem,env(safe-area-inset-top))]">
        <div className="flex h-[max(2rem,calc(var(--title-bar-height)-1rem))] items-center pr-3 pl-[max(0.75rem,calc(var(--window-buttons-width)-0.5rem))] font-heading text-base font-semibold">
          Clanki
        </div>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              isActive={pathname === "/"}
              render={<Link to="/" onClick={closeSheet} />}
            >
              <MessageCircle aria-hidden />
              <span className="flex-1">Chat</span>
              {activity === "idle" ? null : (
                <ActivityDot isWorking={activity === "running"} label={ACTIVITY_LABELS[activity]} />
              )}
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent className="pl-[env(safe-area-inset-left)]">
        <AppList onOpen={closeSheet} />
        <ScheduledTaskList />
      </SidebarContent>

      <SidebarFooter className="border-t pl-[calc(0.5rem+env(safe-area-inset-left))] pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <ErrorAlert title="Could not look for an update" error={update.error} />
        <ErrorAlert title="Could not start the update" error={install.error} />
        <nav aria-label="Pages" className="[--radius:var(--radius-xl)]">
          <SidebarMenu>
            {PAGES.map(({ to, label, icon: Icon }) => (
              <SidebarMenuItem key={to}>
                <SidebarMenuButton
                  isActive={pathname === to || pathname.startsWith(`${to}/`)}
                  render={<Link to={to} onClick={closeSheet} />}
                >
                  <Icon aria-hidden />
                  <span>{label}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
            <SidebarMenuItem>
              <SidebarMenuButton
                render={<Link to="." search={{ settings: "account" }} onClick={closeSheet} />}
              >
                <Settings aria-hidden />
                <span className="flex-1">Settings</span>
                {newVersion === null && currentVersion !== null ? (
                  <span
                    role="img"
                    aria-label={`Clanki ${currentVersion} is up to date`}
                    title={`Clanki ${currentVersion} is up to date`}
                    className="text-sidebar-foreground/50"
                  >
                    <CircleCheck aria-hidden />
                  </span>
                ) : null}
              </SidebarMenuButton>
              {newVersion === null ? null : (
                <Popover>
                  <PopoverTrigger
                    render={
                      <Button
                        size="icon-xs"
                        className="absolute inset-y-0 right-2 my-auto rounded-full"
                        aria-label={`Update to ${newVersion}`}
                        title={`Update to ${newVersion}`}
                      />
                    }
                  >
                    <ArrowDownToLine aria-hidden />
                  </PopoverTrigger>
                  <PopoverContent align="end" className="w-80 gap-3 p-4">
                    <h2 className="font-heading font-medium">Version {newVersion}</h2>
                    {update.data?.notes ? (
                      <p className="max-h-64 overflow-y-auto whitespace-pre-wrap text-muted-foreground">
                        {update.data.notes}
                      </p>
                    ) : null}
                    <Button disabled={install.isPending} onClick={() => install.run()}>
                      Restart to update
                    </Button>
                  </PopoverContent>
                </Popover>
              )}
            </SidebarMenuItem>
          </SidebarMenu>
        </nav>
        {import.meta.env.VITE_SENTRY_DSN ? (
          <SidebarMenuButton
            aria-label="Report issue"
            title="Report issue"
            className="w-8 justify-center p-0 text-sidebar-foreground/70 pointer-coarse:w-11 has-[>svg:first-child]:pl-0 has-[>svg:last-child]:pr-0 [&_svg]:size-[1.125rem]"
            onClick={() => {
              closeSheet();
              void openReportIssueDialog();
            }}
          >
            <Bug aria-hidden />
          </SidebarMenuButton>
        ) : null}
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
