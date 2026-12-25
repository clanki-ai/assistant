import { useState } from "react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { Bug, Database, Settings, SquarePen, Workflow } from "lucide-react";

import { getChatTitle, useChatSession } from "#/components/ChatSession.tsx";
import { SENTRY_CLIENT_DSN } from "#/lib/sentry/config.ts";
import { openReportIssueDialog } from "#/lib/sentry/report-issue.ts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";

const PAGES = [
  { to: "/entities", label: "Entities", icon: Database },
  { to: "/automations", label: "Automations", icon: Workflow },
] as const;

export default function AppSidebar() {
  const { messages, clear } = useChatSession();
  const { setOpenMobile } = useSidebar();
  const navigate = useNavigate();
  const pathname = useLocation({ select: (location) => location.pathname });
  const [confirmingNewChat, setConfirmingNewChat] = useState(false);
  const chatTitle = getChatTitle(messages);
  const closeSheet = () => setOpenMobile(false);

  const openNewChat = () => {
    setConfirmingNewChat(false);
    clear();
    closeSheet();
    void navigate({ to: "/" });
  };

  return (
    <>
      <Sidebar>
        <SidebarHeader className="pt-[max(0.5rem,env(safe-area-inset-top))]">
          <div className="flex h-8 items-center px-3 font-heading text-base font-semibold">
            Clanki
          </div>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                onClick={() => (chatTitle ? setConfirmingNewChat(true) : openNewChat())}
              >
                <SquarePen aria-hidden />
                <span>New chat</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>

        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>Chats</SidebarGroupLabel>
            {chatTitle ? (
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    isActive={pathname === "/"}
                    render={<Link to="/" onClick={closeSheet} />}
                  >
                    <span>{chatTitle}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            ) : (
              <p className="m-0 px-3 text-sm text-muted-foreground">No chats yet</p>
            )}
          </SidebarGroup>
        </SidebarContent>

        <SidebarFooter className="pb-[max(0.5rem,env(safe-area-inset-bottom))]">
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
            {SENTRY_CLIENT_DSN ? (
              <SidebarMenuItem>
                <SidebarMenuButton
                  onClick={() => {
                    closeSheet();
                    void openReportIssueDialog();
                  }}
                >
                  <Bug aria-hidden />
                  <span>Report issue</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ) : null}
            <SidebarMenuItem>
              <SidebarMenuButton
                render={<Link to="." search={{ settings: "account" }} onClick={closeSheet} />}
              >
                <Settings aria-hidden />
                <span>Settings</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>

      <AlertDialog open={confirmingNewChat} onOpenChange={setConfirmingNewChat}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Start a new chat?</AlertDialogTitle>
            <AlertDialogDescription>
              Clanki keeps one chat at a time. Starting a new one deletes the current one.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={openNewChat}>Delete and start new</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
