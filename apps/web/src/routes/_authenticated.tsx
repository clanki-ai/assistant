import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";

import { getSession, resolveAuthenticatedGuard } from "#/lib/auth.functions.ts";
import AuthSessionGuard from "#/components/AuthSessionGuard.tsx";
import HintCookieSync from "#/components/HintCookieSync.tsx";
import QueryProvider from "#/components/QueryProvider.tsx";

export const Route = createFileRoute("/_authenticated")({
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
  return (
    <QueryProvider>
      <AuthSessionGuard>
        <HintCookieSync />
        <Outlet />
      </AuthSessionGuard>
    </QueryProvider>
  );
}
