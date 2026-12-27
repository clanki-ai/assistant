import { useEffect } from "react";
import { Link, createFileRoute, redirect, useRouter } from "@tanstack/react-router";

import { checkSession, openSession } from "@clanki/client/data/session";
import { isClientError, Unreachable } from "@clanki/client/errors";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { ErrorScreen } from "#/components/ErrorPage.tsx";
import { useThemeMode } from "#/lib/theme-mode.ts";
import { client } from "#/lib/client.ts";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";

let token: string | null = null;

async function redeemLink(link: string): Promise<string | null> {
  try {
    await client.run(openSession({ link }));
    return null;
  } catch (error) {
    if (isClientError(error) && !(error instanceof Unreachable)) {
      return error.message;
    }
    // The link was not used, so trying again can use it.
    token = link;
    throw error;
  }
}

export const Route = createFileRoute("/connect")({
  beforeLoad: async ({ location }) => {
    if (location.hash) {
      // Takes it out of the address and the history first, where other code could read it.
      token = location.hash;
      throw redirect({ to: "/connect", replace: true });
    }
    if (token === null) {
      if (await client.run(checkSession)) {
        throw redirect({ to: "/", replace: true });
      }
      return { problem: null, hasAccess: false };
    }
    const link = token;
    token = null;
    const problem = await redeemLink(link);
    if (problem === null) {
      throw redirect({ to: "/", replace: true });
    }
    // The link was useless, but this browser may have had access already.
    return { problem, hasAccess: (await client.run(checkSession)) !== null };
  },
  component: ConnectPage,
  errorComponent: ErrorScreen,
});

const packageLinkCommand = import.meta.env.VITE_LINK_COMMAND;

function ConnectPage() {
  const { problem, hasAccess } = Route.useRouteContext();
  useThemeMode();

  const router = useRouter();
  // The router misses a link that is opened in this tab just before its first render, so this loads it.
  // The router alone uses links: each of them works only once.
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- see above
  useEffect(() => {
    if (router.history.location.href !== router.state.location.href) {
      void router.load();
    }
  }, [router]);

  return (
    <main className="flex min-h-dvh items-center justify-center bg-sidebar px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] dark:bg-background">
      <Card className="w-full max-w-sm [--card-spacing:--spacing(6)] sm:[--card-spacing:--spacing(8)]">
        <CardHeader className="text-center">
          <p className="font-heading text-2xl font-semibold tracking-tight">Clanki</p>
          <h1 className="text-sm text-muted-foreground">
            {hasAccess ? "This browser already has access" : "This browser has no access yet"}
          </h1>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <ErrorAlert title="Could not use the link" error={problem} />
          {hasAccess ? (
            <Link to="/" className={buttonVariants({ className: "w-full" })}>
              Open Clanki
            </Link>
          ) : (
            <>
              <p>
                In the Clanki app on your computer, open Settings and choose “Connect a phone”. Scan
                the code with the camera of this device.
              </p>
              <p>
                {packageLinkCommand
                  ? "Without the app, run this on the computer that runs Clanki:"
                  : "Without the app, run this in the folder of Clanki:"}
              </p>
              <pre className="overflow-x-auto rounded-lg bg-muted px-3 py-2 font-mono select-all">
                {packageLinkCommand ?? "pnpm clanki link"}
              </pre>
              <p>Then open the link it prints in this browser. It works once, for 10 minutes.</p>
            </>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
