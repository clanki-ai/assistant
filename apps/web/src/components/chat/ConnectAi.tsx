import { type ReactNode, useEffect, useEffectEvent, useState } from "react";

import {
  aiSettingsQuery,
  connectAi,
  loadProvidersAgain,
  providersQuery,
  startSignIn,
} from "@clanki/client/data/ai-provider";
import { useProviderSetup } from "@clanki/client/provider-setup";
import { useMutation, useQuery } from "@clanki/client/react";
import type { AiProblem, ProviderInfo, SignInStepInfo } from "@clanki/contracts/api/schemas";
import type { ModelChoice } from "@clanki/contracts/providers/model";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { PageBar } from "#/components/Page.tsx";
import { ProviderIcon } from "#/components/ProviderIcon.tsx";
import { OtherWaysToSignIn, SignInSteps } from "#/components/settings/ProviderSignIn.tsx";
import { Button } from "@/components/ui/button";

type Step =
  | { type: "choose" }
  | { type: "sign-in"; name: string; signIn: SignInStepInfo; method: string | null }
  /** Such as when its program is not installed. */
  | { type: "unavailable"; name: string }
  | { type: "check"; name: string };

function getFirstStep(providers: readonly ProviderInfo[], chosen: ModelChoice | null): Step {
  // The page can load again while the user signs in.
  const open = providers.find(({ signIn }) => signIn !== null);
  if (open?.signIn) {
    return { type: "sign-in", name: open.name, signIn: open.signIn, method: null };
  }
  const installing = providers.find(({ install }) => install?.state === "running");
  if (installing) {
    return { type: "unavailable", name: installing.name };
  }
  const found = providers.find(({ name }) => name === chosen?.provider);
  return found && (found.status.state === "ready" || found.status.state === "unknown")
    ? { type: "check", name: found.name }
    : { type: "choose" };
}

/** In place of the chat, which cannot answer without an AI. */
export function ConnectAi({ onEnd }: { onEnd: () => void }) {
  const providers = useQuery(providersQuery());
  const settings = useQuery(aiSettingsQuery());

  return (
    <div className="flex min-h-dvh flex-col">
      <PageBar>
        <h1 className="m-0 truncate font-heading text-base font-medium">Chat</h1>
      </PageBar>
      <div className="m-auto flex w-full max-w-sm flex-col gap-6 p-4 pb-16 text-sm">
        {providers.data && settings.data ? (
          <Steps
            providers={providers.data}
            firstStep={getFirstStep(providers.data, settings.data.chat)}
            onEnd={onEnd}
          />
        ) : (
          <>
            <Heading title="Connect your AI">
              {providers.error || settings.error ? null : "Looking for your AI…"}
            </Heading>
            <ErrorAlert
              title="Could not look for an AI"
              error={providers.error ?? settings.error}
              action={
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    providers.reload();
                    settings.reload();
                  }}
                >
                  Try again
                </Button>
              }
            />
          </>
        )}
      </div>
    </div>
  );
}

function Heading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="space-y-2" role="status">
      <h2 className="font-heading text-lg font-semibold">{title}</h2>
      <p className="text-muted-foreground empty:hidden">{children}</p>
    </div>
  );
}

type StepsProps = {
  providers: readonly ProviderInfo[];
  /** Only the first one counts. */
  firstStep: Step;
  onEnd: () => void;
};

function Steps({ providers, firstStep, onEnd }: StepsProps) {
  const [step, setStep] = useState(firstStep);
  const start = useMutation(startSignIn);
  const provider = step.type === "choose" ? null : providers.find(({ name }) => name === step.name);

  const signIn = (name: string, method: string | null) =>
    start.run(
      { provider: name, method },
      { onSuccess: (page) => setStep({ type: "sign-in", name, signIn: page, method }) },
    );
  const pick = ({ name, status }: ProviderInfo) => {
    start.reset();
    if (status.state === "signed-out") {
      signIn(name, null);
    } else {
      setStep({ type: status.state === "ready" ? "check" : "unavailable", name });
    }
  };
  const chooseAgain = () => {
    start.reset();
    setStep({ type: "choose" });
  };
  const startError = <ErrorAlert title="Could not start the sign-in" error={start.error} />;

  if (step.type === "choose" || !provider) {
    return (
      <>
        <Heading title="Connect your AI">
          Clanki uses your own {providers.map(({ displayName }) => displayName).join(" or ")} plan
          to answer you.
        </Heading>
        <div className="flex flex-col gap-2">
          {providers.map((option) => (
            <Button
              key={option.name}
              variant="outline"
              disabled={start.isPending}
              onClick={() => pick(option)}
            >
              <ProviderIcon provider={option.name} />
              Use {option.displayName}
            </Button>
          ))}
        </div>
        {startError}
      </>
    );
  }

  const { name, displayName, signInMethods } = provider;
  switch (step.type) {
    case "sign-in":
      return (
        <>
          <Heading title={`Sign in to ${displayName}`} />
          <SignInSteps
            key={step.signIn.url}
            provider={provider}
            step={step.signIn}
            isReplaced={start.isPending}
            onSignedIn={() => setStep({ type: "check", name })}
            onClose={chooseAgain}
          />
          <OtherWaysToSignIn
            methods={signInMethods.filter(({ id }) => id !== (step.method ?? signInMethods[0]?.id))}
            disabled={start.isPending}
            onPick={(method) => signIn(name, method)}
          />
          {startError}
        </>
      );
    case "unavailable":
      return (
        <UnavailableStep
          provider={provider}
          isStarting={start.isPending}
          onSetUp={(page) =>
            setStep(
              page
                ? { type: "sign-in", name, signIn: page, method: null }
                : { type: "check", name },
            )
          }
          onFound={pick}
          onChooseAgain={chooseAgain}
        >
          {startError}
        </UnavailableStep>
      );
    case "check":
      return (
        <CheckStep
          provider={provider}
          isStarting={start.isPending}
          onSignIn={() => signIn(name, null)}
          onChooseAgain={chooseAgain}
          onEnd={onEnd}
        >
          {startError}
        </CheckStep>
      );
  }
}

