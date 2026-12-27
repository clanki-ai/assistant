import { Link, useLocation } from "@tanstack/react-router";
import { AppWindow, Bug, Database, Settings, SquarePen, Workflow } from "lucide-react";

import { ChatList } from "#/components/chat/ChatList.tsx";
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
  { to: "/apps", label: "Apps", icon: AppWindow },
  { to: "/data", label: "Data", icon: Database },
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
        <nav aria-label="Pages" className="flex items-center gap-1">
          <FooterLink
            label="Settings"
            render={<Link to="." search={{ settings: "account" }} onClick={closeSheet} />}
          >
            <Settings aria-hidden />
          </FooterLink>
          {PAGES.map(({ to, label, icon: Icon }) => (
            <FooterLink
              key={to}
              label={label}
              isActive={pathname === to || pathname.startsWith(`${to}/`)}
              render={<Link to={to} onClick={closeSheet} />}
            >
              <Icon aria-hidden />
            </FooterLink>
          ))}
          {import.meta.env.VITE_SENTRY_DSN ? (
            <FooterLink
              label="Report issue"
              onClick={() => {
                closeSheet();
                void openReportIssueDialog();
              }}
            >
              <Bug aria-hidden />
            </FooterLink>
          ) : null}
        </nav>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

/** Only an icon, so the label is its name and its tooltip. */
function FooterLink({
  label,
  ...props
}: React.ComponentProps<typeof SidebarMenuButton> & { label: string }) {
  return (
    <SidebarMenuButton
      aria-label={label}
      title={label}
      className="w-8 justify-center p-0 [&_svg]:size-[1.125rem] text-sidebar-foreground/70 pointer-coarse:w-11 has-[>svg:first-child]:pl-0 has-[>svg:last-child]:pr-0"
      {...props}
    />
  );
}
