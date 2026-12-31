import { useEffect, useEffectEvent, useState } from "react";
import { View } from "react-native";

import {
  cancelSignIn,
  keepWaitingForSignIn,
  signOutOfProvider,
  startSignIn,
  submitSignInCode,
} from "@clanki/client/data/ai-provider";
import { useProviderSetup } from "@clanki/client/provider-setup";
import { useMutation } from "@clanki/client/react";
import type { ProviderInfo, SignInStepInfo } from "@clanki/contracts/api/schemas";
import { BodyText } from "#/components/body-text.tsx";
import { Button } from "#/components/button.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { OpenPage } from "#/components/open-page.tsx";
import { ProviderLimits } from "#/components/provider-limits.tsx";
import { InfoRow, RowAction } from "#/components/section.tsx";
import { TextField } from "#/components/text-field.tsx";
import { choose, confirm } from "#/lib/ask.ts";

function describeStatus(status: ProviderInfo["status"]): string {
  if (status.state !== "ready") {
    return status.message;
  }
  return status.account ? `Signed in as ${status.account}` : "Signed in";
}

export function ProviderAccount({ provider }: { provider: ProviderInfo }) {
  const { name, displayName, status, sharesSignIn, signInMethods, signIn } = provider;
  const start = useMutation(startSignIn);
  const wait = useMutation(keepWaitingForSignIn);
  const cancel = useMutation(cancelSignIn);
  const leave = useMutation(signOutOfProvider);

  const url = signIn?.url;
  const waitNow = useEffectEvent(() => wait.run(name));
  const stopWaiting = useEffectEvent(() => {
    // Cancelling also takes away why the sign-in failed.
    if (wait.isPending) {
      wait.cancel();
    }
  });
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- holds the request while the sign-in is shown
  useEffect(() => {
    if (url !== undefined) {
      waitNow();
    }
    return () => stopWaiting();
  }, [url]);

  const setup = useProviderSetup(provider);
  const signInWith = (method: string | null) => start.run({ provider: name, method });
  const [usual] = signInMethods;

  return (
    <InfoRow
      title={displayName}
      detail={
        setup.isInstalling
          ? "Installing. This can take a few minutes, and goes on when you leave this page."
          : describeStatus(status)
      }
    >
      <ErrorAlert title={`Could not set up ${displayName}`} error={setup.error} />
      <ErrorAlert title="Could not cancel" error={setup.cancelError} />
      {setup.setup ? (
        <Button
          isPrimary
          isSmall
          label={setup.label}
          isDisabled={setup.isStarting}
          onPress={() => setup.start()}
        />
      ) : null}
      {setup.isInstalling ? (
        <Button isSmall label="Cancel" isDisabled={setup.isCancelling} onPress={setup.cancel} />
      ) : null}
      {status.state === "ready" ? <ProviderLimits provider={name} /> : null}
      {start.error ? <ErrorAlert title="Could not start the sign-in" error={start.error} /> : null}
      {wait.error ? <ErrorAlert title="Could not sign in" error={wait.error} /> : null}
      {cancel.error ? (
        <ErrorAlert title="Could not cancel the sign-in" error={cancel.error} />
      ) : null}
      {leave.error ? <ErrorAlert title="Could not sign out" error={leave.error} /> : null}
      {signIn ? (
        <SignInSteps
          key={signIn.url}
          provider={provider}
          step={signIn}
          isCancelling={cancel.isPending}
          onCancel={() => {
            // Or it would say that the sign-in failed.
            wait.cancel();
            cancel.run(name);
          }}
        />
      ) : status.state === "signed-out" && !setup.isInstalling ? (
        <Button
          isPrimary
          isSmall
          label={start.isPending ? "Starting…" : "Sign in"}
          isDisabled={start.isPending}
          onPress={() => {
            wait.reset();
            if (usual && signInMethods.length > 1) {
              choose(
                `Sign in to ${displayName}`,
                signInMethods.map(({ id, name: label }) => ({ value: id, label })),
                signInWith,
              );
            } else {
              signInWith(null);
            }
          }}
        />
      ) : null}
      {status.state === "ready" && !signIn ? (
        <View style={{ flexDirection: "row" }}>
          <RowAction
            isDestructive
            label={leave.isPending ? "Signing out…" : "Sign out"}
            spokenLabel={`Sign out of ${displayName}`}
            isDisabled={leave.isPending}
            onPress={() =>
              confirm({
                title: `Sign out of ${displayName}?`,
                message: sharesSignIn
                  ? `This also signs out ${displayName}’s own program on the computer that runs Clanki.`
                  : "Clanki cannot use it until you sign in again.",
                action: "Sign out",
                onConfirm: () => leave.run(name),
              })
            }
          />
        </View>
      ) : null}
    </InfoRow>
  );
}

type SignInStepsProps = {
  provider: ProviderInfo;
  step: SignInStepInfo;
  isCancelling: boolean;
  onCancel: () => void;
};

function SignInSteps({
  provider: { name, displayName },
  step: { url, needsCode },
  isCancelling,
  onCancel,
}: SignInStepsProps) {
  const [code, setCode] = useState("");
  const submit = useMutation(submitSignInCode);
  return (
    <View style={{ gap: 12 }}>
      <BodyText>{`1. Open the sign-in page of ${displayName} and sign in.`}</BodyText>
      <OpenPage isPrimary label="Open sign-in page" url={url} />
      {needsCode ? (
        <>
          <BodyText>2. Paste the code that the page shows.</BodyText>
          <TextField
            accessibilityLabel="Code"
            placeholder="Code"
            value={code}
            onChangeText={setCode}
          />
          <ErrorAlert title="Could not send the code" error={submit.error} />
          <Button
            isPrimary
            isSmall
            label={submit.isSuccess ? "Checking…" : "Continue"}
            isDisabled={!code.trim() || submit.isPending || submit.isSuccess}
            onPress={() => submit.run({ provider: name, code })}
          />
        </>
      ) : (
        <BodyText>2. Come back here. Clanki notices when you are done.</BodyText>
      )}
      <Button isSmall label="Cancel sign-in" isDisabled={isCancelling} onPress={onCancel} />
    </View>
  );
}
