import { RefreshCw } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";

import {
  aiSettingsQuery,
  checkLimits,
  checkProviders,
  chooseModelForNewChats,
  providersQuery,
  signOutOfProvider,
  startSignIn,
} from "@clanki/client/data/ai-provider";
import { useProviderSetup } from "@clanki/client/provider-setup";
import { useMutation, useQuery } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { ModelPicker } from "#/components/ModelPicker.tsx";
import { ConfirmDialog } from "#/components/settings/ConfirmDialog.tsx";
import { NewThread } from "#/components/settings/NewThread.tsx";
import { ProviderLimits } from "#/components/settings/ProviderLimits.tsx";
import { OtherWaysToSignIn, SignInSteps } from "#/components/settings/ProviderSignIn.tsx";
import { SettingsGroup } from "#/components/settings/SettingsGroup.tsx";
import type { ProviderInfo, SignInStepInfo } from "@clanki/contracts/api/schemas";
import { formatEntityDate } from "#/lib/entities/display.ts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
  ready: { label: "Signed in", variant: "success" },
  "signed-out": { label: "Signed out", variant: "secondary" },
  unavailable: { label: "Not available", variant: "destructive" },
  unknown: { label: "Could not check", variant: "destructive" },
} as const;

const SETUP_BADGES = {
  install: { label: "Not set up", variant: "secondary" },
  update: { label: "Needs an update", variant: "secondary" },
} as const;
const INSTALLING_BADGE = { label: "Installing", variant: "secondary" } as const;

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

  const setup = useProviderSetup(provider);
  const stateBadge = setup.setup ? SETUP_BADGES[setup.setup] : STATE_BADGES[status.state];
  const badge = setup.isInstalling ? INSTALLING_BADGE : stateBadge;
  const canSignIn = status.state === "signed-out" && !setup.isInstalling;
  const canSignOut = status.state === "ready";

  return (
    <Item role="group" aria-label={displayName}>
      <ItemContent>
        <ItemTitle>
          {displayName}
          <Badge variant={badge.variant}>{badge.label}</Badge>
        </ItemTitle>
        <ItemDescription className="line-clamp-none">
          {setup.isInstalling
            ? "This can take a few minutes. It goes on when you leave this page."
            : describeStatus(status)}
          {status.program ? (
            <span className="block">
              {status.program.name} {status.program.version} on the computer that runs Clanki
            </span>
          ) : null}
        </ItemDescription>
        <ErrorAlert title={`Could not set up ${displayName}`} error={setup.error} />
        <ErrorAlert title="Could not cancel" error={setup.cancelError} />
        <ErrorAlert title="Could not start the sign-in" error={start.error} />
        <ErrorAlert title="Could not sign out" error={leave.error} />
      </ItemContent>

      {signIn || !(canSignIn || canSignOut || setup.setup || setup.isInstalling) ? null : (
        <ItemActions>
          {setup.setup ? (
            <Button size="sm" disabled={setup.isStarting} onClick={() => setup.start(setSignIn)}>
              {setup.label}
            </Button>
          ) : null}
          {setup.isInstalling ? (
            <Button
              size="sm"
              variant="outline"
              disabled={setup.isCancelling}
              onClick={setup.cancel}
            >
              Cancel
            </Button>
          ) : null}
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
            onSignedIn={() => setSignIn(null)}
            onClose={() => setSignIn(null)}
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
