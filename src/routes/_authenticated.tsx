import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";

import { ensureAuthenticated } from "#/lib/auth.functions.ts";

export const Route = createFileRoute("/_authenticated")({
  beforeLoad: async ({ location }) => {
    const result = await ensureAuthenticated({
      data: { locationHref: location.href },
    });

    if (result.action === "redirect") {
      throw redirect({ href: result.href });
    }

    return { user: result.user, session: result.session };
  },
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  return <Outlet />;
}
