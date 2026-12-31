import { ExternalLink } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";

import { cancelSignIn, submitSignInCode, waitForSignIn } from "@clanki/client/data/ai-provider";
import { useMutation } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import type { ProviderInfo, SignInStepInfo } from "@clanki/contracts/api/schemas";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function OtherWaysToSignIn({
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

export function SignInSteps({
  provider: { name, displayName },
  step,
  isReplaced,
  onSignedIn,
  onClose,
}: {
  provider: ProviderInfo;
  step: SignInStepInfo;
  /** Another way to sign in is starting, which cancels this one. */
  isReplaced: boolean;
  onSignedIn: () => void;
  onClose: () => void;
}) {
  const [code, setCode] = useState("");
  const [usesCode, setUsesCode] = useState(() => !isOnServer());
  const localUrl = usesCode ? null : step.localUrl;
  const submit = useMutation(submitSignInCode);
  const cancel = useMutation(cancelSignIn);
  const outcome = useMutation(waitForSignIn);
  const wait = useEffectEvent(() => outcome.run(name, { onSuccess: onSignedIn }));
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
        <Button size="sm" variant="outline" onClick={onClose}>
          Close
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-start gap-3 rounded-2xl bg-muted p-4">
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
        onClick={() => cancel.run(name, { onSuccess: onClose })}
      >
        Cancel sign-in
      </Button>
    </div>
  );
}
