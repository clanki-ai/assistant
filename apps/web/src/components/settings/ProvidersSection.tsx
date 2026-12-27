import { ExternalLink, RefreshCw } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";

import {
  aiSettingsQuery,
  cancelSignIn,
  checkLimits,
  checkProviders,
  chooseModelForNewChats,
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
import { NewThread } from "#/components/settings/NewThread.tsx";
import { ProviderLimits } from "#/components/settings/ProviderLimits.tsx";
import { SettingsGroup } from "#/components/settings/SettingsGroup.tsx";
import type { ProviderInfo, SignInStepInfo } from "@clanki/contracts/api/schemas";
import { formatEntityDate } from "#/lib/entities/display.ts";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";

export function ProvidersSection() {
  const { data, error, isLoading } = useQuery(providersQuery());
  const check = useMutation(checkProviders);
  const checkLimitsAgain = useMutation(checkLimits);
  const checkNow = useEffectEvent(() => check.run());

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- asks the server for the state of now
  useEffect(() => {
    checkNow();
  }, []);

  return (
    <>
      {data?.some(({ status }) => status.state === "ready") ? <ModelSettings /> : null}
      <SettingsGroup
        title="Available AI"
        action={
          <Button
            size="sm"
            variant="outline"
            disabled={isLoading}
            onClick={() => {
              check.run();
              for (const { name } of data ?? []) {
                checkLimitsAgain.run(name);
              }
            }}
          >
            <RefreshCw className={isLoading ? "animate-spin" : ""} aria-hidden />
            Check again
          </Button>
        }
        problem={<ErrorAlert title="Could not check the AI" error={error} />}
      >
        {data ? (
          data.map((provider) => <ProviderItem key={provider.name} provider={provider} />)
        ) : error ? null : (
          <Item className="text-muted-foreground">Checking…</Item>
        )}
      </SettingsGroup>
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

function ProviderItem({ provider }: { provider: ProviderInfo }) {
  const { name, displayName, status, signInMethods } = provider;
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);
  const [signIn, setSignIn] = useState<SignInStepInfo | null>(provider.signIn);
  const leave = useMutation(signOutOfProvider);
  const start = useMutation(startSignIn);
  const [method, setMethod] = useState<string | null>(null);
  const signInWith = (chosen: string | null) =>
    start.run(
      { provider: name, method: chosen },
      {
        onSuccess: (step) => {
          setMethod(chosen);
          setSignIn(step);
        },
      },
    );

  const badge = STATE_BADGES[status.state];
  const canSignIn = status.state === "signed-out";
  const canSignOut = status.state === "ready";

  return (
    <Item role="group" aria-label={displayName}>
      <ItemContent>
        <ItemTitle>
          {displayName}
          <Badge variant={badge.variant}>{badge.label}</Badge>
        </ItemTitle>
        <ItemDescription className="line-clamp-none">
          {describeStatus(status)}
          {status.program ? (
            <span className="block">
              {status.program.name} {status.program.version} on the computer that runs Clanki
            </span>
          ) : null}
        </ItemDescription>
        <ErrorAlert title="Could not start the sign-in" error={start.error} />
        <ErrorAlert title="Could not sign out" error={leave.error} />
      </ItemContent>

      {signIn || !(canSignIn || canSignOut) ? null : (
        <ItemActions>
          {canSignIn ? (
            <Button size="sm" disabled={start.isPending} onClick={() => signInWith(null)}>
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
        </ItemActions>
      )}
      {status.state === "ready" ? (
        <div className="basis-full">
          <ProviderLimits provider={name} />
        </div>
      ) : null}
      {signIn ? (
        <div className="basis-full">
          <SignInSteps
            key={signIn.url}
            provider={provider}
            step={signIn}
            isReplaced={start.isPending}
            onEnd={() => setSignIn(null)}
          />
        </div>
      ) : null}
      {signIn || canSignIn ? (
        <OtherWaysToSignIn
          methods={signInMethods.filter(({ id }) => id !== (method ?? signInMethods[0]?.id))}
          disabled={start.isPending}
          onPick={signInWith}
        />
      ) : null}

      <ConfirmDialog
        open={confirmingSignOut}
        onOpenChange={setConfirmingSignOut}
        title={`Sign out of ${displayName}?`}
        action="Sign out"
        onConfirm={() => leave.run(name)}
      >
        This also signs out {displayName}’s own program on the computer that runs Clanki.
      </ConfirmDialog>
    </Item>
  );
}

function OtherWaysToSignIn({
  methods,
  disabled,
  onPick,
}: {
  methods: ProviderInfo["signInMethods"];
  disabled: boolean;
  onPick: (method: string) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  if (methods.length === 0) {
    return null;
  }
  return (
    <div className="flex basis-full flex-col items-start gap-3">
      <button
        type="button"
        className="text-muted-foreground underline underline-offset-4 hover:text-foreground"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
      >
        Other ways to sign in
      </button>
      {isOpen ? (
        <div className="flex flex-wrap gap-2">
          {methods.map(({ id, name }) => (
            <Button
              key={id}
              size="sm"
              variant="outline"
              disabled={disabled}
              onClick={() => onPick(id)}
            >
              {name}
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Only a guess, because the address may be that of a tunnel. */
function isOnServer(): boolean {
  const { hostname } = window.location;
  return ["127.0.0.1", "[::1]", "localhost"].includes(hostname) || hostname.endsWith(".localhost");
}

function SignInSteps({
  provider: { name, displayName },
  step,
  isReplaced,
  onEnd,
}: {
  provider: ProviderInfo;
  step: SignInStepInfo;
  /** Another way to sign in is starting, which cancels this one. */
  isReplaced: boolean;
  onEnd: () => void;
}) {
  const [code, setCode] = useState("");
  const [usesCode, setUsesCode] = useState(() => !isOnServer());
  const localUrl = usesCode ? null : step.localUrl;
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

  if (outcome.error && !cancel.isPending && !isReplaced) {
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
      <p className="m-0">1. Open the sign-in page of {displayName} and sign in.</p>
      <a
        href={localUrl ?? step.url}
        target="_blank"
        rel="noopener noreferrer"
        className={buttonVariants({ size: "sm" })}
      >
        <ExternalLink aria-hidden />
        Open sign-in page
      </a>
      {step.needsCode && !localUrl ? (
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
        <p className="m-0">
          2. Come back here.
          {localUrl ? (
            <>
              {" Did the page not load? "}
              <button
                type="button"
                className="underline underline-offset-4"
                onClick={() => setUsesCode(true)}
              >
                Sign in with a code
              </button>
            </>
          ) : null}
        </p>
      )}
      <ErrorAlert title="Could not send the code" error={submit.error} />
      <ErrorAlert title="Could not cancel the sign-in" error={cancel.error} />
      <Button
        size="sm"
        variant="outline"
        disabled={cancel.isPending}
        onClick={() => cancel.run(name, { onSuccess: onEnd })}
      >
        Cancel sign-in
      </Button>
    </div>
  );
}

function ModelSettings() {
  const { data: settings, error } = useQuery(aiSettingsQuery());
  const choose = useMutation(chooseModelForNewChats);

  if (!settings && !error) {
    return null;
  }
  return (
    <SettingsGroup
      title="New thread"
      problem={<ErrorAlert title="Could not load the chosen model" error={error} />}
    >
      {settings ? (
        <Item>
          <ItemContent>
            <ItemTitle>Model</ItemTitle>
            <ItemDescription>You can pick another one in the chat.</ItemDescription>
            <ErrorAlert title="Could not change the model" error={choose.error} />
          </ItemContent>
          <ItemActions className="min-w-0">
            <ModelPicker
              label="Model for a new thread"
              value={settings.chat}
              variant="outline"
              onChoose={(choice) => choose.run(choice)}
            />
          </ItemActions>
        </Item>
      ) : null}
      <NewThread />
    </SettingsGroup>
  );
}
