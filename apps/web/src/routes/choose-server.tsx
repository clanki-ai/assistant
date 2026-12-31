import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

import {
  connectDesktop,
  describeLink,
  loadDesktopConnection,
  retryDesktop,
  runOnThisComputer,
} from "@clanki/client/data/desktop";
import { WHERE_TO_GET_A_LINK } from "@clanki/client/pairing-link";
import { ClientContext, useMutation } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { ErrorScreen } from "#/components/ErrorPage.tsx";
import { ConfirmDialog } from "#/components/settings/ConfirmDialog.tsx";
import { client } from "#/lib/client.ts";
import { useThemeMode } from "#/lib/theme-mode.ts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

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
  const { link, uses } = Route.useLoaderData();
  const [isConnecting, setIsConnecting] = useState(uses !== "nothing" || link !== null);
  const [hasSwitched, setHasSwitched] = useState(false);
  const local = useMutation(runOnThisComputer);
  const switchTo = (step: "welcome" | "connect") => {
    setIsConnecting(step === "connect");
    setHasSwitched(true);
  };

  return (
    <main className="flex min-h-dvh flex-col justify-center gap-6 bg-background p-6 text-sm text-foreground">
      <div
        key={isConnecting ? "connect" : "welcome"}
        className={cn(
          "flex flex-col gap-6",
          hasSwitched &&
            "animate-in duration-200 ease-out fade-in-0 slide-in-from-bottom-2 motion-reduce:slide-in-from-bottom-0",
        )}
      >
        {isConnecting ? (
          <ConnectForm
            isDisabled={local.isPending}
            onBack={uses === "nothing" ? () => switchTo("welcome") : null}
          />
        ) : (
          <Welcome
            isStarting={local.isPending}
            onRunHere={() => local.run()}
            onConnect={() => switchTo("connect")}
          />
        )}
      </div>
      {uses === "elsewhere" ? (
        <div className="border-t pt-6">
          <Button variant="outline" disabled={local.isPending} onClick={() => local.run()}>
            {local.isPending ? "Starting Clanki…" : "Use this computer"}
          </Button>
        </div>
      ) : null}
      <ErrorAlert title="Could not use this computer" error={local.error} />
    </main>
  );
}

type WelcomeProps = { isStarting: boolean; onRunHere: () => void; onConnect: () => void };

function Welcome({ isStarting, onRunHere, onConnect }: WelcomeProps) {
  return (
    <>
      <h1 className="font-heading text-lg font-semibold">Welcome to Clanki</h1>
      <div className="space-y-2">
        <Button className="w-full" disabled={isStarting} onClick={onRunHere}>
          {isStarting ? "Starting Clanki…" : "Use this computer"}
        </Button>
        <p className="text-muted-foreground">
          Clanki runs here while this computer is on, and starts when you log in.
        </p>
      </div>
      <div className="space-y-2">
        <Button className="w-full" variant="outline" disabled={isStarting} onClick={onConnect}>
          Connect to my Clanki
        </Button>
        <p className="text-muted-foreground">It already runs on another computer or server.</p>
      </div>
    </>
  );
}

/** `onBack` leads to the choice of the first start. */
function ConnectForm({ isDisabled, onBack }: { isDisabled: boolean; onBack: (() => void) | null }) {
  const { link: openedLink, problem, uses } = Route.useLoaderData();
  const [link, setLink] = useState(openedLink ?? "");
  const [server, setServer] = useState<string | null>(null);
  const describe = useMutation(describeLink);
  const connect = useMutation(connectDesktop);
  const retry = useMutation(retryDesktop);
  const isBusy = isDisabled || [describe, connect, retry].some(({ isPending }) => isPending);

  return (
    <>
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
        <h1 className="font-heading text-lg font-semibold">Connect to my Clanki</h1>
        <p>{WHERE_TO_GET_A_LINK}</p>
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
        <div className="flex gap-2">
          <Button type="submit" disabled={isBusy || link.trim() === ""}>
            {connect.isPending ? "Connecting…" : "Connect"}
          </Button>
          {onBack ? (
            <Button variant="outline" disabled={isBusy} onClick={onBack}>
              Back
            </Button>
          ) : null}
        </div>
        <ErrorAlert title="Could not connect" error={describe.error ?? connect.error} />
      </form>
      <ConfirmDialog
        open={server !== null}
        onOpenChange={() => setServer(null)}
        title="Connect to this Clanki?"
        action="Yes, connect"
        onConfirm={() => connect.run(link)}
      >
        It is {server}. Only connect with a link that you just made yourself.
        {uses === "this-computer"
          ? " Clanki and its automations then stop on this computer, until you choose “Use this computer”."
          : null}
      </ConfirmDialog>
    </>
  );
}
