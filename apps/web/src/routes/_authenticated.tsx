import { QueryClientProvider } from "@tanstack/react-query";
import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";

import { ClientContext } from "@clanki/client/react";
import { AppSidebar } from "#/components/AppSidebar.tsx";
import { ErrorScreen } from "#/components/ErrorPage.tsx";
import { SessionGuard } from "#/components/SessionGuard.tsx";
import { parseSettingsSearch } from "#/components/settings/sections.ts";
import { SettingsDialog } from "#/components/settings/SettingsDialog.tsx";
import { client } from "#/lib/client.ts";
import { getQueryClient } from "#/lib/query-client.ts";
import { useThemeMode } from "#/lib/theme-mode.ts";
import { fetchSession } from "#/lib/session-client.ts";
import { isSidebarOpen } from "#/lib/sidebar-state.ts";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";

export const Route = createFileRoute("/_authenticated")({
  validateSearch: parseSettingsSearch,
  beforeLoad: async () => {
    const session = await fetchSession();
    if (!session) {
      throw redirect({ to: "/connect" });
    }
    return { session };
  },
  component: AuthenticatedLayout,
  errorComponent: ErrorScreen,
});

function AuthenticatedLayout() {
  // Follows the theme of the device, also while no theme menu is on screen.
  useThemeMode();

  return (
    <ClientContext value={client}>
      <QueryClientProvider client={getQueryClient()}>
        <SessionGuard>
          <SidebarProvider defaultOpen={isSidebarOpen()}>
            <AppSidebar />
            <SidebarInset className="min-w-0 pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] [--page-bar-start:var(--window-buttons-width)] md:peer-data-[state=expanded]:pl-0 md:peer-data-[state=expanded]:[--page-bar-start:0px]">
              <Outlet />
            </SidebarInset>
            <SettingsDialog />
          </SidebarProvider>
        </SessionGuard>
      </QueryClientProvider>
    </ClientContext>
  );
}
