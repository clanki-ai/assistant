import { getRouteApi, Link, useLocation } from "@tanstack/react-router";
import {
  ArrowDownToLine,
  CircleCheck,
  Bug,
  Database,
  LoaderCircle,
  Settings,
  Workflow,
} from "lucide-react";

import { chatQuery, chatTasksQuery, threadQuery } from "@clanki/client/data/chats";
import { desktopUpdateQuery, updateComputer } from "@clanki/client/data/account";
import { getFaceState } from "@clanki/client/face";
import { useMutation, useQuery } from "@clanki/client/react";
import { getActivity } from "@clanki/client/tasks";
import { AppList } from "#/components/apps/AppList.tsx";
import { ActivityDot } from "#/components/chat/ActivityDot.tsx";
import { ClankiFace } from "#/components/ClankiFace.tsx";
import { ScheduledTaskList } from "#/components/chat/ScheduledTaskList.tsx";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { openReportIssueDialog } from "#/lib/sentry/report-issue.ts";
import { Button } from "@/components/ui/button";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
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

const day = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

const route = getRouteApi("/_authenticated");

export function AppSidebar() {
  const { session } = route.useRouteContext();
  const { setOpenMobile } = useSidebar();
  const { data: thread } = useQuery(threadQuery());
  // The chat says so when these did not load.
  const { data: tasks } = useQuery(thread ? chatTasksQuery(thread.id) : null);
  const activity = getActivity(thread, tasks ?? []);
  // Only tells whether it writes, so other pages do not load the chat while nothing runs.
  const { data: chat } = useQuery(thread && activity === "running" ? chatQuery(thread.id) : null);
  // A browser may not ask.
  const update = useQuery(session.kind === "browser" ? null : desktopUpdateQuery());
  const install = useMutation(updateComputer);
  const currentVersion = update.data?.current ?? null;
  const newVersion = update.data?.version ?? null;
  const pathname = useLocation({ select: (location) => location.pathname });
  const closeSheet = () => setOpenMobile(false);

  return (
    <Sidebar>
      <SidebarHeader className="pl-[calc(0.5rem+env(safe-area-inset-left))] pt-[max(0.5rem,env(safe-area-inset-top),var(--title-bar-height))]">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              isActive={pathname === "/"}
              className="relative h-auto flex-col gap-1 has-[>svg:first-child]:pl-3 pointer-coarse:h-auto [&_svg]:size-20"
              render={<Link to="/" onClick={closeSheet} />}
            >
              <ClankiFace size={80} state={getFaceState(activity, chat)} />
              <span>Chat</span>
              {activity === "idle" ? null : (
                <span className="absolute top-3 right-3">
                  <ActivityDot
                    isWorking={activity === "running"}
                    label={ACTIVITY_LABELS[activity]}
                  />
                </span>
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
        <ErrorAlert
          title="Could not look for an update"
          // It cannot be reached while it restarts.
          error={install.isPending ? null : update.error}
        />
        <ErrorAlert title="Could not finish the update" error={install.error} />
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
                <HoverCard>
                  <HoverCardTrigger
                    render={
                      <Button
                        size="icon-xs"
                        className="absolute inset-y-0 right-2 my-auto rounded-full"
                        aria-label={install.isPending ? "Updating…" : `Update to ${newVersion}`}
                        disabled={install.isPending}
                        // The new version can have another page.
                        onClick={() =>
                          install.run(undefined, { onSuccess: () => location.reload() })
                        }
                      />
                    }
                  >
                    {install.isPending ? (
                      <LoaderCircle className="animate-spin" aria-hidden />
                    ) : (
                      <ArrowDownToLine aria-hidden />
                    )}
                  </HoverCardTrigger>
                  <HoverCardContent align="end" className="w-80 gap-3 p-4">
                    <div className="flex items-baseline justify-between gap-3">
                      <h2 className="font-heading font-medium">Update ready</h2>
                      <p className="text-xs text-muted-foreground">
                        {newVersion}
                        {update.data?.releasedAt
                          ? ` · ${day.format(new Date(update.data.releasedAt))}`
                          : null}
                      </p>
                    </div>
                    {update.data?.notes ? (
                      <p className="max-h-64 overflow-y-auto whitespace-pre-wrap">
                        {/* Every second part is what was between two `**`. */}
                        {update.data.notes
                          .split("**")
                          .map((text, index) =>
                            index % 2 === 1 ? <strong key={text}>{text}</strong> : text,
                          )}
                      </p>
                    ) : null}
                    {update.data?.hasFailed && !install.isPending ? (
                      <ErrorAlert
                        title="The last update did not work"
                        error={`Clanki went back to version ${currentVersion}. Your data is still there.`}
                      />
                    ) : null}
                    <p className="text-xs text-muted-foreground">Click to restart and update.</p>
                  </HoverCardContent>
                </HoverCard>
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
