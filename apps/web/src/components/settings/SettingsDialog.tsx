import { useRef, useState } from "react";
import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";

import { SETTINGS_SECTIONS } from "#/components/settings/sections.ts";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";

const route = getRouteApi("/_authenticated");

export default function SettingsDialog() {
  const { settings } = route.useSearch();
  const navigate = useNavigate();
  // Keeps the section on screen while the dialog fades out.
  const [shown, setShown] = useState(settings);
  if (settings && settings !== shown) {
    setShown(settings);
  }
  const currentLink = useRef<HTMLAnchorElement>(null);
  const section = SETTINGS_SECTIONS.find(({ id }) => id === shown);

  return (
    <Dialog
      open={settings !== undefined}
      onOpenChange={(open) => {
        if (!open) {
          void navigate({ to: ".", search: {}, replace: true, resetScroll: false });
        }
      }}
    >
      <DialogContent
        initialFocus={currentLink}
        className="flex h-dvh max-w-none flex-col gap-0 overflow-hidden rounded-none p-0 sm:max-w-none md:h-[min(40rem,85dvh)] md:w-[min(56rem,calc(100%-4rem))] md:flex-row md:rounded-3xl"
      >
        <nav
          aria-label="Settings sections"
          className="shrink-0 border-b border-sidebar-border bg-sidebar p-2 pt-[max(0.5rem,env(safe-area-inset-top))] text-sidebar-foreground md:w-52 md:border-r md:border-b-0"
        >
          <DialogTitle className="flex h-10 items-center px-3">Settings</DialogTitle>
          <DialogDescription className="sr-only">
            Your account and how Clanki works.
          </DialogDescription>
          <SidebarMenu className="-m-1 w-auto flex-row overflow-x-auto p-1 md:flex-col">
            {SETTINGS_SECTIONS.map(({ id, label, icon: Icon }) => (
              <SidebarMenuItem key={id}>
                <SidebarMenuButton
                  isActive={id === shown}
                  render={
                    <Link
                      ref={id === shown ? currentLink : undefined}
                      to="."
                      search={{ settings: id }}
                      replace
                      resetScroll={false}
                    />
                  }
                >
                  <Icon aria-hidden />
                  <span>{label}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </nav>
        {section ? (
          <section
            key={section.id}
            className="flex min-h-0 min-w-0 flex-1 flex-col gap-5 overflow-y-auto p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
          >
            <h2 className="font-heading text-lg font-semibold">{section.label}</h2>
            <section.component />
          </section>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
