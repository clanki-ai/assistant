import { Link, useLocation } from "@tanstack/react-router";
import { Bug, Database, Settings, SquarePen, Workflow } from "lucide-react";

import { ChatList } from "#/components/chat/ChatList.tsx";
import { SENTRY_CLIENT_DSN } from "#/lib/sentry/config.ts";
import { openReportIssueDialog } from "#/lib/sentry/report-issue.ts";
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

export function AppSidebar() {
  const { setOpenMobile } = useSidebar();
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
              <SquarePen aria-hidden />
              <span>New chat</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent className="pl-[env(safe-area-inset-left)]">
        <SidebarGroup>
          <SidebarGroupLabel>Chats</SidebarGroupLabel>
          <ChatList onOpen={closeSheet} />
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="pl-[calc(0.5rem+env(safe-area-inset-left))] pb-[max(0.5rem,env(safe-area-inset-bottom))]">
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
  );
}
