import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";

import { getSession, resolveAuthenticatedGuard } from "#/lib/auth.functions.ts";
import AppSidebar from "#/components/AppSidebar.tsx";
import AuthSessionGuard from "#/components/AuthSessionGuard.tsx";
import { ChatSessionProvider } from "#/components/ChatSession.tsx";
import HintCookieSync from "#/components/HintCookieSync.tsx";
import QueryProvider from "#/components/QueryProvider.tsx";
import { settingsSearchSchema } from "#/components/settings/sections.ts";
import SettingsDialog from "#/components/settings/SettingsDialog.tsx";
import { useThemeMode } from "#/components/ThemeToggle.tsx";
import { isSidebarOpen } from "#/lib/sidebar-state.ts";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";

export const Route = createFileRoute("/_authenticated")({
  validateSearch: settingsSearchSchema,
  beforeLoad: async ({ location }) => {
    const guard = await resolveAuthenticatedGuard({
      data: { locationHref: location.href },
    });

    if (guard.action === "redirect") {
      if ("href" in guard) {
        throw redirect({ href: guard.href });
      }

      throw redirect({ to: guard.to });
    }

    const session = await getSession();
    return { user: session!.user, session: session!.session };
  },
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  // Follows the theme of the device, also while no theme menu is on screen.
  useThemeMode();

  return (
    <QueryProvider>
      <AuthSessionGuard>
        <HintCookieSync />
        <ChatSessionProvider>
          <SidebarProvider defaultOpen={isSidebarOpen()}>
            <AppSidebar />
            <SidebarInset className="min-w-0">
              <Outlet />
            </SidebarInset>
            <SettingsDialog />
          </SidebarProvider>
        </ChatSessionProvider>
      </AuthSessionGuard>
    </QueryProvider>
  );
}
