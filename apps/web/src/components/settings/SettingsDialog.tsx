import { useRef, useState } from "react";
import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";

import { SETTINGS_SECTIONS } from "#/components/settings/sections.ts";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";

const route = getRouteApi("/_authenticated");

export function SettingsDialog() {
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
        className="flex h-dvh max-w-none flex-col gap-0 overflow-hidden rounded-none p-0 sm:max-w-none md:h-[min(40rem,85dvh)] md:w-[min(56rem,calc(100%-4rem))] md:flex-row md:rounded-3xl max-md:*:data-[slot=dialog-close]:top-[max(0.375rem,env(safe-area-inset-top))] max-md:*:data-[slot=dialog-close]:right-2 max-md:*:data-[slot=dialog-close]:bg-transparent"
      >
        <nav
          aria-label="Settings sections"
          className="shrink-0 border-b border-sidebar-border bg-sidebar p-2 pt-[max(0.5rem,env(safe-area-inset-top))] text-sidebar-foreground md:w-52 md:border-r md:border-b-0"
        >
          <DialogTitle className="flex h-10 items-center px-3 max-md:pl-[max(0.75rem,calc(var(--window-buttons-width)-0.5rem))]">
            Settings
          </DialogTitle>
          <SidebarMenu className="-m-1 w-auto p-1 max-md:grid max-md:auto-cols-[minmax(min-content,1fr)] max-md:grid-flow-col">
            {SETTINGS_SECTIONS.map(({ id, label, icon: Icon }) => (
              <SidebarMenuItem key={id}>
                <SidebarMenuButton
                  isActive={id === shown}
                  className="max-md:h-14 max-md:flex-col max-md:justify-center max-md:gap-1 max-md:px-0 max-md:text-xs max-md:py-1 max-md:has-[>svg:first-child]:pl-0 max-md:pointer-coarse:h-14"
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
                  <span className="max-md:text-center max-md:leading-tight max-md:wrap-normal max-md:whitespace-normal!">
                    {label}
                  </span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </nav>
        {section ? (
          <section
            key={section.id}
            className="flex min-h-0 min-w-0 flex-1 flex-col gap-5 overflow-y-auto p-4 md:p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
          >
            <h2 className="font-heading text-lg font-semibold">{section.label}</h2>
            <section.component />
          </section>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
