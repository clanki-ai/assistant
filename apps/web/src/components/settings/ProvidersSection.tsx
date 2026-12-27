import { ExternalLink, RefreshCw } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";

import {
  aiSettingsQuery,
  cancelSignIn,
  checkProviders,
  chooseModel,
  providersQuery,
  signOutOfProvider,
  startSignIn,
  submitSignInCode,
  waitForSignIn,
} from "@clanki/client/data/ai-provider";
import { useMutation, useQuery } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { ModelPicker } from "#/components/ModelPicker.tsx";
import { ConfirmDialog } from "#/components/settings/ConfirmDialog.tsx";
import type { ProviderInfo, SignInStepInfo } from "@clanki/contracts/api/schemas";
import { formatEntityDate } from "#/lib/entities/display.ts";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";

export function ProvidersSection() {
  const { data, error, isLoading } = useQuery(providersQuery());
  const check = useMutation(checkProviders);
  const checkNow = useEffectEvent(() => check.run());

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- asks the server for the state of now
  useEffect(() => {
    checkNow();
  }, []);

  return (
    <>
      <div className="flex items-start justify-between gap-4">
        <p className="m-0 text-sm text-muted-foreground">
          The AI behind chat and automations. It runs on the server, with your own account.
        </p>
        <Button size="sm" variant="outline" disabled={isLoading} onClick={() => check.run()}>
          <RefreshCw className={isLoading ? "animate-spin" : ""} aria-hidden />
          Check again
        </Button>
      </div>
      <ErrorAlert title="Could not check the providers" error={error} />
      {data?.some(({ status }) => status.state === "ready") ? <ModelSettings /> : null}
      {data ? (
        data.map((provider) => <ProviderCard key={provider.name} provider={provider} />)
      ) : error ? null : (
        <p className="m-0 text-muted-foreground">Checking the providers on the server…</p>
      )}
    </>
  );
}

const STATE_BADGES = {
  ready: { label: "Signed in", variant: "secondary" },
  "signed-out": { label: "Signed out", variant: "outline" },
  unavailable: { label: "Not available", variant: "destructive" },
  unknown: { label: "Could not check", variant: "destructive" },
} as const;

function describeStatus(status: ProviderInfo["status"]): string {
  if (status.state !== "ready") {
    return status.message;
  }
  return [
    `Signed in${status.account ? ` as ${status.account}` : ""}${status.login ? ` (${status.login})` : ""}`,
    status.expiresAt && `until ${formatEntityDate(status.expiresAt)}`,
  ]
    .filter(Boolean)
    .join(", ");
}

function ProviderCard({ provider }: { provider: ProviderInfo }) {
  const { name, displayName, status } = provider;
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);
  const [signIn, setSignIn] = useState<SignInStepInfo | null>(provider.signIn);
  const leave = useMutation(signOutOfProvider);
  const start = useMutation(startSignIn);

  const badge = STATE_BADGES[status.state];
  const canSignIn = status.state === "signed-out";
  const canSignOut = status.state === "ready";

  return (
    <Card size="sm" className="shrink-0" role="group" aria-label={displayName}>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {displayName}
          <Badge variant={badge.variant}>{badge.label}</Badge>
        </CardTitle>
        <CardDescription>
          {describeStatus(status)}
          {status.program ? (
            <span className="block">
              {status.program.name} {status.program.version} on the server
            </span>
          ) : null}
        </CardDescription>
      </CardHeader>

      {signIn ? (
        <CardContent>
          <SignInSteps provider={provider} step={signIn} onEnd={() => setSignIn(null)} />
        </CardContent>
      ) : null}
      <div className="flex flex-col gap-2 px-(--card-spacing) empty:hidden">
        <ErrorAlert title="Could not start the sign-in" error={start.error} />
        <ErrorAlert title="Could not sign out" error={leave.error} />
      </div>

      {signIn || !(canSignIn || canSignOut) ? null : (
        <CardFooter className="flex-wrap gap-2">
          {canSignIn ? (
            <Button
              size="sm"
              disabled={start.isPending}
              onClick={() => start.run(name, { onSuccess: setSignIn })}
            >
              {start.isPending ? "Starting…" : "Sign in"}
            </Button>
          ) : null}
          {canSignOut ? (
            <Button
              size="sm"
              variant="outline"
              disabled={leave.isPending}
              onClick={() => (provider.sharesSignIn ? setConfirmingSignOut(true) : leave.run(name))}
            >
              Sign out
            </Button>
          ) : null}
        </CardFooter>
      )}

      <ConfirmDialog
        open={confirmingSignOut}
        onOpenChange={setConfirmingSignOut}
        title={`Sign out of ${displayName} on the server?`}
        action="Sign out"
        onConfirm={() => leave.run(name)}
      >
        Clanki shares this sign-in with {displayName}’s own program. That is signed out too, for
        everything else that uses it on the server.
      </ConfirmDialog>
    </Card>
  );
}

