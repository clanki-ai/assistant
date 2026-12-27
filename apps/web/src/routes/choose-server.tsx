import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

import {
  connectDesktop,
  describeLink,
  loadDesktopConnection,
  retryDesktop,
  returnToOwnServer,
} from "@clanki/client/data/desktop";
import { ClientContext, useMutation } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { ErrorScreen } from "#/components/ErrorPage.tsx";
import { ConfirmDialog } from "#/components/settings/ConfirmDialog.tsx";
import { client } from "#/lib/client.ts";
import { useThemeMode } from "#/lib/theme-mode.ts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Only the desktop app opens this, and answers its requests itself. */
export const Route = createFileRoute("/choose-server")({
  loader: () => client.run(loadDesktopConnection),
  component: () => (
    <ClientContext value={client}>
      <ChooseServerPage />
    </ClientContext>
  ),
  errorComponent: ErrorScreen,
});

function ChooseServerPage() {
  useThemeMode();
  const { link: openedLink, problem, isElsewhere } = Route.useLoaderData();
  const [link, setLink] = useState(openedLink ?? "");
  const [server, setServer] = useState<string | null>(null);
  const describe = useMutation(describeLink);
  const connect = useMutation(connectDesktop);
  const retry = useMutation(retryDesktop);
  const goBack = useMutation(returnToOwnServer);
  const isBusy = [describe, connect, retry, goBack].some(({ isPending }) => isPending);

  return (
    <main className="flex min-h-dvh flex-col justify-center gap-6 bg-background p-6 text-sm text-foreground">
      <ErrorAlert
        title={problem?.title ?? ""}
        error={problem?.message}
        action={
          <Button variant="outline" size="sm" disabled={isBusy} onClick={() => retry.run()}>
            {retry.isPending ? "Trying…" : "Try again"}
          </Button>
        }
      />
      <ErrorAlert title="Could not try again" error={retry.error} />
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          connect.reset();
          describe.run(link, { onSuccess: (found) => setServer(found.server) });
        }}
      >
        <h1 className="font-heading text-lg font-semibold">Connect to a server</h1>
        <p>
          Use the Clanki that runs on another computer. There, open Settings, choose “Connect a
          phone or another computer” under Account, and copy the link.
        </p>
        <label className="block space-y-1.5">
          <span>Link</span>
          <Input
            value={link}
            onChange={({ target }) => setLink(target.value)}
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <Button type="submit" disabled={isBusy || link.trim() === ""}>
          {connect.isPending ? "Connecting…" : "Connect"}
        </Button>
        <ErrorAlert title="Could not connect" error={describe.error ?? connect.error} />
      </form>
      {isElsewhere ? (
        <div className="space-y-2 border-t pt-6">
          <p>Or go back to the Clanki and the data on this computer.</p>
          <Button variant="outline" disabled={isBusy} onClick={() => goBack.run()}>
            {goBack.isPending ? "Starting Clanki…" : "Use this computer"}
          </Button>
          <ErrorAlert title="Could not go back" error={goBack.error} />
        </div>
      ) : null}
      <ConfirmDialog
        open={server !== null}
        onOpenChange={() => setServer(null)}
        title="Connect to this server?"
        action="Yes, connect"
        onConfirm={() => connect.run(link)}
      >
        This is {server}. Only connect with a link that you just made on your own computer. Clanki
        and its automations then stop on this computer, until you choose “Use this computer”.
      </ConfirmDialog>
    </main>
  );
}
