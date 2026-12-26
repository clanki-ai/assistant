import { ExternalLink, RefreshCw } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";

import {
  cancelSignIn,
  checkProviders,
  chooseModel,
  chooseProvider,
  getChosenModel,
  modelsQuery,
  providersQuery,
  signOutOfProvider,
  startSignIn,
  submitSignInCode,
  waitForSignIn,
} from "@clanki/client/data/ai-provider";
import { useMutation, useQuery } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import type { ProviderInfo, SignInStepInfo } from "@clanki/contracts/api/schemas";
import { formatEntityDate } from "#/lib/entities/display.ts";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export function ProvidersSection() {
  const { data, error, isLoading } = useQuery(providersQuery());
  const check = useMutation(checkProviders);
  const checkNow = useEffectEvent(() => check.run());

  // Each time the section opens, and never by itself after that.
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
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={isLoading}
          onClick={() => check.run()}
        >
          <RefreshCw className={isLoading ? "animate-spin" : ""} aria-hidden />
          Check again
        </Button>
      </div>
      <ErrorAlert title="Could not check the providers" error={error} />
      {data?.every(({ isChosen }) => !isChosen) ? (
        <Alert>
          <AlertDescription>
            No provider is in use yet. Choose one to use chat and AI steps in automations.
          </AlertDescription>
        </Alert>
      ) : null}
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
  const { name, displayName, status, isChosen } = provider;
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);
  const [signIn, setSignIn] = useState<SignInStepInfo | null>(provider.signIn);
  const choose = useMutation(chooseProvider);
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
          {isChosen ? <Badge>In use for chat and automations</Badge> : null}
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

      {isChosen || signIn ? (
        <CardContent className="flex flex-col gap-3">
          {isChosen ? <ModelChoice provider={provider} /> : null}
          {signIn ? (
            <SignInSteps provider={provider} step={signIn} onEnd={() => setSignIn(null)} />
          ) : null}
        </CardContent>
      ) : null}
      <div className="flex flex-col gap-2 px-(--card-spacing) empty:hidden">
        <ErrorAlert title="Could not start the sign-in" error={start.error} />
        <ErrorAlert title="Could not sign out" error={leave.error} />
        <ErrorAlert title="Could not use this provider" error={choose.error} />
      </div>

      {signIn || (isChosen && !canSignIn && !canSignOut) ? null : (
        <CardFooter className="flex-wrap gap-2">
          {canSignIn ? (
            <Button
              type="button"
              size="sm"
              disabled={start.isPending}
              onClick={() => start.run(name, { onSuccess: setSignIn })}
            >
              {start.isPending ? "Starting…" : "Sign in"}
            </Button>
          ) : null}
          {isChosen ? null : (
            <Button
              type="button"
              size="sm"
              variant={status.state === "ready" ? "default" : "outline"}
              disabled={choose.isPending || status.state === "unavailable"}
              onClick={() => choose.run(name)}
            >
              Use this provider
            </Button>
          )}
          {canSignOut ? (
            <Button
              type="button"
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

      <AlertDialog open={confirmingSignOut} onOpenChange={setConfirmingSignOut}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Sign out of {displayName} on the server?</AlertDialogTitle>
            <AlertDialogDescription>
              Clanki shares this sign-in with {displayName}’s own program. That is signed out too,
              for everything else that uses it on the server.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmingSignOut(false);
                leave.run(name);
              }}
            >
              Sign out
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

/** The browser of the user can be on another machine than the server, so both steps work from here. */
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

  // One long request, which answers when the user is done.
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- holds the request while the sign-in is shown
  useEffect(() => {
    wait();
    return () => stopWaiting();
  }, []);

  if (outcome.error && !cancel.isPending) {
    return (
      <div className="flex flex-col items-start gap-3">
        <ErrorAlert title="Could not sign in" error={outcome.error} />
        <Button type="button" size="sm" variant="outline" onClick={onEnd}>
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
        type="button"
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

const MODEL_PURPOSES = [
  { purpose: "chat", label: "Chat model" },
  { purpose: "automation", label: "Automation model" },
] as const;

function ModelChoice({ provider }: { provider: ProviderInfo }) {
  const { name, status } = provider;
  const { data: available, error } = useQuery(status.state === "ready" ? modelsQuery(name) : null);
  const choose = useMutation(chooseModel);

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        {MODEL_PURPOSES.map(({ purpose, label }) => {
          const chosen = getChosenModel(provider, purpose, available);
          const items = available?.map(({ id, name: modelName }) => ({
            value: id,
            label: modelName,
          }));
          // Keeps a choice visible that the provider no longer offers, or did not tell yet.
          const options =
            chosen && !items?.some(({ value }) => value === chosen)
              ? [{ value: chosen, label: chosen }, ...(items ?? [])]
              : (items ?? []);
          const id = `${name}-${purpose}-model`;
          return (
            <div key={purpose} className="flex flex-col gap-1.5 text-muted-foreground">
              <Label htmlFor={id} className="font-normal">
                {label}
              </Label>
              <Select
                items={options}
                value={chosen ?? null}
                disabled={!available || choose.isPending}
                onValueChange={(model) => {
                  if (model && model !== chosen) {
                    choose.run({ provider: name, purpose, model });
                  }
                }}
              >
                <SelectTrigger id={id} className="w-full text-foreground">
                  <SelectValue placeholder="No models loaded" />
                </SelectTrigger>
                <SelectContent>
                  {options.map(({ value, label: optionLabel }) => (
                    <SelectItem key={value} value={value}>
                      {optionLabel}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          );
        })}
      </div>
      <ErrorAlert title="Could not load the models" error={error} />
      <ErrorAlert title="Could not change the model" error={choose.error} />
    </>
  );
}