function SignInSteps({
  provider: { name, displayName },
  step,
  onEnd,
}: {
  provider: ProviderInfo;
  step: SignInStepInfo;
  onEnd: () => void;
}) {
  const [code, setCode] = useState("");
  const submit = useMutation(submitSignInCode);
  const cancel = useMutation(cancelSignIn);
  const outcome = useMutation(waitForSignIn);
  const wait = useEffectEvent(() => outcome.run(name, { onSuccess: onEnd }));
  const stopWaiting = useEffectEvent(() => outcome.cancel());

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- holds the request while the sign-in is shown
  useEffect(() => {
    wait();
    return () => stopWaiting();
  }, []);

  if (outcome.error && !cancel.isPending) {
    return (
      <div className="flex flex-col items-start gap-3">
        <ErrorAlert title="Could not sign in" error={outcome.error} />
        <Button size="sm" variant="outline" onClick={onEnd}>
          Close
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-start gap-3 rounded-2xl bg-muted/50 p-4">
      <p className="m-0">
        1. Open the sign-in page of {displayName} and approve Clanki. Any browser will do.
      </p>
      <a
        href={step.url}
        target="_blank"
        rel="noopener noreferrer"
        className={buttonVariants({ size: "sm" })}
      >
        <ExternalLink aria-hidden />
        Open sign-in page
      </a>
      {step.needsCode ? (
        <form
          className="flex w-full flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            submit.run({ provider: name, code });
          }}
        >
          <label htmlFor={`${name}-code`}>2. Paste the code that the page shows.</label>
          <div className="flex gap-2">
            <Input
              id={`${name}-code`}
              value={code}
              onChange={(event) => setCode(event.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
            <Button
              type="submit"
              size="sm"
              disabled={!code.trim() || submit.isPending || submit.isSuccess}
            >
              {submit.isSuccess ? "Checking…" : "Continue"}
            </Button>
          </div>
        </form>
      ) : (
        <p className="m-0">2. Come back here. This page notices when you are done.</p>
      )}
      <ErrorAlert title="Could not send the code" error={submit.error} />
      <ErrorAlert title="Could not cancel the sign-in" error={cancel.error} />
      <Button
        size="sm"
        variant="ghost"
        disabled={cancel.isPending}
        onClick={() => cancel.run(name, { onSuccess: onEnd })}
      >
        Cancel
      </Button>
    </div>
  );
}

const PURPOSES = [
  {
    purpose: "chat",
    title: "New chats",
    description: "You can pick another model in each chat.",
  },
  {
    purpose: "automation",
    title: "Automations",
    description: "For the steps that ask the AI.",
  },
] as const;

function ModelSettings() {
  const { data: settings, error } = useQuery(aiSettingsQuery());
  const choose = useMutation(chooseModel);

  return (
    <>
      <ErrorAlert title="Could not load the chosen models" error={error} />
      {settings
        ? PURPOSES.map(({ purpose, title, description }) => (
            <Item key={purpose}>
              <ItemContent>
                <ItemTitle>{title}</ItemTitle>
                <ItemDescription>{description}</ItemDescription>
              </ItemContent>
              <ItemActions className="min-w-0">
                <ModelPicker
                  label={`Model for ${title.toLowerCase()}`}
                  value={settings[purpose]}
                  variant="outline"
                  onChoose={(choice) => choose.run({ purpose, choice })}
                />
              </ItemActions>
            </Item>
          ))
        : null}
      <ErrorAlert title="Could not change the model" error={choose.error} />
    </>
  );
}
