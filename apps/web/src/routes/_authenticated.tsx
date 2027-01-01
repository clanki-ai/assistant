import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";

import { preload } from "@clanki/client/cache";
import { sessionQuery } from "@clanki/client/data/session";
import { SessionEnded } from "@clanki/client/errors";
import { ClientContext } from "@clanki/client/react";
import { AppSidebar } from "#/components/AppSidebar.tsx";
import { ErrorScreen } from "#/components/ErrorPage.tsx";
import { SessionGuard } from "#/components/SessionGuard.tsx";
import { parseSettingsSearch } from "#/components/settings/sections.ts";
import { SettingsDialog } from "#/components/settings/SettingsDialog.tsx";
import { useErrorReports } from "#/hooks/use-error-reports.ts";
import { client } from "#/lib/client.ts";
import { useThemeMode } from "#/lib/theme-mode.ts";
import { isSidebarOpen } from "#/lib/sidebar-state.ts";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";

export const Route = createFileRoute("/_authenticated")({
  validateSearch: parseSettingsSearch,
  beforeLoad: async () => {
    try {
      // Runs for every page, which must not wait for the server each time. `SessionGuard` notices the end.
      return { session: await client.run(preload(sessionQuery())) };
    } catch (error) {
      throw error instanceof SessionEnded ? redirect({ to: "/connect" }) : error;
    }
  },
  component: AuthenticatedLayout,
  errorComponent: ErrorScreen,
});

function AuthenticatedLayout() {
  return (
    <ClientContext value={client}>
      <Layout />
    </ClientContext>
  );
}

function Layout() {
  useErrorReports();
  // Also while no theme menu is on screen.
  useThemeMode();

  return (
    <SessionGuard>
      <SidebarProvider defaultOpen={isSidebarOpen()}>
        <AppSidebar />
        <SidebarInset className="min-w-0 pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] [--page-bar-start:var(--window-buttons-width)] md:peer-data-[state=expanded]:pl-0 md:peer-data-[state=expanded]:[--page-bar-start:0px]">
          <Outlet />
        </SidebarInset>
        <SettingsDialog />
      </SidebarProvider>
    </SessionGuard>
  );
}
