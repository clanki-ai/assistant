import { createFileRoute, redirect } from "@tanstack/react-router";

import GoogleSignInButton from "#/components/GoogleSignInButton.tsx";
import ThemeToggle from "#/components/ThemeToggle.tsx";
import { resolveLoginGuard } from "#/lib/auth.functions.ts";

type LoginSearch = {
  redirect?: string;
};

export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>): LoginSearch => ({
    redirect: typeof search.redirect === "string" ? search.redirect : undefined,
  }),
  beforeLoad: async ({ search }) => {
    const guard = await resolveLoginGuard({ data: { redirect: search.redirect } });

    if (guard.action === "redirect") {
      if ("href" in guard) {
        throw redirect({ href: guard.href });
      }

      throw redirect({ to: guard.to });
    }
  },
  component: LoginPage,
});

function LoginPage() {
  const { redirect: redirectTo } = Route.useSearch();

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg-base)]">
      <header className="flex items-center justify-end px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <ThemeToggle />
      </header>

      <main className="flex flex-1 items-center justify-center px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="demo-panel rise-in w-full max-w-sm space-y-6 text-center">
          <div className="space-y-2">
            <p className="demo-kicker m-0 text-xs font-semibold uppercase tracking-[0.18em]">
              Sign in
            </p>
            <h1 className="demo-title display-title m-0 text-2xl">ontology</h1>
            <p className="demo-muted m-0 text-sm leading-relaxed">
              Continue with Google to access chat and your entity explorer.
            </p>
          </div>

          <GoogleSignInButton redirectTo={redirectTo} />
        </div>
      </main>
    </div>
  );
}
