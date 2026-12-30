import { Link, useLocation } from "@tanstack/react-router";

import { appsQuery } from "@clanki/client/data/apps";
import { useQuery } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";

import { AppIcon } from "./AppIcon.tsx";

export function AppList({ onOpen }: { onOpen: () => void }) {
  const pathname = useLocation({ select: (location) => location.pathname });
  const { data: apps, error } = useQuery(appsQuery());

  return (
    <SidebarGroup>
      <SidebarGroupLabel>Apps</SidebarGroupLabel>
      <div className="pb-2 empty:hidden">
        <ErrorAlert title={`Could not ${apps ? "refresh" : "load"} the apps`} error={error} />
      </div>
      {!apps && !error ? (
        <p className="m-0 px-3 text-sm text-muted-foreground">Loading apps…</p>
      ) : null}
      {apps?.length === 0 ? (
        <p className="m-0 px-3 text-sm text-muted-foreground">
          No apps yet. An app is a page that shows your data. Ask for one in the chat.
        </p>
      ) : null}
      <SidebarMenu>
        {apps?.map(({ slug, name, icon }) => (
          <SidebarMenuItem key={slug}>
            <SidebarMenuButton
              // The icon is wider than those of the pages, and the titles still line up.
              className="gap-1.5 pl-2"
              isActive={pathname === `/apps/${slug}`}
              render={<Link to="/apps/$slug" params={{ slug }} onClick={onOpen} />}
            >
              <AppIcon icon={icon} size="small" />
              <span>{name}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
    </SidebarGroup>
  );
}
