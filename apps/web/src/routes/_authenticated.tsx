import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";

import AppSidebar from "#/components/AppSidebar.tsx";
import AuthSessionGuard from "#/components/AuthSessionGuard.tsx";
import QueryProvider from "#/components/QueryProvider.tsx";
import { settingsSearchSchema } from "#/components/settings/sections.ts";
import SettingsDialog from "#/components/settings/SettingsDialog.tsx";
import { useThemeMode } from "#/components/ThemeToggle.tsx";
import { fetchSession } from "#/lib/auth-client.ts";
import { isSidebarOpen } from "#/lib/sidebar-state.ts";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";

export const Route = createFileRoute("/_authenticated")({
  validateSearch: settingsSearchSchema,
  beforeLoad: async ({ location }) => {
    const session = await fetchSession();
    if (!session) {
      throw redirect({ to: "/login", search: { redirect: location.href } });
    }
    return { user: session.user };
  },
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  // Follows the theme of the device, also while no theme menu is on screen.
  useThemeMode();

  return (
    <QueryProvider>
      <AuthSessionGuard>
        <SidebarProvider defaultOpen={isSidebarOpen()}>
          <AppSidebar />
          <SidebarInset className="min-w-0">
            <Outlet />
          </SidebarInset>
          <SettingsDialog />
        </SidebarProvider>
      </AuthSessionGuard>
    </QueryProvider>
  );
}
