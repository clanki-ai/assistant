import { createFileRoute, redirect } from "@tanstack/react-router";

import EmailPasswordForm from "#/components/EmailPasswordForm.tsx";
import { useThemeMode } from "#/components/ThemeToggle.tsx";
import { isSafeRelativePath } from "#/lib/auth-config.ts";
import { getSignInOptions, resolveLoginGuard } from "#/lib/auth.functions.ts";
import { Card, CardContent, CardHeader } from "@/components/ui/card";

type LoginSearch = {
  redirect?: string;
};

export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>): LoginSearch => {
    const redirectParam = typeof search.redirect === "string" ? search.redirect : undefined;
    return {
      redirect: redirectParam && isSafeRelativePath(redirectParam) ? redirectParam : undefined,
    };
  },
  beforeLoad: async ({ search }) => {
    const guard = await resolveLoginGuard({ data: { redirect: search.redirect } });

    if (guard.action === "redirect") {
      if ("href" in guard) {
        throw redirect({ href: guard.href });
      }

      throw redirect({ to: guard.to });
    }
  },
  loader: () => getSignInOptions(),
  component: LoginPage,
});

function LoginPage() {
  const { redirect: redirectTo } = Route.useSearch();
  const { canCreateAccount, google } = Route.useLoaderData();
  // Follows the system theme while the page is open.
  useThemeMode();

  return (
    <main className="flex min-h-dvh items-center justify-center bg-sidebar px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] dark:bg-background">
      <Card className="w-full max-w-sm [--card-spacing:--spacing(6)] sm:[--card-spacing:--spacing(8)]">
        <CardHeader className="text-center">
          <p className="font-heading text-2xl font-semibold tracking-tight">Clanki</p>
          <h1 className="text-sm text-muted-foreground">
            {canCreateAccount ? "Create your account" : "Sign in"}
          </h1>
        </CardHeader>
        <CardContent>
          <EmailPasswordForm
            mode={canCreateAccount ? "create-account" : "sign-in"}
            google={google}
            redirectTo={redirectTo}
          />
        </CardContent>
      </Card>
    </main>
  );
}