type UnavailableStepProps = {
  provider: ProviderInfo;
  /** A sign-in is starting. */
  isStarting: boolean;
  /** With the page to sign in, or null when an earlier sign-in still counts. */
  onSetUp: (page: SignInStepInfo | null) => void;
  onFound: (provider: ProviderInfo) => void;
  onChooseAgain: () => void;
  children: ReactNode;
};

function UnavailableStep({
  provider,
  isStarting,
  onSetUp,
  onFound,
  onChooseAgain,
  children,
}: UnavailableStepProps) {
  const { name, displayName, status } = provider;
  const setup = useProviderSetup(provider);
  const lookAgain = useMutation(loadProvidersAgain);

  if (setup.isInstalling) {
    return (
      <>
        <Heading title={`Setting up ${displayName}…`}>
          This can take a few minutes. It goes on when you leave this page.
        </Heading>
        <Button variant="outline" disabled={setup.isCancelling} onClick={setup.cancel}>
          Cancel
        </Button>
        <ErrorAlert title="Could not cancel" error={setup.cancelError} />
      </>
    );
  }
  // The page loaded again during the setup, so nothing here went on with the sign-in.
  if (status.state === "signed-out") {
    return (
      <>
        <Heading title={`Sign in to ${displayName}`}>{status.message}</Heading>
        <div className="flex flex-col gap-2">
          <Button disabled={isStarting} onClick={() => onFound(provider)}>
            {isStarting ? "Starting…" : "Sign in"}
          </Button>
          <Button variant="outline" onClick={onChooseAgain}>
            Use another AI
          </Button>
        </div>
        {children}
      </>
    );
  }
  const checkAgain = () =>
    lookAgain.run(undefined, {
      onSuccess: (found) => {
        const again = found.find((other) => other.name === name);
        if (again) {
          onFound(again);
        }
      },
    });
  return (
    <>
      <Heading title={setup.setup ? `Set up ${displayName}` : `${displayName} is not ready yet`}>
        {status.state === "ready" ? null : status.message}
      </Heading>
      <div className="flex flex-col gap-2">
        {setup.setup ? (
          <Button disabled={setup.isStarting} onClick={() => setup.start(onSetUp)}>
            {setup.label}
          </Button>
        ) : (
          <Button disabled={lookAgain.isPending || isStarting} onClick={checkAgain}>
            {lookAgain.isPending ? "Checking…" : "Check again"}
          </Button>
        )}
        <Button variant="outline" onClick={onChooseAgain}>
          Use another AI
        </Button>
      </div>
      <ErrorAlert title={`Could not set up ${displayName}`} error={setup.error} />
      <ErrorAlert title="Could not check again" error={lookAgain.error} />
      {children}
    </>
  );
}

type CheckStepProps = {
  provider: ProviderInfo;
  /** A sign-in is starting. */
  isStarting: boolean;
  onSignIn: () => void;
  onChooseAgain: () => void;
  onEnd: () => void;
  children: ReactNode;
};

function CheckStep({
  provider: { name, displayName, status },
  isStarting,
  onSignIn,
  onChooseAgain,
  onEnd,
  children,
}: CheckStepProps) {
  /** Of the last check that ended. */
  const [problem, setProblem] = useState<AiProblem | null>(null);
  const check = useMutation(connectAi);
  const checkNow = () => check.run(name, { onSuccess: setProblem });
  const checkFirst = useEffectEvent(checkNow);

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- asks the AI once this is on screen
  useEffect(() => {
    checkFirst();
  }, []);

  if (!check.isSuccess && check.error === null) {
    return (
      <Heading title={`Checking that ${displayName} answers…`}>This takes a few seconds.</Heading>
    );
  }
  if (check.isSuccess && problem === null) {
    return (
      <>
        <Heading title={`${displayName} is ready`}>
          {status.state === "ready" && status.account ? `Signed in as ${status.account}.` : null}
        </Heading>
        <div className="flex flex-col gap-2">
          <Button onClick={onEnd}>Start chatting</Button>
          <Button variant="ghost" className="text-muted-foreground" onClick={onChooseAgain}>
            Use another AI
          </Button>
        </div>
      </>
    );
  }
  const needsSignIn = check.isSuccess && problem?.code === "sign-in-required";
  return (
    <>
      <ErrorAlert title={`${displayName} did not answer`} error={check.error ?? problem?.message} />
      <div className="flex flex-col gap-2">
        {needsSignIn ? (
          <Button disabled={isStarting} onClick={onSignIn}>
            {isStarting ? "Starting…" : "Sign in again"}
          </Button>
        ) : (
          <Button onClick={checkNow}>Try again</Button>
        )}
        <Button variant="outline" disabled={isStarting} onClick={onChooseAgain}>
          Use another AI
        </Button>
      </div>
      {children}
    </>
  );
}
