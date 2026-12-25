import { createFileRoute, redirect } from "@tanstack/react-router";

import EmailPasswordForm from "#/components/EmailPasswordForm.tsx";
import GoogleSignInButton from "#/components/GoogleSignInButton.tsx";
import ThemeToggle from "#/components/ThemeToggle.tsx";
import { isSafeRelativePath } from "#/lib/auth-config.ts";
import { getSignInOptions, resolveLoginGuard } from "#/lib/auth.functions.ts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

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

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="flex items-center justify-end px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <ThemeToggle />
      </header>

      <main className="flex flex-1 items-center justify-center px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <Card className="w-full max-w-sm">
          <CardHeader className="text-center">
            <p className="m-0 text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
              {canCreateAccount ? "Get started" : "Sign in"}
            </p>
            <CardTitle className="font-heading text-2xl">ontology</CardTitle>
            <CardDescription>
              {canCreateAccount
                ? "Create the account for this app. It will be the only one."
                : "Sign in to access chat and your entity explorer."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <EmailPasswordForm
              mode={canCreateAccount ? "create-account" : "sign-in"}
              redirectTo={redirectTo}
            />
            {google ? <GoogleSignInButton redirectTo={redirectTo} /> : null}
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
